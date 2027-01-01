"""Check the acoustic measurements with controlled changes to the game signal."""

import argparse
import hashlib
import json
import subprocess
from pathlib import Path

import numpy as np
from naturalness import KEYS, compare, describe
from scipy.signal import butter, sosfilt


def check(a):
    ref = json.loads(a.reference.read_bytes())
    assert ref["split"] == "dev" and ref["keys"] == KEYS
    texts = [c["text"] for c in ref["items"][: a.count]]
    target = np.stack([c["measurements"] for c in ref["items"][: a.count]], axis=1)
    assert compare(target, target, ref["scale"])["gap"] == 0.0

    def speak(params):
        # Apply the deliberate pitch corruption to every character, even
        # when the voice model includes speaker-specific pitch calibration.
        model = json.loads(a.model.read_text().split("export const VOICE = ")[1].strip()[:-1])
        individual = model.get("tuning")
        if individual:
            individual = [
                dict(v, **{k: params[k] for k in ("pitchScale",) if k in params}) for v in individual
            ]
        request = json.dumps(
            {"parameters": params, "texts": texts, "delivery": "natural", "tuning": individual}
        )
        reply = subprocess.run(
            ["node", str(Path(__file__).with_name("reading.mjs")), str(a.model)],
            input=request.encode(),
            stdout=subprocess.PIPE,
            check=True,
        ).stdout
        header, pcm = reply.split(b"\n", 1)
        n = [t[0] for t in json.loads(header)]
        assert sum(n) * 2 == len(pcm)
        return np.split(np.frombuffer(pcm, "<i2").astype("f") / 32768, np.cumsum(n)[:-1]), hashlib.sha256(
            pcm
        ).hexdigest()

    def report(name, waves):
        data = np.stack([describe(x) for x in waves]).reshape(target.shape)
        result = compare(target, data, ref["scale"])
        print(
            name, round(result["gap"], 5), {k: round(v, 4) for k, v in result["groups"].items()}, flush=True
        )
        return data, result

    waves, digest = speak({})
    assert digest == speak({})[1]
    print("PCM SHA-256", digest, flush=True)
    normal, start = report("Normal", waves)
    # Scaling all samples cannot improve a loudness-normalized score.
    gain = describe(waves[0] * 0.5)
    np.testing.assert_allclose(gain, normal[0, 0], atol=0.002)
    try:
        describe(np.zeros(32000))
    except ValueError:
        pass
    else:
        raise AssertionError("Silence must fail")
    monotone, _ = speak({"pitchScale": 0.0})
    flat, test = report("Flat pitch", monotone)
    j = KEYS.index("pitchRangeST")
    assert flat[..., j].mean() < 0.5 * normal[..., j].mean()
    assert test["groups"]["intonation"] > start["groups"]["intonation"]
    slow, _ = speak({"timing": 1.4})
    long, test = report("Long vowels and consonants", slow)
    j = KEYS.index("speechSeconds")
    assert long[..., j].mean() > 1.2 * normal[..., j].mean()
    assert test["groups"]["rhythm"] > start["groups"]["rhythm"]
    filt = butter(6, 1700, fs=16000, output="sos")
    _, test = report("Low pass", [sosfilt(filt, w) for w in waves])
    assert test["groups"]["resonance"] > start["groups"]["resonance"]


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--reference", type=Path, required=True)
    p.add_argument("--model", type=Path, required=True)
    p.add_argument("--count", type=int, default=8)
    check(p.parse_args())
