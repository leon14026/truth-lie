"""Tests for the FACS reader. Run with: python -m unittest discover tests"""

import json
import math
import random
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent / "src"))
import facs

NAMES = sorted({n for _, _, shapes in facs.AUS for n in shapes} | {
    f"eyeLook{d}{s}" for d in ("In", "Out", "Up", "Down") for s in ("Left", "Right")})


def face(rng, t, **on):
    """A calm face with a little camera noise and a blink every 4 seconds."""
    v = {n: 0.05 + rng.uniform(0, 0.03) for n in NAMES}
    if t % 4 < 0.15:
        v["eyeBlinkLeft"] = v["eyeBlinkRight"] = 0.9
    for n, x in on.items():
        v.update({k: x for k in (n, n + "Left", n + "Right") if k in v})
    return [v[n] for n in NAMES]


def play(m, name, phase, secs=12, clip=None, seed=1, act=lambda t: {}):
    rng = random.Random(seed)
    m.begin(name, phase)
    live = [m.push(i / 30, face(rng, i / 30, **act(i / 30))) for i in range(int(secs * 30))]
    return m.finish(clip), live


def ready(name="Ada"):
    m = facs.Machine(NAMES)
    out, _ = play(m, name, "warmup")
    assert out["ok"]
    return m


def tense(t):
    return {"mouthShrugLower": 0.5, "mouthPress": 0.5} if t % 3 < 1.2 else {}


def happy(t):
    return {"mouthSmile": 0.7, "eyeSquint": 0.5} if t % 4 < 2 else {}


class Mapping(unittest.TestCase):
    def test_smile_becomes_au12_only(self):
        r = facs.Reader(NAMES)
        v = [1.0 if n.startswith("mouthSmile") else 0.0 for n in NAMES]
        au = r.frame(0, v)["au"]
        self.assertEqual(au[facs.IX["AU12"]], 1.0)
        self.assertEqual(sum(au), 1.0)

    def test_one_sided_smile_is_lopsided(self):
        r = facs.Reader(NAMES)
        v = [0.8 if n == "mouthSmileLeft" else 0.0 for n in NAMES]
        self.assertAlmostEqual(r.frame(0, v)["lop"], 0.8)

    def test_head_turn_is_read_from_the_matrix(self):
        a = 0.5
        m = [math.cos(a), 0, -math.sin(a), 0, 0, 1, 0, 0, math.sin(a), 0, math.cos(a), 0, 0, 0, 0, 1]
        self.assertAlmostEqual(facs.Reader(NAMES).frame(0, [0] * len(NAMES), m)["yaw"], a)


class Timing(unittest.TestCase):
    def test_blinks_are_counted(self):
        out, _ = play(facs.Machine(NAMES), "Ada", "warmup", secs=20)
        self.assertAlmostEqual(out["blink"], 15, delta=2)

    def test_short_burst_is_a_flash_and_long_one_is_not(self):
        m = ready()
        out, live = play(m, "Ada", "answer", clip="a",
                         act=lambda t: {"browInnerUp": 0.6} if 2 < t < 2.2 or 5 < t < 7 else {})
        brow = [e for f in live for e in f["events"] if e["code"] == "AU1"]
        self.assertEqual([e["flash"] for e in brow], [True, False])
        self.assertAlmostEqual(brow[1]["dur"], 2, delta=0.1)
        self.assertEqual(out["flashes"], 1)

    def test_missing_face_is_refused(self):
        m = facs.Machine(NAMES)
        m.begin("Ada", "warmup")
        for i in range(200):
            m.push(i / 30, None)
        self.assertFalse(m.finish()["ok"])
        self.assertIsNone(m.player("Ada")["base"])


class Guessing(unittest.TestCase):
    def test_repeating_the_warm_up_is_neutral(self):
        m = ready()
        play(m, "Ada", "answer", clip="a", seed=2)
        self.assertAlmostEqual(m.judge("a")["suspicion"], 0.5, delta=0.06)

    def test_tense_face_raises_suspicion_and_real_smile_lowers_it(self):
        m = ready()
        play(m, "Ada", "answer", clip="tense", act=tense)
        play(m, "Ada", "answer", clip="happy", act=happy)
        self.assertGreater(m.judge("tense")["suspicion"], 0.6)
        self.assertLess(m.judge("happy")["suspicion"], 0.4)
        self.assertIn("AU17", [t["code"] for t in m.judge("tense")["tells"]])

    def test_without_drama_it_barely_leaves_fifty_fifty(self):
        m = ready()
        m.drama = 1.0
        play(m, "Ada", "answer", clip="a", act=tense)
        self.assertAlmostEqual(m.judge("a")["suspicion"], 0.5, delta=0.1)

    def test_two_truths_and_a_lie_picks_the_odd_one_out(self):
        m = ready()
        for i in range(3):
            play(m, "Ada", "answer", clip=str(i), seed=i + 5, act=tense if i == 1 else lambda t: {})
        out = m.judge_set(["0", "1", "2"])
        self.assertEqual(out["pick"], 1)
        self.assertAlmostEqual(sum(out["shares"]), 1)


class Learning(unittest.TestCase):
    def test_it_learns_a_player_who_smiles_when_lying(self):
        m = ready()
        play(m, "Ada", "answer", clip="a", act=happy)
        self.assertEqual(m.judge("a")["says"], "truth")
        for _ in range(12):
            m.learn("a", True)
        self.assertEqual(m.judge("a")["says"], "lie")

    def test_players_do_not_share_weights(self):
        m = ready("Ada")
        play(m, "Bo", "warmup")
        play(m, "Ada", "answer", clip="a", act=happy)
        m.learn("a", True)
        self.assertNotEqual(m.player("Ada")["w"], facs.PRIOR)
        self.assertEqual(m.player("Bo")["w"], facs.PRIOR)

    def test_learning_from_a_set_raises_the_lie(self):
        m = ready()
        for i in range(3):
            play(m, "Ada", "answer", clip=str(i), seed=i + 5, act=happy if i == 2 else lambda t: {})
        before = m.judge_set(["0", "1", "2"])["shares"][2]
        m.learn_set(["0", "1", "2"], 2)
        self.assertGreater(m.judge_set(["0", "1", "2"])["shares"][2], before)


def speak(m, name, phase, hz, clip=None, seed=1, act=lambda t: {}):
    rng = random.Random(seed)
    m.begin(name, phase)
    for i in range(360):
        t = i / 30
        on = t > 1 and t % 3 < 2.4
        m.push(t, face(rng, t, **act(t)), None, [-25 if on else -70, hz * rng.uniform(0.98, 1.02) if on else None])
    return m.finish(clip)


class Voice(unittest.TestCase):
    def test_higher_pitch_raises_only_the_voice_score(self):
        m = facs.Machine(NAMES)
        self.assertTrue(speak(m, "Ada", "warmup", 120)["voice"])
        speak(m, "Ada", "answer", 140, "hi")
        x = m.clips["hi"]["x"]
        self.assertGreater(x["pitch"], 0.7)
        self.assertAlmostEqual(x["pause"], 0, delta=0.05)
        out = m.bench("hi", True)
        self.assertGreater(out["scores"]["voice"], 0.6)
        self.assertAlmostEqual(out["scores"]["face"], 0.5, delta=0.06)

    def test_silence_gives_no_voice_call(self):
        m = ready()
        play(m, "Ada", "answer", clip="a")
        m.bench("a", False)
        self.assertEqual(m.report()["voice"]["n"], 0)


class Bench(unittest.TestCase):
    def test_guess_is_made_before_learning_and_undo_restores(self):
        m = ready()
        play(m, "Ada", "answer", clip="a", act=happy)
        first = m.bench("a", True)["scores"]
        self.assertEqual(first["learned"], first["both"])
        after_one = dict(m.player("Ada")["w"])
        m.bench("a", True)
        m.undo()
        self.assertEqual(len(m.log), 1)
        for k, w in after_one.items():
            self.assertAlmostEqual(m.player("Ada")["w"][k], w)
        self.assertEqual(m.report()["both"]["right"], 0)

    def test_wilson_range(self):
        lo, hi = facs.wilson(7, 10)
        self.assertAlmostEqual(lo, 0.397, places=2)
        self.assertAlmostEqual(hi, 0.892, places=2)


class Door(unittest.TestCase):
    def test_json_round_trip(self):
        aus = json.loads(facs.call("start", json.dumps([NAMES])))
        self.assertEqual(len(aus), len(facs.AUS))
        facs.call("begin", '["Ada", "warmup"]')
        out = json.loads(facs.call("push", json.dumps([0.0, [0.1] * len(NAMES), None])))
        self.assertTrue(out["face"])
        self.assertEqual(len(json.loads(facs.call("table", "[]"))), len(facs.FEATURES))


if __name__ == "__main__":
    unittest.main()
