"""Calibrated voice controls. Keep search and export bounds together."""

# initial step, lower bound, upper bound, fallback value
AXES = {
    "contrast": (0.31, 0.6, 2.6, 1.8),
    "presence": (1.1, -3.5, 2.5, 0.0),
    "voicedTreble": (1.75, -3.0, 5.0, 0.0),
    "breathTilt": (2.15, -3.0, 7.0, 0.0),
    "lowAttack": (0.28, 0.0, 0.9, 0.0),
    "highAttack": (0.22, 0.0, 0.75, 0.0),
    "balance": (0.28, 0.0, 1.2, 0.0),
    "sibilance": (2.15, -8.0, 3.0, 0.0),
    "brightness": (0.75, -0.5, 3.0, 1.0),
    "depth": (0.19, -0.48, 0.36, 0.0),
    "airiness": (0.21, 0.72, 1.72, 1.17),
    "onset": (0.68, 1.6, 4.2, 2.8),
    "hiss": (0.13, 0.7, 1.4, 1.0),
    "energy": (0.17, 0.50, 1.28, 0.9),
    "variation": (0.036, 0.0, 0.15, 0.018),
    "edges": (0.38, 0.0, 1.65, None),
    "microPitch": (0.28, 0.0, 1.0, None),
    "localPitch": (1.0, 0.0, 4.0, None),
    "pitchTurn": (0.65, 0.0, 2.4, None),
    "consonantColour": (0.35, 0.0, 1.35, None),
    "vowelColour": (0.32, 0.0, 1.35, None),
    "colourMotion": (0.4, 0.0, 1.45, None),
    "colourLevel": (0.35, 0.0, 1.2, None),
    "equalization": (0.34, 0.0, 1.35, None),
    "transition": (0.28, -0.36, 0.95, None),
    "edgeLift": (0.5, -0.5, 1.45, None),
    "airEdges": (0.32, -0.24, 1.35, None),
    "definition": (0.42, 0.0, 1.65, None),
    "shimmer": (0.37, 0.0, 1.5, None),
    "tiltMotion": (0.40, 0.0, 1.6, None),
    "turbulence": (0.24, 0.0, 1.05, None),
    "mix": (0.18, 0.16, 1.12, None),
    "interpolation": (0.42, 0.0, 1.0, None),
    "timingTone": (0.42, 0.0, 1.6, None),
    "breathPulse": (0.24, 0.0, 1.2, 0.0),
    "breathPhase": (0.12, -0.5, 0.5, 0.0),
    "grainOverlap": (0.38, 0.0, 1.0, 0.0),
    "cycleBlend": (0.37, 0.0, 1.0, None),
    "ripple": (0.36, 0.0, 1.25, None),
    "projection": (0.38, 0.0, 1.5, 0.0),
    "register": (0.28, 0.0, 1.25, None),
    "pitchDetail": (0.28, 0.0, 1.35, None),
    "paceDetail": (0.24, 0.0, 1.35, None),
    "levelDetail": (0.26, 0.0, 1.35, None),
    "inflection": (0.28, 0.0, 1.35, None),
    "elasticity": (0.25, 0.0, 1.15, None),
    "context": (0.45, 0.0, 2.25, None),
    "accentRange": (0.25, 0.65, 1.7, None),
    "landing": (0.32, -0.15, 0.9, 0.0),
    "dynamics": (0.24, -0.16, 0.82, 0.0),
    "accentGain": (0.1, -0.12, 0.32, 0.0),
    "stopRelease": (0.5, 0.0, 1.0, 0.0),
    "stopFocus": (0.55, 0.0, 1.0, 0.0),
    "stopHold": (0.45, 0.0, 1.0, 1.0),
    "sLength": (0.48, 0.0, 2.0, 0.0),
    "sValley": (0.35, 0.0, 1.65, 0.0),
    "linkage": (0.28, 0.0, 0.7, 0.0),
    "pauseJoin": (0.10, 0.0, 0.83, None),
    "affinity": (0.62, 0.0, 4.0, None),
    "accentBend": (0.47, 0.0, 2.2, None),
    "accentPitch": (0.44, 0.0, 1.7, None),
    "accentWeight": (0.5, 0.0, 1.8, None),
    "vowelTiming": (0.37, 0.0, 1.5, None),
    "consonantTiming": (0.37, 0.0, 1.5, None),
    "pauseLength": (0.27, 0.45, 1.8, None),
    "phrasing": (0.48, 0.0, 1.25, 0.0),
    "timing": (0.055, 0.90, 1.12, 1.0),
    "stress": (0.050, -0.08, 0.14, 0.0),
    "phraseEnd": (0.095, -0.14, 0.24, 0.0),
    "articulation": (0.26, 0.45, 1.48, 1.0),
    "smoothing": (0.75, 1.0, 3.8, 2.4),
    "vowelTurn": (0.32, -0.35, 1.25, 0.0),
    "pitchScale": (0.13, 0.86, 1.4, 1.0),
    "melody": (0.18, 0.74, 1.46, 1.0),
    "movement": (0.29, 0.48, 1.75, None),
    "consistency": (0.39, 0.0, 2.25, None),
    "emphasis": (0.35, 0.45, 1.95, 1.0),
}


def validate_policy(policy):
    if (
        set(policy) != {"pace", "ending", "variety", "repeat"}
        or type(policy["repeat"]) != bool
        or any(
            type(policy[k]) not in (float, int) or not 0.0 <= policy[k] <= 12.0
            for k in ("pace", "ending", "variety")
        )
    ):
        raise ValueError("Invalid take selection policy")


def check_settings(current, available=None):
    if not isinstance(current, dict):
        raise TypeError("Supply a mapping from voice controls to numbers")
    if available is not None:
        unsupported = sorted(set(current) - set(available))
        if unsupported:
            raise ValueError(f"Unsupported controls for this model {unsupported}")
    for k, v in current.items():
        if k not in AXES or type(v) not in (float, int):
            raise ValueError(f"Invalid voice control {k}")
        _, lo, hi, _ = AXES[k]
        if not lo <= v <= hi:
            raise ValueError(f"Out of bounds {k}={v}")


def model_settings(data):
    """Only expose controls consumed by this model and its active generators."""
    start = {k: row[3] for k, row in AXES.items() if row[3] is not None}
    for name, field, key in [
        ("movement", "accents", "movement"),
        ("mix", "render", "mix"),
        ("ripple", "phonation", "strength"),
    ]:
        if field in data:
            start[name] = data[field].get(key, 1.0)
    if len(data["delivery"].get("mean", [])) == 20:
        start.update(register=0.0)
    if len(data["delivery"].get("mean", [])) == 35:
        start.update(pitchDetail=0.6, paceDetail=0.5, levelDetail=0.6)
    if data.get("accents", {}).get("affinity"):
        start.update(affinity=0.0)
    if data.get("accents", {}).get("rank"):
        start.update(accentPitch=0.0, accentWeight=0.0)
        if data["accents"]["rank"].get("layers"):
            start.update(accentBend=0.0)
    if data.get("rhythm"):
        start.update(vowelTiming=0.0, consonantTiming=0.0)
    if data.get("pauses"):
        start.update(pauseJoin=0.51, pauseLength=1.0)
    if data["delivery"].get("cues"):
        start.update(context=1.0, accentRange=1.0)
        if data["delivery"]["cues"].get("kinds") or data["delivery"]["cues"].get("layers"):
            start.update(inflection=0.64, elasticity=0.36)
    if data.get("phonation", {}).get("periods"):
        start.update(
            shimmer=0.6, tiltMotion=0.6, turbulence=0.33, interpolation=0.0, timingTone=0.0, cycleBlend=0.0
        )
    if data.get("colour"):
        start.update(consonantColour=0.0, vowelColour=0.0, colourMotion=1.0, colourLevel=1.0)
    if data.get("subband"):
        start.update(equalization=1.0)
    if data.get("stability"):
        if not data.get("phonation", {}).get("periods"):
            raise ValueError("Pulse adaptation requires linked ParticleGAN periods")
        start.update(edges=0.8, airEdges=0.4, definition=0.0, edgeLift=0.0, transition=0.0)
        if "layers" in data["stability"]:
            start.update(microPitch=0.58)
            if "contourScale" in data["stability"]:
                start.update(localPitch=0.0, pitchTurn=0.0)
    if len(data.get("accents", {}).get("mean", [])) == 27:
        start.update(consistency=1.0)
    if "accents" not in data or "syllables" not in data["accents"]:
        start.pop("emphasis")
        start.pop("movement", None)
    check_settings(data.get("performance", {}), start)
    start.update(data.get("performance", {}))
    check_settings(start)
    return start


# Restrict per-character changes to controls with independent audio outputs.
# Phrase and syllable planning, speaking speed and pause timing stay shared.
FILTER_AXES = set(AXES) - {
    "register",
    "projection",
    "affinity",
    "accentBend",
    "accentPitch",
    "accentWeight",
    "vowelTiming",
    "consonantTiming",
    "timing",
    "stress",
    "phraseEnd",
    "melody",
    "movement",
    "emphasis",
    "context",
    "inflection",
    "elasticity",
    "pitchDetail",
    "paceDetail",
    "levelDetail",
    "consistency",
    "pauseJoin",
    "pauseLength",
    "sLength",
    "sValley",
    "stopRelease",
    "stopFocus",
    "stopHold",
    "accentRange",
    "articulation",
    "landing",
    "dynamics",
    "accentGain",
    "linkage",
    "phrasing",
}


def check_tuning(tuning, available):
    if not isinstance(tuning, list) or len(tuning) != 4:
        raise ValueError("Use four voice calibration mappings")
    for row in tuning:
        check_settings(row, FILTER_AXES.intersection(available))


def shared_axes(point, tuning):
    """Only search controls that affect every voice. Keep speaker overrides frozen."""
    if tuning is None:
        return set(point)
    check_tuning(tuning, point)
    return set(point).difference(*tuning)


def blend(left, right, fraction):
    """Interpolate the controls the player actually reads, keeping the left weights.

    A speaker override masks the corresponding shared setting. Interpolating
    those dictionaries independently can leave an entire voice unchanged.
    """
    if type(fraction) not in (float, int) or not 0 <= fraction <= 1:
        raise ValueError("Choose a fraction between zero and one")
    a, b = model_settings(left), model_settings(right)
    if a.keys() != b.keys() or left.get("profiles") != right.get("profiles"):
        raise ValueError("Use models with matching controls and speaker order")
    rows = []
    for model in (left, right):
        tuning = model.get("tuning", [{}, {}, {}, {}])
        check_tuning(tuning, a)
        rows.append(tuning)

    def lerp(x, y):
        if fraction == 1:
            return y
        if fraction == 0 or x == y:
            return x
        return round(x + fraction * (y - x), 7)

    point = {k: lerp(x, b[k]) for k, x in a.items()}
    tuning = [
        {k: v for k in sorted(x.keys() | y.keys()) if (v := lerp(x.get(k, a[k]), y.get(k, b[k]))) != point[k]}
        for x, y in zip(*rows, strict=True)
    ]
    check_settings(point, a)
    check_tuning(tuning, a)
    return point, tuning
