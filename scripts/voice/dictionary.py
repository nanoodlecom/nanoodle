"""Compact stress-marked pronunciations. Use training counts, never evaluate on these."""

import argparse
import hashlib
import json
import re
import zipfile
from collections import Counter
from pathlib import Path

from phrases import PHONES, VOWELS, read_lexicon

GAME_WORDS = """
a action activate adventure again ahead alien aliens alive already amazing angry animate
answer answers apple arcade arrow arrows asteroid asteroids attack attacks avatar avoid award
backpack backspace backwards badge ball banana bat beam begin behind better big bird black
block blocks blue bombs bonus boo boom boomerang boost boots boss bottom bounce break bridge
bronze bubble build bunny buttons calm camera careful carefully castle cat catch catching
caught caution celebrate challenge champion chance change chaos cheater checkpoint checkpoints
chests choose chosen classic click climb clockwise coin coins collect combo come compass
confirm congratulations control controller controls cool correct count countdown craft cube
cubes current damage dance dancing danger dash dead deadly defeat dialogue diamond direction
dodge dog don't door dragon dropping duck effect emerald enemies enemy enter escape every
everyone exit extra falling fast fight final finish fireball fireballs fires fireworks fishing
five flame flash float flying focus follow forward found fox free friendly friends friendship
frog game gamepad gate gem gems give glow glowing go gold golden grab great green guards guest
health hear heart hearts hello helmet help here hero heroes hey hi highscore hint hints hit
hits hold hole horizon hover hug hurry idle inside instructions inventory invite island item
items jacket jewels join joy joystick jump jumper jumping keep key keyboard keypad kill land
laser launch lava leaderboard left let's letter letters level levels life light lightning
lives locked long lose lucky magic many map march maximum meet meteor meteors minimum minutes
miss misses missing mission monster monsters mountain mouse move multiplayer music mute name
nanoodle new next nice night now number obstacles ok okay on oops open option orange out over
panda party passes path pause paused pencil perfect pile pink pip pirate pirates platform
platforms play player points port portal portals potato potion potions power powerups press
princess progress protection purple puzzle puzzles quest question questions quick rabbit
raiders reach ready red reload remaining repeat rescue reset restart retry return reward
rewards right ring rings robot rocket rockets roll rotate round run runner safe safer sailing
save saved scoot score screen second seconds secret select settings share shift ship shop side
sidekick sky slope slow small smith snow sonic sound space spacebar spaceship spaceships
sparkle sparkles sparkly speech speed spell spikes spin spoken spooky spot stack star starfly
stars starship start stick stone stronger swap swing switch switches tap tapping target
teleport thanks through thumbs tilt time timer tiny top touch touching train travel treasure
troll turn tutorial two type under unlock unlocked up update upgrade upgrades victory volcano
wait waiting walk warning watch waterfall welcome win winner wizard wolf world wow wrong
yellow you your zero zoo
"""
GAME = GAME_WORDS.split()


def counts(data):
    freq = Counter()
    path = data / "librispeech_alignments.zip"
    with path.open("rb") as fp:
        if (
            hashlib.file_digest(fp, "sha256").hexdigest()
            != "6ac1d003cf54dbf7968adc8f3a0ce59e0345d8458847477bb70d57f49c577b16"
        ):
            raise ValueError("Expected the pinned LibriSpeech word alignments")
    with zipfile.ZipFile(path) as z:
        for name in sorted(z.namelist()):
            if not name.startswith("train-clean-100/") or not name.endswith(".TextGrid"):
                continue
            with z.open(name) as source:
                first = source.read(16000).split(b'name = "phones"')[0]
                freq.update(t.decode() for t in re.findall(rb'text = "([a-z\']+)"', first))
    return freq


def encode(freq, dictpath, phones, count=12000):
    lex = read_lexicon(dictpath)
    assert phones["phones"] == PHONES
    lookup = set(GAME + list(phones["common"]) + [name for name, n in freq.most_common(count)])
    alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_!$()*+,:;"

    def phone(j, s):
        if not s:
            return alphabet[j]
        return alphabet[len(PHONES) + sorted(VOWELS).index(j) + len(VOWELS) * (s - 1)]

    seq = []
    for name in sorted(lookup):
        if name in lex:
            ids, stress = lex[name]
            seq.append(name + " " + "".join(phone(j, k) for j, k in zip(ids, stress)))
    print("dictionary", len(seq), "entries", sum(len(row) + 1 for row in seq), "bytes", flush=True)
    return " ".join(seq)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--alignments", type=Path, required=True)
    p.add_argument("--dictionary", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--words", type=int, default=12000)
    args = p.parse_args()
    phones_file = Path(__file__).resolve().parents[2] / "vendor/face/phones.mjs"
    phones = json.loads(phones_file.read_text().split("export const PHONES = ")[1].strip().removesuffix(";"))
    freq = counts(args.alignments)
    args.out.mkdir(exist_ok=True, parents=True)
    words = encode(freq, args.dictionary, phones, args.words)
    (args.out / f"words-{args.words}.txt").write_text(words)
