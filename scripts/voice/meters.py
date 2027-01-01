"""Check offline speech meters. Only --download contacts the model registry."""

import argparse
import hashlib
import os
import tempfile
from pathlib import Path
from urllib.request import urlopen

UTMOS = "OpenVoiceOS-Model-Exports/utmos-onnx/resolve/417c324a2fbdaea0ed5db3c719ff108e18b8f019/"
CTC = "Xenova/wav2vec2-base-960h/resolve/a19f851b3d42865797e410752b4c570c871e4825/"
EMBED = "Alkd/speaker-embedding-onnx/resolve/edf8e8c67f02ad879326f49af2bd17d56612e88c/"
PRIMARY = {
    "utmos.onnx": (
        UTMOS + "utmos22_strong.onnx",
        "ece7ddb0999d0f12ffe8d7586b3618b8b6fa89269b5152288e4440d686409f69",
    ),
    "wav2vec/model.onnx": (
        CTC + "onnx/model.onnx",
        "e46614273f03ff4b87923a965e417fa72004825522cb007c9c25633b8475490d",
    ),
    "wav2vec/vocab.json": (
        CTC + "vocab.json",
        "4178db26b3c7570f6a47f14ac6a1c7b32950b8c2800fb097287e53776934f1c5",
    ),
    "wespeaker.onnx": (
        EMBED + "model.onnx",
        "fe9ad5d8200b998ab627916b27e792f03f72b514867f8f60c79fff98fda6e395",
    ),
}
FOLDS = [
    "0b4e22ccd1c818711a819d0fd40bd719e6824a75d71c10a0fede25e35b2ccc9c",
    "0822abd11c3631c24b8a4fc10edc9a1a3573866dd1e892ab3872edcb97d6baaf",
    "7daf44bea21e2308ab6a60a5002ef2bc9eb80ac23e3c74cb1bcbd96a5b4665da",
    "c7572a6de2d4a87556688c2ede1526a210236ebd3298bcbece54b0e6ea9dbd6b",
    "374180bd1fd9aaa1ec1912e0903be2203698023b6839a4dd0a7046be3248605e",
]


def verify(path, expected):
    with path.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != expected:
            raise ValueError(f"Content mismatch for {path.name}")


def obtain(path, remote, expected):
    if path.is_file():
        verify(path, expected)
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    name = None
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as out:
            name = Path(out.name)
            with urlopen("https://huggingface.co/" + remote, timeout=120) as res:
                while data := res.read(1024 * 1024):
                    out.write(data)
                    if out.tell() > 900_000_000:
                        raise ValueError("Unexpected size")
        verify(name, expected)
        # Never replace an existing file on a concurrent download.
        try:
            os.link(name, path)
        except FileExistsError:
            verify(path, expected)
    finally:
        if name is not None:
            name.unlink(missing_ok=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--download", action="store_true")
    p.add_argument(
        "--second",
        nargs="+",
        type=int,
        choices=range(len(FOLDS)),
        help="Check UTMOSv2 folds instead of the four primary files",
    )
    a = p.parse_args()
    files = PRIMARY
    if a.second:
        files = {}
        for fold in a.second:
            filename = f"utmosv2_fold{fold}.onnx"
            files[filename] = (UTMOS + filename, FOLDS[fold])
    for key, (remote, expected) in files.items():
        path = a.out / key
        if a.download:
            obtain(path, remote, expected)
        else:
            verify(path, expected)
        print(key, expected, flush=True)
