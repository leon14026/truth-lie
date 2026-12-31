"""Straight Face: the FACS reader.

This file runs in the browser (through Pyodide) and also in normal Python, which
is how the tests run it. It has no dependencies.

The camera side hands over 52 "blendshapes" per video frame: numbers from 0 to 1
such as mouthSmileLeft. This file
  1. turns them into FACS action units (AU12 = lip corners pulled up, and so on),
  2. learns what a player's face normally does while talking (the warm-up),
  3. measures how an answer differs from that, and
  4. turns the differences into a guess, then learns from being right or wrong.

It is a party game. Faces do not reliably show lies: see FEATURES below, where
the starting weights come from published effect sizes, which are tiny.
"""

import json
import math

# ---------------------------------------------------------------- action units
# code, plain name, blendshapes averaged to get it.
# Mapping follows Melinda Ozel's ARKit-to-FACS cheat sheet.
# AU6 (cheeks up) is left out: this face model hardly ever reports it, even for a
# broad smile, so AU7 (lids tight) stands in for smiles that reach the eyes.


def both(name):
    return [name + "Left", name + "Right"]


AUS = [
    ("AU1", "Inner brow up", ["browInnerUp"]),
    ("AU2", "Outer brow up", both("browOuterUp")),
    ("AU4", "Brow down", both("browDown")),
    ("AU5", "Eyes wide", both("eyeWide")),
    ("AU7", "Lids tight", both("eyeSquint")),
    ("AU9", "Nose wrinkle", both("noseSneer")),
    ("AU10", "Upper lip up", both("mouthUpperUp")),
    ("AU12", "Smile", both("mouthSmile")),
    ("AU14", "Dimple", both("mouthDimple")),
    ("AU15", "Corners down", both("mouthFrown")),
    ("AU16", "Lower lip down", both("mouthLowerDown")),
    ("AU17", "Chin up", ["mouthShrugLower"]),
    ("AU18", "Pucker", ["mouthPucker"]),
    ("AU20", "Lips stretched", both("mouthStretch")),
    ("AU22", "Funnel", ["mouthFunnel"]),
    ("AU24", "Lips pressed", both("mouthPress")),
    ("AU26", "Jaw drop", ["jawOpen"]),
    ("AU28", "Lips rolled in", ["mouthRollUpper", "mouthRollLower"]),
    ("AU45", "Blink", both("eyeBlink")),
]
CODES = [code for code, _, _ in AUS]
IX = {code: i for i, code in enumerate(CODES)}

# ------------------------------------------------------------------- features
# key, label, code, published effect size d, number of studies k.
# d and k: DePaulo et al. (2003), "Cues to deception", Psychological Bulletin.
# d is "how much more of this in lies than in truths", in standard deviations.
# 0.2 is usually called small. 0.0 means studies found next to nothing (0.05 or
# less), so the cue starts at zero. Features with None have no figure behind them:
# they start at zero and only count once the machine has learned them from you.

FEATURES = [
    ("real_smile", "Smile that reaches the eyes", "AU7+12", -0.70, 2),
    ("polite_smile", "Smile that skips the eyes", "AU12", 0.31, 2),
    ("chin", "Chin up", "AU17", 0.25, 4),
    ("press", "Lips pressed", "AU24", 0.16, 4),
    ("busy", "Busy face overall", "all", 0.12, 3),
    ("blink", "Blinking more", "AU45", 0.07, 17),
    ("brow_down", "Brow down", "AU4", 0.0, 5),
    ("stretch", "Lips stretched", "AU20", 0.0, 4),
    ("away", "Looking away", "AU61-64", 0.0, 6),
    ("brow_up", "Inner brow up", "AU1", 0.0, 5),
    ("flash", "Flashes under half a second", "any", None, 0),
    ("lopsided", "Lopsided mouth", "AU12/14", None, 0),
    ("pitch", "Higher voice", "voice", 0.21, 12),
    ("wobble", "Pitch moves around", "voice", None, 0),
    ("pause", "More silence", "voice", 0.0, 15),
    ("latency", "Slow to start", "voice", 0.0, 32),
    ("loud", "Louder", "voice", 0.0, 5),
]
VOICE = {f[0] for f in FEATURES if f[2] == "voice"}
KEYS = [f[0] for f in FEATURES]
LABEL = {f[0]: (f[1], f[2]) for f in FEATURES}


def prior(d, k):
    """Starting weight: the published effect, trusted less when few studies back it."""
    return 0.0 if d is None else d * k / (k + 4)


PRIOR = {key: prior(d, k) for key, _, _, d, k in FEATURES}

LEARNING_RATE = 0.08  # how far one reveal can move a weight
FLASH = 0.5  # seconds: shorter than this counts as a flash


def clamp(x, lo=-1.0, hi=1.0):
    return max(lo, min(hi, x))


def sigmoid(z):
    return 1 / (1 + math.exp(-clamp(z, -30, 30)))


# -------------------------------------------------------------- reading frames


class Reader:
    """Turns raw camera numbers into one tidy frame."""

    def __init__(self, names):
        at = {n: i for i, n in enumerate(names)}
        self.at = at
        self.parts = [[at[n] for n in shapes if n in at] for _, _, shapes in AUS]

    def frame(self, t, v, matrix=None):
        au = [sum(v[i] for i in p) / len(p) if p else 0.0 for p in self.parts]
        g = lambda n: v[self.at[n]] if n in self.at else 0.0
        across = (
            g("eyeLookOutLeft") - g("eyeLookInLeft")
            + g("eyeLookInRight") - g("eyeLookOutRight")
        ) / 2
        updown = (
            g("eyeLookUpLeft") + g("eyeLookUpRight")
            - g("eyeLookDownLeft") - g("eyeLookDownRight")
        ) / 2
        yaw = pitch = 0.0
        if matrix:  # 4x4, column by column
            yaw = math.atan2(matrix[8], matrix[10])
            pitch = math.asin(clamp(-matrix[9]))
        lop = max(
            abs(g("mouthSmileLeft") - g("mouthSmileRight")),
            abs(g("mouthDimpleLeft") - g("mouthDimpleRight")),
        )
        return {"t": t, "au": au, "across": across, "updown": updown,
                "yaw": yaw, "pitch": pitch, "lop": lop}


def mean(xs):
    return sum(xs) / len(xs) if xs else 0.0


def median(xs):
    s = sorted(xs)
    return s[len(s) // 2] if s else 0.0


def spread(xs):
    m = mean(xs)
    return math.sqrt(mean([(x - m) ** 2 for x in xs]))


class Baseline:
    """What this face does when nothing is at stake."""

    def __init__(self, frames, voice=()):
        self.voice = listen(voice)
        cols = list(zip(*(f["au"] for f in frames)))
        self.mean = [mean(c) for c in cols]
        self.sd = [spread(c) for c in cols]
        for name in ("across", "updown", "yaw", "pitch"):
            setattr(self, name, median([f[name] for f in frames]))
        self.lop = mean([f["lop"] for f in frames])
        self.stats = summarise(frames, self)

    def on(self, i):
        """Level at which an action unit counts as switched on."""
        if CODES[i] == "AU45":
            return 0.5
        return min(0.9, self.mean[i] + max(0.12, 2.5 * self.sd[i]))

    def off(self, i):
        if CODES[i] == "AU45":
            return 0.35
        return (self.mean[i] + self.on(i)) / 2


def listen(voice):
    """Voice measurements from (time, loudness in dB, pitch in Hz or None) samples."""
    if len(voice) < 20:
        return None
    start = voice[0][0]
    voice = [v for v in voice if v[0] - start > 0.35]  # skip the start beep
    if not voice:
        return None
    floor = sorted(v[1] for v in voice)[len(voice) // 10]
    talk = [v for v in voice if v[1] > max(-55, min(floor + 10, -30))]
    notes = [12 * math.log2(v[2]) for v in talk if v[2]]  # semitones
    if len(notes) < 15:
        return None
    first, last = talk[0][0], talk[-1][0]
    inside = [v for v in voice if first <= v[0] <= last]
    mid = median(notes)
    return {
        "pitch": mid,
        "wobble": median([abs(n - mid) for n in notes]),
        "pause": 1 - len(talk) / len(inside),
        "latency": first - start,
        "loud": mean([v[1] for v in talk]),
    }


def voice_features(voice, base):
    v, b = listen(voice), base.voice
    if not v or not b:
        return {k: 0.0 for k in VOICE}
    scale = {"pitch": 3, "wobble": 1.5, "pause": 0.4, "latency": 2, "loud": 8}
    return {k: clamp((v[k] - b[k]) / scale[k]) for k in VOICE}


class Spotter:
    """Finds bursts: an action unit switching on, peaking and switching off."""

    def __init__(self, base):
        self.base = base
        self.open = {}

    def step(self, f):
        done = []
        for i, x in enumerate(f["au"]):
            if i in self.open:
                ev = self.open[i]
                ev["peak"] = max(ev["peak"], x)
                if x < self.base.off(i):
                    ev["dur"] = f["t"] - ev["t"]
                    ev["flash"] = ev["dur"] < FLASH and ev["code"] != "AU45"
                    done.append(self.open.pop(i))
            elif x > self.base.on(i):
                self.open[i] = {"code": CODES[i], "t": f["t"], "peak": x}
        return done


def looking_away(f, base):
    return (
        abs(f["across"] - base.across) > 0.3
        or abs(f["updown"] - base.updown) > 0.35
        or abs(f["yaw"] - base.yaw) > 0.3  # radians, about 17 degrees
        or abs(f["pitch"] - base.pitch) > 0.3
    )


def summarise(frames, base):
    """Rates and averages for a stretch of video."""
    n = len(frames)
    secs = max(0.5, frames[-1]["t"] - frames[0]["t"]) if n else 0.5
    spotter = Spotter(base)
    events = [e for f in frames for e in spotter.step(f)]
    smile, lids, blink = IX["AU12"], IX["AU7"], IX["AU45"]
    real = polite = away = 0
    moved = 0.0
    for prev, f in zip([None] + frames[:-1], frames):
        if f["au"][smile] > 0.3:
            if f["au"][lids] > base.mean[lids] + 0.08:
                real += 1
            else:
                polite += 1
        away += looking_away(f, base)
        if prev:
            moved += sum(abs(a - b) for i, (a, b) in enumerate(zip(f["au"], prev["au"])) if i != blink)
    return {
        "secs": secs,
        "events": events,
        "au": [mean(c) for c in zip(*(f["au"] for f in frames))] if n else [0.0] * len(AUS),
        "blink": 60 * sum(e["code"] == "AU45" for e in events) / secs,
        "flash": 10 * sum(e["flash"] for e in events) / secs,
        "real": real / max(1, n),
        "polite": polite / max(1, n),
        "away": away / max(1, n),
        "moved": moved / secs,
        "lop": mean([f["lop"] for f in frames]),
    }


def features(frames, base, voice=()):
    """Each feature runs from -1 (much less than the warm-up) to 1 (much more)."""
    s, b = summarise(frames, base), base.stats

    def shift(code):
        i = IX[code]
        return clamp((s["au"][i] - base.mean[i]) / (2 * (base.sd[i] + 0.04)))

    x = {
        "real_smile": clamp(2 * (s["real"] - b["real"])),
        "polite_smile": clamp(2 * (s["polite"] - b["polite"])),
        "chin": shift("AU17"),
        "press": shift("AU24"),
        "busy": clamp(math.log((s["moved"] + 0.2) / (b["moved"] + 0.2))),
        "blink": clamp((s["blink"] - b["blink"]) / 20),
        "brow_down": shift("AU4"),
        "stretch": shift("AU20"),
        "away": clamp(2 * (s["away"] - b["away"])),
        "brow_up": shift("AU1"),
        "flash": clamp((s["flash"] - b["flash"]) / 4),
        "lopsided": clamp((s["lop"] - base.lop) / 0.15),
    }
    x.update(voice_features(voice, base))
    return x, s


# ------------------------------------------------------------------ the machine


class Machine:
    """Keeps one baseline and one set of weights for each player."""

    def __init__(self, names):
        self.reader = Reader(names)
        self.drama = 8.0
        self.players = {}
        self.clips = {}
        self.log = []
        self.begin(None, "idle")

    def player(self, name):
        return self.players.setdefault(name, {"base": None, "w": dict(PRIOR)})

    # -- live

    def begin(self, name, phase):
        self.name, self.phase = name, phase
        self.frames, self.voice, self.seen, self.level = [], [], 0, 0.0
        base = self.players.get(name, {}).get("base")
        self.spotter = Spotter(base) if base and phase == "answer" else None

    def push(self, t, values, matrix=None, voice=None):
        """One video frame in, live readings out. values is None if no face was found.

        voice is [loudness in dB, pitch in Hz or None], if there is a microphone.
        """
        self.seen += 1
        if voice and self.phase != "idle":
            self.voice.append((t, voice[0], voice[1]))
        if values is None:
            return {"face": False}
        f = self.reader.frame(t, values, matrix)
        if self.phase != "idle":
            self.frames.append(f)
        events = []
        if self.spotter:
            events = self.spotter.step(f)
            base = self.spotter.base
            off = sorted((abs(x - m) / (s + 0.08) for x, m, s in zip(f["au"], base.mean, base.sd)), reverse=True)
            self.level += 0.12 * (clamp(mean(off[:4]) / 5, 0, 1) - self.level)
        return {"face": True, "au": f["au"], "level": self.level, "events": events}

    def finish(self, clip=None):
        """End a warm-up or an answer."""
        cover = len(self.frames) / max(1, self.seen)
        enough = len(self.frames) >= 20 and cover >= 0.5
        out = {"ok": enough, "cover": cover, "frames": len(self.frames)}
        if enough and self.phase == "warmup":
            self.player(self.name)["base"] = base = Baseline(self.frames, self.voice)
            out["voice"] = base.voice is not None
            out["blink"] = base.stats["blink"]
        elif enough and self.phase == "answer":
            base = self.player(self.name)["base"]
            x, s = features(self.frames, base, self.voice)
            out["voice"] = listen(self.voice) is not None
            self.clips[clip] = {"name": self.name, "x": x}
            out["flashes"] = sum(e["flash"] for e in s["events"])
            out["events"] = len(s["events"])
        self.begin(self.name, "idle")
        return out

    # -- guessing

    def pull(self, w, x):
        """Positive pulls toward lie, negative toward truth."""
        return {k: self.drama * w[k] * x[k] for k in KEYS}

    def tells(self, w, x):
        pulls = sorted(self.pull(w, x).items(), key=lambda kv: -abs(kv[1]))
        return [
            {"label": LABEL[k][0], "code": LABEL[k][1], "more": x[k] > 0,
             "toward": "lie" if p > 0 else "truth", "size": abs(p)}
            for k, p in pulls[:3] if abs(p) > 0.02
        ]

    def judge(self, clip):
        """Truth or bluff: logistic regression, the simplest yes/no model in ML.

        Add up weight x feature, then squash the total to a number from 0 to 1.
        """
        c = self.clips[clip]
        w = self.player(c["name"])["w"]
        p = sigmoid(sum(self.pull(w, c["x"]).values()))
        return {"suspicion": p, "says": "lie" if p > 0.5 else "truth", "tells": self.tells(w, c["x"])}

    def compare(self, clips):
        """Centre each clip on the average of the set, so only differences count."""
        xs = [self.clips[c]["x"] for c in clips]
        mid = {k: mean([x[k] for x in xs]) for k in KEYS}
        return [{k: x[k] - mid[k] for k in KEYS} for x in xs]

    def judge_set(self, clips):
        """Two truths and a lie: share out 100% of the suspicion (a softmax)."""
        w = self.player(self.clips[clips[0]]["name"])["w"]
        xs = self.compare(clips)
        e = [math.exp(clamp(sum(self.pull(w, x).values()), -30, 30)) for x in xs]
        shares = [v / sum(e) for v in e]
        pick = shares.index(max(shares))
        return {"shares": shares, "pick": pick, "tells": self.tells(w, xs[pick])}

    # -- learning

    def nudge(self, name, xs, errors):
        """One step of gradient descent: move each weight so this guess would have been better."""
        w = self.player(name)["w"]
        before = dict(w)
        for x, err in zip(xs, errors):
            for k in KEYS:
                w[k] += LEARNING_RATE * err * x[k]
        moved = max(KEYS, key=lambda k: abs(w[k] - before[k]))
        change = w[moved] - before[moved]
        if abs(change) < 0.002:
            return {"learned": None}
        return {"learned": LABEL[moved][0], "code": LABEL[moved][1], "toward": "lie" if change > 0 else "truth"}

    def learn(self, clip, lied):
        c = self.clips[clip]
        p = self.judge(clip)["suspicion"]
        return self.nudge(c["name"], [c["x"]], [(1 if lied else 0) - p])

    def learn_set(self, clips, lie):
        shares = self.judge_set(clips)["shares"]
        errors = [(1 if i == lie else 0) - s for i, s in enumerate(shares)]
        return self.nudge(self.clips[clips[0]]["name"], self.compare(clips), errors)

    # -- measuring accuracy (the lab page)

    def peek(self):
        """Dials for the answer so far, from the starting weights."""
        base = self.players.get(self.name, {}).get("base")
        if not base or len(self.frames) < 20:
            return None
        x, _ = features(self.frames, base, self.voice)
        return {"x": x, "suspicion": self.fixed(x)}

    def fixed(self, x, keys=KEYS):
        return sigmoid(self.drama * sum(PRIOR[k] * x[k] for k in keys))

    def bench(self, clip, lied):
        """Guess first, then learn, so no clip is ever scored by weights that saw it."""
        x = self.clips[clip]["x"]
        scores = {
            "both": self.fixed(x),
            "face": self.fixed(x, [k for k in KEYS if k not in VOICE]),
            "voice": self.fixed(x, VOICE),
            "learned": self.judge(clip)["suspicion"],
        }
        self.learn(clip, lied)
        self.log.append({"name": self.clips[clip]["name"], "lied": lied, "scores": scores, "x": x})
        return self.log[-1]

    def undo(self):
        """Drop the last clip and rebuild that player's weights from what is left."""
        if self.log:
            name = self.log.pop()["name"]
            self.player(name)["w"] = dict(PRIOR)
            for row in self.log:
                if row["name"] == name:
                    w = self.player(name)["w"]
                    p = sigmoid(sum(self.pull(w, row["x"]).values()))
                    self.nudge(name, [row["x"]], [(1 if row["lied"] else 0) - p])

    def report(self):
        out = {}
        for how in ("both", "face", "voice", "learned"):
            calls = [(r["scores"][how], r["lied"]) for r in self.log if abs(r["scores"][how] - 0.5) > 1e-9]
            right = sum((p > 0.5) == lied for p, lied in calls)
            out[how] = {"right": right, "n": len(calls), "range": wilson(right, len(calls)),
                        "lies_caught": sum(p > 0.5 and lied for p, lied in calls), "lies": sum(l for _, l in calls),
                        "false_alarms": sum(p > 0.5 and not lied for p, lied in calls), "truths": sum(not l for _, l in calls)}
        return out

    def table(self, name=None):
        w = self.players.get(name, {}).get("w", PRIOR)
        return [
            {"key": key, "label": label, "code": code, "d": d, "k": k, "start": PRIOR[key], "now": w[key]}
            for key, label, code, d, k in FEATURES
        ]


def wilson(right, n):
    """95% range for the true hit rate (Wilson interval): wide with few clips."""
    if not n:
        return None
    z, p = 1.96, right / n
    mid = (p + z * z / (2 * n)) / (1 + z * z / n)
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return [max(0.0, mid - half), min(1.0, mid + half)]


# ---------------------------------------------------- the door to the web page

machine = None


def call(name, args):
    """The page calls everything through here, with JSON in and JSON out."""
    global machine
    args = json.loads(args)
    if name == "start":
        machine = Machine(args[0])
        out = [{"code": c, "name": n} for c, n, _ in AUS]
    elif name == "drama":
        machine.drama = float(args[0])
        out = None
    else:
        out = getattr(machine, name)(*args)
    return json.dumps(out)
