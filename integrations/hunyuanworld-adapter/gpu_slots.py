"""为适配器作业分配 GPU，并在重建阶段临时借用空闲显卡。"""

from __future__ import annotations

import subprocess
import time
from contextlib import contextmanager
from threading import Condition
from typing import Callable, Iterator, NamedTuple


PANORAMA_FREE_MIB = 22700
RECONSTRUCTION_FREE_MIB = 8192
SKY_FREE_MIB = 18432

class _GpuStatus(NamedTuple):
    uuid: str
    total_mib: int
    free_mib: int
    utilization: int


def _gpu_status() -> dict[str, _GpuStatus] | None:
    try:
        query = subprocess.run(
            ['nvidia-smi', '--query-gpu=index,uuid,memory.total,memory.free,utilization.gpu',
             '--format=csv,noheader,nounits'],
            check=True, capture_output=True, text=True, timeout=3,
        )
    except (OSError, subprocess.SubprocessError):
        return None

    status: dict[str, _GpuStatus] = {}
    for line in query.stdout.splitlines():
        try:
            index, uuid, total_mib, free_mib, utilization = (item.strip() for item in line.split(','))
            gpu = _GpuStatus(uuid, int(total_mib), int(free_mib), int(utilization))
            status[index] = status[uuid.lower()] = gpu
        except ValueError:
            continue
    return status or None


def _idle_memory(status: dict[str, _GpuStatus]) -> dict[str, int]:
    return {device: gpu.free_mib for device, gpu in status.items() if gpu.utilization <= 10}


class GpuSlots:
    def __init__(self, devices: tuple[str, ...], minimum_mib: int) -> None:
        self._minimum_mib = minimum_mib
        if devices and minimum_mib:
            status = _gpu_status()
            if status is None or any(device.lower() not in status for device in devices):
                raise ValueError('无法核对生成节点配置的显卡')
            configured = [status[device.lower()] for device in devices]
            devices = tuple(gpu.uuid for gpu in configured)
            if len(set(devices)) != len(devices) or any(gpu.total_mib < minimum_mib for gpu in configured):
                raise ValueError('显卡配置有重复，或显存门槛超过显卡容量')
        self._free = list(devices)
        self._changed = Condition()

    def acquire(self, check_cancelled: Callable[[], None], timeout_s: int) -> str:
        deadline = time.monotonic() + timeout_s
        with self._changed:
            while True:
                check_cancelled()
                if self._free:
                    if not self._minimum_mib:
                        return self._free.pop(0)
                    status = _gpu_status()
                    if status is None:
                        raise RuntimeError('无法读取生成节点的空闲显存')
                    idle = _idle_memory(status)
                    device = max(self._free, key=lambda name: idle.get(name.lower(), 0))
                    if idle.get(device.lower(), 0) >= self._minimum_mib:
                        self._free.remove(device)
                        return device
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise TimeoutError('等待空闲的生成显卡超时')
                self._changed.wait(min(2, remaining))

    @contextmanager
    def borrow(self, limit: int, minimum_mib: int, *, primary: str) -> Iterator[tuple[str, ...]]:
        with self._changed:
            status = _gpu_status() if limit and self._free else None
            devices: tuple[str, ...] = ()
            # 负责该任务的卡可能刚完成上一阶段，仅检查它当前的显存余量。
            main_gpu = status.get(primary.lower()) if status else None
            if main_gpu is not None and main_gpu.free_mib >= minimum_mib:
                idle = _idle_memory(status)
                eligible = [device for device in self._free if idle.get(device.lower(), 0) >= minimum_mib]
                eligible.sort(key=lambda device: idle[device.lower()], reverse=True)
                devices = tuple(eligible[:limit])
                for device in devices:
                    self._free.remove(device)
        try:
            yield devices
        finally:
            if devices:
                self._release(devices)

    def release(self, device: str) -> None:
        self._release((device,))

    def _release(self, devices: tuple[str, ...]) -> None:
        with self._changed:
            self._free.extend(devices)
            self._changed.notify_all()
