"""只处理已封存的正式段。沿用工具包原始光强、TDDR、MBLL、滤波和质控实现。"""
import hashlib
import json
import numpy as np
from hemoglobin import DECADIC_EXTINCTION_PER_CM_PER_M, EXTINCTION_SOURCE, HOMER3_REVISION
from nirscan_session import read_session, HZ
from nirscan_preprocessing import settings, process_channel, filter_design

COMPONENTS = ("HbO", "HbR", "HbT")
INTERRUPT = {"INTERRUPT", "PROMPT", "PROXY", "TOLD", "DISTURBANCE", "ABORT"}


def window(session, values, a, b):
    left, right = np.searchsorted(session.time, [a - 1e-7, b - 1e-7])
    part = values[left:right]
    if (not len(part) or len(part) != round((b-a)*HZ) or session.gap[left+1:right].any()
            or not np.isfinite(part).all() or np.any(np.abs(np.diff(session.time[left:right])-1/HZ) > 1e-6)):
        return None
    return part


def interrupted(events, start, end):
    return any(e["kind"] in INTERRUPT and e["time"] < end and
               (e.get("end", e["time"]) >= start or e["kind"] == "ABORT") for e in events)


def epochs(events, task):
    """用真实呈现标记定位，不从计划时刻或答题反推。"""
    result = []
    for i in range(1, 4):
        group = [e for e in events if e.get("task") == task and e.get("round") == i]
        markers = sorted((e for e in group if e["kind"] == "STIMULUS"), key=lambda e: e["time"])
        ends = [e for e in group if e["kind"] == "END"]
        reason = None
        start = markers[0]["time"] if markers else None
        if [e.get("trial") for e in markers] != list(range(1, 11)) or len(ends) != 1:
            reason = "缺少实际刺激或结束标记"
        elif any(e.get("clock") != "SYNTHETIC_SYNC" for e in markers + ends):
            reason = "时钟未经核验"
        elif any(abs(e["time"]-start-2*k) > .05 for k,e in enumerate(markers)) or abs(ends[0]["time"]-start-20) > .05:
            reason = "轮次时序不符"
        elif interrupted(events, start-5, start+20):
            reason = "提示、代录或中断"
        result.append(dict(round=i, start=start, reason=reason))
    return result


def measure(session, signal, events, item):
    if item == "REST":
        a = session.seconds
        if not any(e["kind"] == "REST" and e["time"] == a and e.get("end") == a+300
                   and e.get("clock") == "SYNTHETIC_SYNC" for e in events):
            return None, 0, [], "缺少独立静息区间", None
        part = window(session, signal, a, a+300)
        if part is None or interrupted(events, a, a+300):
            return None, 0, [], "静息窗中断或不足 3,300 点", None
        return part.std(axis=0), len(part), [], None, None
    rounds = epochs(events, item)
    curves = []
    for row in rounds:
        if row["reason"]:
            continue
        t = row["start"]
        base = window(session, signal, t-5, t)
        response = window(session, signal, t+5, t+20)
        full = window(session, signal, t-5, t+20)
        if base is None or response is None or full is None:
            row["reason"] = "基准或响应窗不完整"
            continue
        curves.append(full - base.mean(axis=0))
        row["change"] = (response.mean(axis=0)-base.mean(axis=0)).tolist()
    if not curves:
        return None, 0, rounds, rounds[0]["reason"], None
    average = np.mean(curves, axis=0)
    return average[110:].mean(axis=0), len(curves), rounds, None, average


def analyze(directory, folder, spec, segment):
    session = read_session(directory)
    number = segment["segment"]
    p = settings(dict(excluded=[e["channel"] for e in spec["exclusions"]]))
    events = [e for e in spec["events"] if e["segment"] == number]
    channels = []
    matrices = []
    expected = max(len(session.time), round(session.time[-1] * HZ) + 1)
    for index in range(48):
        qc, od, corrected, before, filtered, motion = process_channel(session, index, p)
        columns = np.column_stack([session.time, session.gap, session.intensity[index], od, corrected,
                                   before, filtered, motion, [x[1] for x in session.stamps],
                                   [x[0] for x in session.stamps]])
        file = folder / f"{number}-{index+1}.dat"
        with file.open("xb") as f:
            columns.astype("<f8").tofile(f)
        qc.update(expected=expected, paired=round(qc["rawRatio"] * expected))
        for wave in qc["waves"]:
            wave["usable"] = bool(wave["reference"] and not any(wave[k] for k in ("missing","high","low","jumps")))
        channels.append(qc)
        matrices.append(filtered)
    metrics = []
    for item in spec["items"]:
        task = item["id"]
        required = item["required"]
        available = [q["channel"] for q in channels if q["level"] == "GOOD" and q["included"]]
        missing = [c for c in required if c not in available]
        block = None
        if task not in spec["executed"]:
            block = "未开展"
        elif number != 1 or not spec["verified"]:
            block = "采集条件或分段未核验"
        elif missing or len(available) < item["minimum"]:
            block = "正式质检未通过 " + " ".join(f"CH{x}" for x in missing)
        for channel in channels:
            c = channel["channel"]
            reason = block or (None if c in available else "通道待复核或已排除")
            values, n, rounds, curve = None, 0, [], None
            if not reason:
                values, n, rounds, reason, curve = measure(session, matrices[c-1], events, task)
            if curve is not None:
                with (folder / f"{number}-{c}-{task}.dat").open("xb") as out:
                    curve.astype("<f8").tofile(out)
            metrics.append(dict(item=task, channel=c, values=None if values is None else values.tolist(),
                                count=n, reason=reason, rounds=rounds))
    layout = hashlib.sha256(json.dumps(session.layout,sort_keys=True).encode()).hexdigest()
    return dict(segment=number, frames=len(session.time), elapsed=float(session.time[-1]),
                baselineSeconds=session.seconds, baselineComplete=bool(session.complete),
                baselineCount=int(session.baseline.sum()), gaps=int(session.gap.sum()),
                layout=layout, channels=channels, metrics=metrics, settings=p, inputHash=session.digest,
                minimumFilterSamples=int(filter_design(p)[1]), nominalHz=int(HZ),
                extinction=DECADIC_EXTINCTION_PER_CM_PER_M, extinctionSource=EXTINCTION_SOURCE,
                homer3=HOMER3_REVISION)
