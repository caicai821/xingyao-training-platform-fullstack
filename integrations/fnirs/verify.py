"""边界验收。仅在临时目录操作独立副本，不访问业务数据库。"""
import csv
import math
from pathlib import Path
import struct
import tempfile
import unittest
import numpy as np

import bridge
import analysis
from analysis import measure
from nirscan_session import read_session
from nirscan_preprocessing import process_channel, settings

START = 5440
SIZE = 1828


class Lab(unittest.TestCase):
    def setUp(self):
        self.work = tempfile.TemporaryDirectory()
        self.addCleanup(self.work.cleanup)
        self.root = Path(self.work.name)
        self.bin = bridge.SAMPLE.read_bytes()

    def receive(self, name, content=None, **options):
        folder = self.root / name
        folder.mkdir()
        if content is not None:
            (folder / "input.bin").write_bytes(content)
        spec = dict(phase="FORMAL", baseline=60, source="UPLOAD", seed=31, mode="REST", seconds=90)
        return folder, bridge.capture(folder, {**spec, **options})

    def test_boundaries(self):
        for n in (660, 661):
            folder, result = self.receive(str(n), self.bin[:START+n*SIZE]+self.bin[-48:])
            self.assertTrue(result["complete"])
            s = read_session(folder / "segment-1")
            self.assertEqual(s.complete, n == 661)
            self.assertEqual(s.baseline.sum(), 660)
            self.assertAlmostEqual(s.time[-1], (n-1)/11, places=11)
        print("660/661 ok")

    def test_preview_gap_and_long_baseline(self):
        preview, r = self.receive("preview", phase="PREVIEW", source="LOOPBACK")
        self.assertTrue(r["complete"])
        self.assertFalse((preview / "segment-1/signals.csv").exists())
        self.assertIsNotNone(bridge.load(preview/"live.json")["points"][0]["hemoglobin"][0])
        formal, r = self.receive("formal", baseline=600, source="LOOPBACK", seconds=218)
        self.assertTrue(r["complete"])
        with (formal/"segment-1/signals.csv").open() as f:
            for i, row in enumerate(csv.DictReader(f)):
                if not i:
                    self.assertEqual(float(row["elapsed_s"]), 0.)
                self.assertEqual(row["phase"], "FORMAL")
                self.assertEqual(row["hbo_umol_l"], "")
        bad = bytearray(self.bin)
        for i in range(780,990):
            struct.pack_into(">d",bad,START+i*SIZE+1808,(i-1)*1000/11+200)
        _, gap = self.receive("gap", bad)
        self.assertEqual((gap["segments"][0]["timing"],gap["segments"][0]["missing"]), (1,0))

    def test_reject_layout_and_incomplete_tcp(self):
        layout = bytearray(self.bin)
        struct.pack_into(">i",layout,52,740)
        _, r = self.receive("invalid", layout)
        self.assertTrue(r["failed"])
        self.assertFalse(r["complete"])
        folder, r = self.receive("cut", source="LOOPBACK", speed=400, cut=720)
        self.assertEqual((folder/"raw.bin").read_bytes(),(folder/"input.bin").read_bytes()[:START+720*SIZE+320])
        self.assertTrue(r["incomplete"])
        self.assertFalse(r["complete"])
        self.assertEqual(r["segments"][0]["frames"],720)
        self.assertEqual(r["segments"][0]["saved"],720)
        _, r = self.receive("segments",self.bin+self.bin)
        self.assertEqual(len(r["segments"]),2)
        self.assertTrue(all(row["frames"]==990 for row in r["segments"]))

    def test_derived_and_qc(self):
        folder, receipt = self.receive("original", self.bin)
        self.assertTrue(receipt["template"]["geometryMatch"])
        self.assertTrue(receipt["template"]["mismatch"])
        s = read_session(folder / "segment-1")
        q, _, _, _, signal, _ = process_channel(s,0,settings({}))
        self.assertEqual(q["level"],"GOOD")
        ref = np.loadtxt(bridge.KIT / "examples/expected/hemoglobin.csv",skiprows=1,delimiter=",")
        np.testing.assert_allclose(signal,ref[:990,3:6],atol=1e-7,rtol=1e-6)
        s.intensity[0,:,1]=np.nan
        q, _, _, _, signal2, _ = process_channel(s,0,settings({}))
        self.assertEqual(q["level"],"GOOD")
        self.assertIsNone(q["waves"][1]["reference"])
        np.testing.assert_allclose(signal,signal2)
        self.assertEqual(measure(s,signal,[],"STAR")[1],0)
        s.intensity[0,703,0] = 1800
        qc = process_channel(s,0,settings({}))[0]
        self.assertEqual(qc["level"],"REVIEW")
        self.assertTrue(qc["included"])

    def test_clock_and_interference(self):
        folder,_ = self.receive("task",source="SYNTHETIC",mode="TASK",seconds=330)
        s=read_session(folder/"segment-1")
        hb=process_channel(s,0,settings({}))[4]
        def markers(t,clock):
            return [dict(time=t+2*i,kind="STIMULUS" if i<10 else "END",clock=clock,
                         trial=i+1,task="STAR",round=1) for i in range(11)]
        self.assertEqual(measure(s,hb,markers(60,"BROWSER_UNVERIFIED"),"STAR")[1],0)
        ev=markers(65,"SYNTHETIC_SYNC")
        actual=measure(s,hb,ev,"STAR")[0]
        np.testing.assert_allclose(actual,hb[770:935].mean(axis=0)-hb[660:715].mean(axis=0))
        for kind in ("PROXY","TOLD","PROMPT","INTERRUPT"):
            self.assertIsNone(measure(s,hb,ev+[dict(kind=kind,time=70)],"STAR")[0])
        np.testing.assert_array_equal(actual,measure(s,hb,ev+[dict(kind="ANSWER",time=70)],"STAR")[0])
        s.gap[810]=True
        self.assertIsNone(measure(s,hb,ev,"STAR")[0])

    def test_cv_warning(self):
        data=bytearray(self.bin)
        for i in range(990):
            struct.pack_into(">d",data,START+i*SIZE+616,120*(1+.159*(-1)**i))
        _, result=self.receive("cv",data)
        q=result["quality"][0]
        self.assertEqual((q["valid"],q["expected"],q["band"]),(110,110,"fair"))
        self.assertTrue(math.isclose(q["cvPercent"],15.9,abs_tol=.001))

    def test_template_and_all_channels(self):
        template = bridge.read_sd((bridge.KIT / "viewer/public/layout.sd").read_bytes())
        sample = bridge.read_sd(bridge.SAMPLE.read_bytes()[40:40 + bridge.SD_SIZE])
        self.assertEqual(template["wavelengths"], [740, 808, 850])
        self.assertEqual(sample["wavelengths"], [730, 808, 850])
        self.assertEqual(template["pairs"], sample["pairs"])
        folder = self.root / "all"
        folder.mkdir()
        spec = dict(items=[], executed=[], events=[], exclusions=[], verified=False)
        result = analysis.analyze(bridge.KIT / "examples/decoded/segment-1", folder, spec, {"segment": 1})
        self.assertEqual(result["homer3"], "a2bdfcf65e932478110cd9abdd4f0d1b773c5217")
        self.assertEqual(result["extinction"], [[510.0, 1296.5], [1097.0, 781.0]])
        self.assertEqual(result["minimumFilterSamples"], 110)
        self.assertEqual(result["nominalHz"], 11)
        self.assertEqual(len(result["channels"]), 48)
        with (bridge.KIT / "examples/expected/quality.csv").open(encoding="utf-8-sig") as stream:
            expected_quality = list(csv.DictReader(stream))
        expected_hb = np.loadtxt(
            bridge.KIT / "examples/expected/hemoglobin.csv", skiprows=1, delimiter=","
        ).reshape(48, 990, 7)[:, :, 3:6]
        for index, qc in enumerate(result["channels"]):
            row = expected_quality[index * 3]
            self.assertEqual(qc["level"], row["level"])
            self.assertEqual(bool(qc["included"]), row["included"] == "1")
            self.assertEqual(qc["validCount"], int(row["validCount"]))
            self.assertEqual(qc["motionCount"], int(row["motionCount"]))
            for k, wave in enumerate(qc["waves"]):
                expected = expected_quality[index * 3 + k]
                self.assertEqual(wave["wave"], int(expected["wave"]))
                for key in ("low", "high", "missing", "jumps", "referenceCount"):
                    self.assertEqual(wave[key], int(expected[key]))
                for key in ("cv", "reference"):
                    if expected[key] == "":
                        self.assertIsNone(wave[key])
                    else:
                        self.assertAlmostEqual(wave[key], float(expected[key]), places=9)
            data = np.fromfile(folder / f"1-{index + 1}.dat", dtype="<f8").reshape(-1, 22)
            np.testing.assert_allclose(data[:, 14:17], expected_hb[index], atol=1e-7, rtol=1e-6)


if __name__ == "__main__":
    unittest.main(verbosity=2)
