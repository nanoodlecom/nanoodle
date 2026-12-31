"""Stress the editor with commands written separately from samples.py."""

import json
import sys
from pathlib import Path

flip = lambda v: ("-" if v[0] == "+" else "+") + v[1]
# Each profile differs from the measured examples in the Studio.
cases = [
    ("Boy", 38, 65, 72, 36, 24.51, "-X"),
    ("Heavy", 41, 60, 67, 31, 27.11, "+X"),
    ("Doll", 30, 54, 61, 26, 22.3, "-Z"),
    ("Tall", 55, 79, 85, 56, 14.13, "+Z"),
    ("Arms", 45, 68, 76, 31, 19.74, "-X"),
    ("Boots", 48, 75, 83, 53, 16.19, "-Z"),
    ("Tunice", 39, 74, 82, 46, 17.5, "+X"),
    ("Scout", 47, 77, 82, 48, 13.75, "+Z"),
    ("Vests", 49, 71, 77, 54, 25.6, "-X"),
    ("Guard", 35, 62, 72, 37, 26, "-Z"),
]


def main(out):
    views = []
    for name, hips, shoulders, neck, wrists, reach, facing in cases:
        plan = {
            "facing": facing,
            "hips": hips,
            "shoulders": shoulders,
            "neck": neck,
            "wrists": wrists,
            "reach": reach,
        }

        def add(task, notes, *, name=name, plan=plan, **overrides):
            views.append(
                {"name": task + "-" + name, "plan": plan, "notes": notes, "expected": dict(plan, **overrides)}
            )

        add("Leave", "Relaxed, standing, average-sized. Check the fit.")
        add("Lower", "Slide the wrists down a bit, please.", wrists=wrists - 2)
        add("Lift", "Can we get slightly higher shoulders?", shoulders=shoulders + 2)
        add("Forward", "It's looking the wrong way. Flip the facing.", facing=flip(facing))
        add("Turn", f"He is looking along {flip(facing)} today.", facing=flip(facing))
        add("Narrow", "A bit less reach and lift the hips.", reach=round(reach - 2, 2), hips=hips + 2)
        add("Short", "Down a little at the neck.", neck=neck - 2)
        add(
            "Count",
            f"Set the base of the neck at {neck + 1} percent, don't touch anything else.",
            neck=neck + 1,
        )
        add(
            "Decimal",
            f"A reach of {round(reach + 0.2, 2)} is right for this one.",
            reach=round(reach + 0.2, 2),
        )
        add(
            "Both",
            f"I'd like {hips - 0.25} for hip height alongside wrists of {wrists + 3}.",
            hips=hips - 0.25,
            wrists=wrists + 3,
        )
        add("Relative", "Take one point off the hip height.", hips=hips - 1)
        add("Computed", "Move the wrists up by 3%.", wrists=wrists + 3)
        add("Work", "Standing fighter with his sword sheathed. Keep today's measurements.")
        add(
            "Edit",
            f"hips {hips - 1}, reach {reach}, shoulders {shoulders + 1}, wrists {wrists - 3}, neck {neck + 0.5}",
            hips=hips - 1,
            reach=reach,
            shoulders=shoulders + 1,
            wrists=wrists - 3,
            neck=neck + 0.5,
        )
        add("Extra", "This is model number 2, a goblin with two swords.")
    out.write_text(json.dumps(views, indent=2) + "\n")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
