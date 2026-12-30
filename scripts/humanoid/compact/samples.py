"""Synthetic pairs for a tiny editor of Skeleton's single motion.json line.

There are no meshes, motion recordings, language-model responses or private
instructions in this corpus. Each example describes a candidate, an optional
short correction, and the entire ground-truth patch. Pointer targets reference
opaque scalar tokens so an uncommon wrist reach needs no new vocabulary.
"""

from __future__ import annotations

import functools
import operator
import random
import re

FIELDS = ["facing", "hips", "shoulders", "neck", "wrists", "reach"]
DIRECTIONS = ["+X", "-X", "+Z", "-Z"]
FLIP = dict(zip(DIRECTIONS, ["-X", "+X", "-Z", "+Z"]))
# Text tokens in the reply. A pointer action emits exactly one raw scalar.
PATCH = [
    "--- ",
    "a/motion.json\n",
    "+++ ",
    "b/motion.json\n",
    "@@ -1 +1 @@\n",
    '-{"fit":null}\n',
    '+{"fit":{',
    '"facing":"',
    '"',
    ',"hips":',
    ',"shoulders":',
    ',"neck":',
    ',"wrists":',
    ',"reach":',
    "}}",
    "<end>",
]
STEPS = [
    0,
    1,
    2,
    3,
    4,
    5,
    6,
    7,
    "facing",
    8,
    9,
    "hips",
    10,
    "shoulders",
    11,
    "neck",
    12,
    "wrists",
    13,
    "reach",
    14,
    15,
]
ALIASES = {
    "facing": ["facing", "face", "front", "direction", "facing direction", "head and toes"],
    "hips": ["hips", "hip", "pelvis", "hip height", "hips height", "hip joint", "pelvis height"],
    "shoulders": [
        "shoulders",
        "shoulder",
        "shoulder height",
        "arm sockets",
        "shoulder line",
        "both shoulders",
    ],
    "neck": ["neck", "neck height", "base of the neck", "neck joint", "neckline", "neck base"],
    "wrists": ["wrists", "wrist", "wrist height", "both wrists", "cuffs", "hands", "wrist joints"],
    "reach": ["reach", "wrist reach", "spread", "arm spread", "arm reach", "horizontal reach"],
}
RELATIVE = {
    "up": [
        "raise the @",
        "move the @ higher",
        "lift @",
        "move @ up",
        "higher @",
        "@ higher",
        "@ up",
        "raise @ slightly",
        "the @ are too low",
        "put the @ up a bit",
        "bring @ up",
        "shift @ upwards",
        "lift both @",
    ],
    "down": [
        "lower the @",
        "put @ down",
        "bring @ down",
        "move @ lower",
        "lower @",
        "drop the @",
        "lower @ slightly",
        "the @ are too high",
        "@ a bit lower",
        "@ down",
        "shift @ downwards",
        "lower both @",
    ],
    "wider": [
        "increase @",
        "widen the @",
        "longer @",
        "more @",
        "bigger @",
        "extend @ slightly",
        "wider @",
        "widen @",
        "@ wider",
        "expand @",
    ],
    "narrower": [
        "decrease @",
        "shorten @",
        "shorter @",
        "less @",
        "smaller @",
        "reduce @ a bit",
        "narrower @",
        "narrow the @",
        "@ narrower",
        "reduce @",
    ],
}
REVERSE = [
    "turn around",
    "turn the character around",
    "reverse facing",
    "reverse direction",
    "face the other way",
    "flip the direction",
    "flip facing",
    "facing backwards",
    "reverse the front",
    "use the opposite direction",
    "turn it around",
    "flip the front",
]
ABSOLUTE = [
    "use @ #",
    "set @ to #",
    "set the @ to #",
    "use # for @",
    "put the @ at #",
    "@ at #",
    "@ = #",
    "@ is #",
    "@ #",
    "@ to # instead",
    "change @ to #",
    "please use @ #",
    "@ should be #",
    "make the @ #",
    "use # as @",
    "i want @ at #",
    "@ : #",
    "move @ to #",
    "@ needs to be #",
]
DIRECTION = [
    "the nose and both feet point towards #",
    "the actor looks towards #",
    "the toes point #",
    "turn towards #",
    "looks #",
    "face # instead",
    "use # as front",
    "it faces #",
    "the front is #",
    "look along #",
    "turn to #",
]
NEUTRAL = [
    "",
    "leave the rest alone",
    "relaxed arms",
    "keep the measured proportions",
    "standing goblin",
    "an upright character",
    "standing with both feet apart",
    "use the measured values",
    "use the measurements",
    "keep all other numbers unchanged",
    "a relaxed standing pose",
    "fit the character",
    "fit the arms",
    "check the cuffs",
    "fit this standing character with relaxed arms",
    "a small goblin with boots",
    "keep the other measurements",
    "everything else stays the same",
    "a short adventurer",
    "check the hands",
    "soft boots",
    "my character is wearing a shirt",
    "keep the pose",
]
JOIN = [", ", ". ", " and ", " then ", " ; ", " , and ", " also ", "\n"]
# Distractions without an instruction are common in character descriptions.
# Draw out-of-vocabulary tokens, clothing, counts and descriptions as neutral.
EXTRAS = [
    "in the back",
    "it has three coins",
    "there are two bracelets",
    "model 1",
    "model 2",
    "number 3 looks good",
    "hold two things",
    "one hat",
    "the boots are thick",
    "wool pants and 2 belts",
    "i made this today",
    "keep everything",
    "turntable",
    "upright humanoid",
    "just use the estimate",
    "large head",
    "standard relaxed arms",
    "he is relaxed",
    "try this one please",
]
ABSOLUTE += [
    "could @ be #",
    "i want # at the @",
    "use a @ of #",
    "from the floor @ should be #",
    "at @ put #",
    "i need @ of #",
    "put # at the @",
    "make @ exactly #",
    "place the @ at # percent",
]
STEPS_UP = [
    "add ? points to @",
    "take @ up ?",
    "lift @ by ?%",
    "move @ higher by ?",
    "raise @ ? points",
    "increase @ by ?",
    "? points higher at @",
    "shift the @ up by ? percent",
    "make the @ ? higher",
    "move the @ up ?",
    "bring @ up ?%",
    "make @ ? points wider",
    "extend @ by ?",
    "@ plus ?",
]
STEPS_DOWN = [
    "subtract ? from @",
    "take ? off @",
    "take @ down ?",
    "drop @ by ?%",
    "move @ lower by ?",
    "lower @ ? points",
    "decrease @ by ?",
    "? lower at @",
    "shift the @ down by ? percent",
    "move the @ down ?",
    "bring @ down ?%",
    "make @ ? points narrower",
    "shorten @ by ?",
    "@ minus ?",
]
SPECIAL = [
    "<pad>",
    "<unk>",
    "<higher1>",
    "<lower1>",
    "<higher3>",
    "<lower3>",
    "<measured>",
    "<notes>",
    "<pins>",
    "<value>",
    "<above>",
    "<below>",
    "<axis>",
    "<reverse>",
    "<number>",
    "<direction>",
    "<begin>",
    "<copy>",
]
WORDS = re.compile(r"[+-][xz]|\d+(?:\.\d+)?|[a-z]+|[,.:=%!?;]|\n")


def words(text):
    return [{"1": "one", "2": "two", "3": "three"}.get(t, t) for t in WORDS.findall(text.lower())]


SENTENCES = (
    ["point"]
    + EXTRAS
    + ABSOLUTE
    + DIRECTION
    + NEUTRAL
    + REVERSE
    + JOIN
    + STEPS_UP
    + STEPS_DOWN
    + ["one two three"]
    + [", : . = % ; ! ? \n"]
    + functools.reduce(operator.iadd, ALIASES.values(), [])
    + functools.reduce(operator.iadd, RELATIVE.values(), [])
)
VOCAB = SPECIAL + sorted({w for phrase in SENTENCES for w in words(phrase)})
IDS = {v: i for i, v in enumerate(VOCAB)}
SOURCE = 100
PTR = len(PATCH)
BOS = IDS["<begin>"]
COPY = IDS["<copy>"]
SIZE = len(VOCAB) + len(PATCH)


def encode(plan, notes="", pins=None):
    vals = {}
    ids = []

    def put(symbol, value=None):
        if value is not None:
            vals[len(ids)] = value
        ids.append(IDS.get(symbol, 1))

    put("<measured>")
    put("facing")
    put("<axis>", plan["facing"])
    put("<reverse>", FLIP[plan["facing"]])
    for key in FIELDS[1:]:
        v = plan[key]
        put(key)
        put("<value>", v)
        put("<above>", round(v + 2, 2))
        put("<below>", round(v - 2, 2))
        put("<higher1>", round(v + 1, 2))
        put("<lower1>", round(v - 1, 2))
        put("<higher3>", round(v + 3, 2))
        put("<lower3>", round(v - 3, 2))
    put("<notes>")
    for token in words(notes):
        if token[0].isdigit():
            put("<number>", float(token))
        elif token[0] in "+-":
            put("<direction>", token.upper())
        else:
            put(token)
    if pins:
        put("<pins>")
        for key, value in pins.items():
            put(key)
            put("<direction>" if key == "facing" else "<number>", value)
    if len(ids) > SOURCE:
        raise ValueError("too long")
    return ids, vals


def example(rng, mode="mixed"):
    c = rng.choice
    n = rng.randint
    plan = {
        "facing": c(DIRECTIONS),
        "hips": n(29, 53),
        "shoulders": n(55, 79),
        "neck": 0,
        "wrists": n(25, 56),
        "reach": n(1230, 3250) / 100,
    }
    plan["shoulders"] = max(plan["hips"] + 15, plan["shoulders"])
    plan["neck"] = plan["shoulders"] + n(5, 10)
    plan["wrists"] = min(plan["shoulders"] - 4, plan["wrists"])
    flds = rng.sample(FIELDS, c([0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 3, 3, 4, 5]))
    fragments = []
    pins = {}
    ptr = {k: 2 if k == "facing" else 5 + 8 * (i - 1) for i, k in enumerate(FIELDS)}
    if rng.random() < 0.32:
        fragments.append(c(NEUTRAL))
    note_pointers = []
    for f in flds:
        key = c(ALIASES[f])
        val = c(DIRECTIONS) if f == "facing" else round(plan[f] + c([-3, -1.5, -1, 0.25, 1, 1.5, 3]), 2)
        action = c(
            [
                "pin",
                "pin",
                "pin",
                "absolute",
                "absolute",
                "absolute",
                "relative",
                "relative",
                "count",
                "count",
                "count",
            ]
            if mode == "mixed"
            else [mode]
        )
        if action == "pin":
            pins[f] = val
            continue
        if action == "absolute":
            fmt = c(DIRECTION if f == "facing" and rng.random() < 0.55 else ABSOLUTE)
            number = str(val) + ("%" if f != "facing" and rng.random() < 0.5 else "")
            fragment = fmt.replace("@", key).replace("#", number)
            note_pointers.append(f)
        elif f == "facing":
            fragment = c(REVERSE)
            ptr[f] = 3
        else:
            direction = c([0, 1])
            if action == "count":
                amount = n(1, 3)
                quantity = c([str(amount), ["", "one", "two", "three"][amount]])
                fragment = c([STEPS_UP, STEPS_DOWN][direction]).replace("@", key).replace("?", quantity)
                if amount == 1:
                    fragment = fragment.replace("points", "point")
                ptr[f] += [0, 3, 1, 5][amount] + direction
            else:
                rule = (["wider", "narrower"] if f == "reach" else ["up", "down"])[direction]
                fragment = c(RELATIVE[rule]).replace("@", key)
                ptr[f] += direction + 1
        fragments.append(fragment)
    if rng.random() < 0.35:
        fragments.append(c(NEUTRAL))
    if rng.random() < 0.32:
        fragments.insert(c([0, len(fragments)]), c(EXTRAS))
    if rng.random() < 0.55:
        # Teach <unk> in several positions. It has no action by itself.
        for i, phrase in enumerate(fragments):
            if rng.random() < 0.45:
                chunks = phrase.split()
                for _ in range(n(1, 3)):
                    chunks.insert(
                        n(0, len(chunks)), c(["unknown", "unknown", "unknown", "the", "a", "both", "please"])
                    )
                fragments[i] = " ".join(chunks)
    notes = c(JOIN).join(x for x in fragments if x)
    if rng.random() < 0.28:
        notes = "unknown " * n(1, 4) + notes + c([".", " ?", " !", " unknown"])
    if rng.random() < 0.18:
        notes += c([" !", " ?", " ...", " %", " ;", ":", ",", "."])
    try:
        prompt, values = encode(plan, notes, pins)
    except ValueError:
        return example(rng, mode)
    dynamic = iter(note_pointers + list(pins))
    for j, t in enumerate(prompt):
        if t == IDS["<number>"] or t == IDS["<direction>"]:
            ptr[next(dynamic)] = j
    expected = {k: values[p] for k, p in ptr.items()}
    labels = [v if isinstance(v, int) else PTR + ptr[v] for v in STEPS]
    seq = (
        prompt
        + [0] * (SOURCE - len(prompt))
        + [BOS]
        + [v + len(VOCAB) if v < PTR else COPY for v in labels[:-1]]
    )
    return seq, labels, {"plan": plan, "notes": notes, "pins": pins, "expected": expected}


def spec():
    return {"fields": FIELDS, "vocab": VOCAB, "patch": PATCH, "source": SOURCE, "tokens": len(STEPS)}


if __name__ == "__main__":
    r = random.Random(4282)
    for _ in range(4):
        seq, labels, data = example(r)
        print(data)
        print(
            "".join(
                PATCH[d] if d < PTR else str(encode(data["plan"], data["notes"], data["pins"])[1][d - PTR])
                for d in labels
            )
        )
    print(len(VOCAB), len(STEPS))
