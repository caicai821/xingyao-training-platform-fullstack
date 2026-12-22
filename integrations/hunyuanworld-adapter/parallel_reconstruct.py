"""从全景或已分层图像重建网格，将图块和视角分给可用显卡。"""

from __future__ import annotations

import argparse
import inspect
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from pathlib import Path
from shutil import copyfile
from tempfile import TemporaryDirectory
from time import monotonic

import open3d as o3d
import torch
from torch import nn

# 适配器把模型仓库设为工作目录，复用远端已经安装和调试过的版本。
sys.path.insert(0, str(Path.cwd()))
from hy3dworld.models import world_composer
from hy3dworld.utils import pano_depth_utils, sr_utils


def _replicas(model: nn.Module, devices: list[torch.device]) -> nn.ModuleList:
    model = model.cpu().eval()
    copies = [deepcopy(model).to(device) for device in devices[1:]]
    return nn.ModuleList([model.to(devices[0]), *copies])


def _super_resolve(output: Path, devices, pool) -> None:
    images = [output / name for name in (
        'full_image.png', 'remove_fg1_image.png', 'remove_fg2_image.png', 'sky_image.png',
    )]
    pending = [
        image for image in images
        if image.is_file() and not image.with_name(f'{image.stem}_sr.png').is_file()
    ]
    if not pending:
        return

    restorer = sr_utils.build_sr_model(scale=2, tile=384, tile_pad=32, gpu_id=0)
    if len(devices) == 1:
        for source in pending:
            sr_utils.sr_inference(str(source), str(output), restorer, scale=2)
            if not source.with_name(f'{source.stem}_sr.png').is_file():
                raise RuntimeError(f'超分没有生成图像：{source.name}')
        return
    models = _replicas(restorer.model, devices)

    def tile_process() -> None:
        image = restorer.img.cpu()
        scale = restorer.scale
        pad = restorer.tile_pad
        tile = restorer.tile_size
        batch, channels, height, width = image.shape
        canvas = image.new_empty((batch, channels, height * scale, width * scale))
        tiles = [
            (top, min(top + tile, height), left, min(left + tile, width))
            for top in range(0, height, tile)
            for left in range(0, width, tile)
        ]

        @torch.inference_mode()
        def upscale(index: int) -> int:
            count = 0
            for top, bottom, left, right in tiles[index::len(devices)]:
                padded_top, padded_left = max(top - pad, 0), max(left - pad, 0)
                padded_bottom, padded_right = min(bottom + pad, height), min(right + pad, width)
                region = image[..., padded_top:padded_bottom, padded_left:padded_right]
                with torch.cuda.device(devices[index]):
                    patch = models[index](region.to(devices[index]))
                start_y, start_x = (top - padded_top) * scale, (left - padded_left) * scale
                trimmed = patch[
                    ...,
                    start_y:start_y + (bottom - top) * scale,
                    start_x:start_x + (right - left) * scale,
                ]
                canvas[..., top * scale:bottom * scale, left * scale:right * scale] = trimmed.cpu()
                count += 1
            return count

        counts = list(pool.map(upscale, range(len(devices))))
        restorer.output = canvas
        print(f'Super-resolution tiles per GPU: {counts}', flush=True)

    restorer.tile_process = tile_process
    try:
        for source in pending:
            sr_utils.sr_inference(str(source), str(output), restorer, scale=2)
            if not source.with_name(f'{source.stem}_sr.png').is_file():
                raise RuntimeError(f'超分没有生成图像：{source.name}')
    finally:
        del restorer.tile_process


class _ParallelDepth(nn.Module):
    def __init__(self, devices, pool) -> None:
        super().__init__()
        self.devices = devices
        self.pool = pool
        self.models = _replicas(pano_depth_utils.build_depth_model('cpu'), devices)
        self.inference_batch_size = len(devices)
        self.view_counts = [0] * len(devices)

    def infer(self, images, *, fov_x, apply_mask):
        @torch.inference_mode()
        def infer_view(index: int):
            device = self.devices[index]
            with torch.cuda.device(device):
                result = self.models[index].infer(
                    images[index:index + 1].to(device),
                    fov_x=fov_x[index:index + 1].to(device),
                    apply_mask=apply_mask,
                )
            self.view_counts[index] += 1
            return result['points'].to(images.device), result['mask'].to(images.device)

        results = list(self.pool.map(infer_view, range(len(images))))
        return {
            'points': torch.cat([points for points, _ in results]),
            'mask': torch.cat([mask for _, mask in results]),
        }


def _install_parallel_depth(devices, pool) -> None:
    # 只在本作业进程中扩大原有视角批次，保留模型仓库中的投影和深度融合实现。
    source = inspect.getsource(pano_depth_utils.pred_pano_depth)
    batch_setting = 'inference_batch_size = 1'
    if source.count(batch_setting) != 1:
        raise RuntimeError('当前 HunyuanWorld 的深度批次实现与并行重建不兼容')
    scope = vars(pano_depth_utils).copy()
    exec(
        compile(
            source.replace(batch_setting, 'inference_batch_size = model.inference_batch_size'),
            pano_depth_utils.__file__,
            'exec',
        ),
        scope,
    )
    world_composer.pred_pano_depth = scope['pred_pano_depth']
    world_composer.build_depth_model = lambda _device: _ParallelDepth(devices, pool)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--image_path', type=Path)
    parser.add_argument('--output_path', type=Path, required=True)
    parser.add_argument('--seed', type=int, default=42)
    args = parser.parse_args()
    devices = [torch.device(f'cuda:{index}') for index in range(torch.cuda.device_count())]
    if not devices:
        raise RuntimeError('场景重建需要至少一张可见 GPU')
    args.output_path.mkdir(parents=True, exist_ok=True)
    if args.image_path is not None:
        copyfile(args.image_path, args.output_path / 'full_image.png')
    print(f"Scene reconstruction GPU devices: {os.getenv('CUDA_VISIBLE_DEVICES', ','.join(map(str, devices)))}", flush=True)
    with ThreadPoolExecutor(max_workers=len(devices)) as pool:
        start = monotonic()
        _super_resolve(args.output_path, devices, pool)
        if not (args.output_path / 'full_image_sr.png').is_file():
            raise RuntimeError('重建缺少全景超分图')
        print(f'Super-resolution finished in {monotonic() - start:.1f}s', flush=True)
        for device in devices:
            with torch.cuda.device(device):
                torch.cuda.empty_cache()

        start = monotonic()
        if len(devices) > 1:
            _install_parallel_depth(devices, pool)
        composer = world_composer.WorldComposer(
            device=devices[0], resolution=(3840, 1920), seed=args.seed,
            filter_mask=True, kernel_scale=2,
        )
        images, boxes = composer._load_separate_pano_from_dir(str(args.output_path), sr=True)
        meshes = composer.generate_world(separate_pano=images, fg_bboxes=boxes, world_type='mesh')
        if len(devices) > 1:
            print(f'Depth views per GPU: {composer.depth_model.view_counts}', flush=True)
        print(f'Depth and mesh reconstruction finished in {monotonic() - start:.1f}s', flush=True)
        if not meshes:
            raise RuntimeError('没有生成场景网格')
        with TemporaryDirectory(dir=args.output_path, prefix='.mesh-') as staging:
            temp_dir = Path(staging)
            for index, layer in enumerate(meshes):
                output = temp_dir / f'mesh_layer{index}.ply'
                if not o3d.io.write_triangle_mesh(str(output), layer['mesh']):
                    raise RuntimeError(f'写入网格失败：{output.name}')
            for output in temp_dir.iterdir():
                output.replace(args.output_path / output.name)


if __name__ == '__main__':
    main()
