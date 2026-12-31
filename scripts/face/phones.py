"""Convert English spelling to sounds for speaking new lines in games.

The classifier for recorded lines deliberately merges sounds that look
alike. Here we distinguish them (e.g. b, p, m) and also retain schwa.
"""

import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re

import torch

from corpus import INDEX, V, split
from quantized import encode
from words import ALPHABET, FRAMES, metric, model, tensors, train, words

PHONES = ["pau"] + sorted(key for key, value in INDEX.items() if value)
# Give common game words exact pronunciations. Keep this list independent
# of the word accuracy calculation, which never uses the dictionary.
GAME = """
zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen
eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand point points score
hi hello hey how you doing welcome thanks thank please ready play playing start go game win won over lose lost
level complete completed next again try lives left right up down jump run press space enter key keys click tap
move find found secret hidden treasure shoot fire attack dodge hit collect collected coin coins star stars
lucky great good job nice work can can't don't did didn't let's that's you've you're it's we'll
time second seconds minute minutes remaining more need new high best record save load reset quit pause continue
help say speak name player captain map open door chest pick flag finish line red green yellow blue black white
look out watch careful here there behind hurry stop wait listen yes no bravo hooray congratulations amazing
first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth
sixteenth seventeenth eighteenth nineteenth twentieth thirtieth fortieth fiftieth sixtieth seventieth eightieth ninetieth
percent minus plus times half double triple tie highest final rank records restart restore menu touch keyboard controller
orange purple gray grey silver gold iron sword swords shield shields armor armour weapon weapons arrow arrows spear
ocean mountain island exit entrance floor diamonds inventory collecting above nearby release climb climbing falling danger
hero heroes knight knights princess pirate pirates banana ghost ghosts pilot success brilliant excellent here's leads wounds
""".split()

# English games use both readings, e.g. "two lives" and "the dragon lives".
# Keep the training vocabulary and accuracy measurements on the first reading.
ALTERNATES = "bow bows close lead live lives read record records use wind wound".split()


def export(args, data):
    net = model(len(PHONES)).eval()
    info = torch.load(args.out / "phones.pt", map_location="cpu", weights_only=True)
    net.load_state_dict(info.pop("model"))
    rounded, layers = encode(net)
    prompts = (args.data / "cmu_us_slt_arctic/etc/txt.done.data").read_text("latin1")
    freq = Counter(
        w
        for line in re.findall(r'"(.*)"', prompts)
        if split(line) == "train"
        for w in re.findall("[a-z]+(?:'[a-z]+)*", line.lower())
        if w in data
    )
    common = {w: data[w] for w in GAME + ALTERNATES + [w for w, n in freq.most_common() if n >= 2] if w in data}
    second = words(args.dictionary, PHONES, variant=2)
    alternate = {w: second[w] for w in ALTERNATES}
    model_data = dict(letters=ALPHABET, common=common, alternate=alternate, frames=FRAMES, layers=layers,
                      phones=PHONES, shapes=[V[INDEX[p]] for p in PHONES])
    js = (
        "// Generated from CMUdict by scripts/face/phones.py. See NOTICE.md.\nexport const PHONES = "
        + json.dumps(model_data, separators=(",", ":"))
        + ";\n"
    )
    (args.out / "phones.mjs").write_text(js)
    info.update(common=len(common), alternate=len(alternate), sha256=hashlib.sha256(js.encode()).hexdigest())
    for name in (["dev", "test"] if args.test else ["dev"]):
        rows = [(w, s) for w, s in data.items() if split(w) == name]
        info["int8" + name.title()] = metric(rounded, tensors(rows, "cpu"))
    print(info)
    (args.out / "phones.json").write_text(json.dumps(info, indent=2) + "\n")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--out", type=Path, default=Path("face-runs"))
    p.add_argument("--data", type=Path, default=Path("face-runs/data"))
    p.add_argument("--dictionary", type=Path, default=Path("face-runs/cmudict.dict"))
    p.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    p.add_argument("--epochs", type=int, default=40)
    p.add_argument("--batch", type=int, default=512)
    p.add_argument("--export", action="store_true")
    p.add_argument("--test", action="store_true")
    args = p.parse_args()
    args.out.mkdir(exist_ok=True, parents=True)
    dataset = words(args.dictionary, PHONES)
    if not args.export:
        train(args, dataset, PHONES, "phones.pt")
    export(args, dataset)
