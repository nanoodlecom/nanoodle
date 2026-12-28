"""Measurements for the balloon, peekaboo and snowfall comparisons.

Run on a downloaded file, for example
  python motion.py balloons red clip.mp4
  python motion.py peekaboo loop.gif
  python motion.py flakes street.mp4
Requires opencv-python-headless, numpy and Pillow. No model calls.
"""
from argparse import ArgumentParser
import json
import cv2
import numpy as np
from PIL import Image, ImageSequence

cv2.setNumThreads(1)


def frames(path):
    cap = cv2.VideoCapture(path)
    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            yield frame
    finally:
        cap.release()


def objects(mask, min_area=0, max_area=np.inf):
    _, _, boxes, centers = cv2.connectedComponentsWithStats(mask.astype('uint8'))
    for box, center in zip(boxes[1:], centers[1:]):
        if min_area <= box[4] <= max_area:
            yield box, center


def balloons(path, release):
    tracks = {'red': [], 'blue': []}
    count = {color: [] for color in tracks}
    for frame in frames(path):
        height, width = frame.shape[:2]
        h, s, v = cv2.split(cv2.cvtColor(frame, cv2.COLOR_BGR2HSV))
        masks = {'red': (h < 12) | (h > 169), 'blue': (h >= 95) & (h <= 136)}
        for color, mask in masks.items():
            candidates = list(objects(mask & (s > 118) & (v > 70), height * width * 0.001))
            count[color].append(len(candidates))
            tracks[color].append(max(candidates, key=lambda row: row[0][4])[1] if candidates else None)

    held = 'blue' if release == 'red' else 'red'
    tied, free = tracks[held], tracks[release]
    present = [pt for pt in free if pt is not None]
    start = all(row[0] == 1 for row in count.values())
    correct = start and tracks['red'][0][0] < tracks['blue'][0][0]
    rise = (free[0][1] - min(pt[1] for pt in present)) / height if free[0] is not None else 0
    drift = (max(np.linalg.norm(pt - tied[0]) for pt in tied) / height
             if all(pt is not None for pt in tied) else None)
    end = count[release][-1] == 0 and count[held][-1] == 1
    return dict(frames=len(tied), startingPair=bool(correct), risePct=round(100 * float(rise), 2),
                roseAtLeastQuarter=bool(rise >= .25), correctEnd=end,
                tetherDriftPct=None if drift is None else round(100 * float(drift), 2),
                stayedWithinEight=bool(drift is not None and drift <= .08),
                heldFrames=sum(n > 0 for n in count[held]), releasedFrames=len(present),
                extraColorRegions=sum(max(a, b) > 1 for a, b in zip(*count.values())))


def peekaboo(path):
    pictures, delays, animal, centers = [], [], [], []
    with Image.open(path) as f:
        loop = f.info.get('loop')
        for frame in ImageSequence.Iterator(f):
            pic = np.array(frame.convert('RGB'))
            pictures.append(pic)
            delays.append(frame.info.get('duration'))
            height, width = pic.shape[:2]
            h, s, v = cv2.split(cv2.cvtColor(pic, cv2.COLOR_RGB2HSV))
            # Orange fur in the upper 60%, saturated turquoise body in the lower 45%.
            edge = round(.6 * height)
            animal.append(int(((h[:edge] < 27) & (s[:edge] > 115) & (v[:edge] > 140)).sum()))
            y, x = np.where((h >= 76) & (h <= 103) & (s > 80) & (v > 55) &
                            (np.arange(height)[:, None] > .55 * height))
            if not len(x):
                raise ValueError('No matching container')
            centers.append(np.array([x.mean(), y.mean()]))
    motion = max(np.linalg.norm(c - centers[0]) for c in centers) / width
    delta = [float(cv2.absdiff(a, b).mean()) for a, b in zip(pictures, pictures[1:] + pictures[:1])]
    step = float(np.median(delta[:-1]))
    return dict(frames=len(delays), loop=loop, delayMs=delays, animalPixels=animal,
                doubled=max(animal) > 0 and max(animal) >= 2 * min(animal),
                bodyDriftPct=round(100 * float(motion), 2), stationary=bool(motion <= .05),
                medianStep=round(step, 3), boundary=round(delta[-1], 3),
                seamRatio=round(delta[-1] / step, 3) if step else None,
                gentleJoin=step > 0 and delta[-1] <= 1.5 * step)


def flakes(path):
    # Luminance alone also picks up glowing windows and shimmering cobblestones.
    images, neutrals = [], []
    for frame in frames(path):
        b, g, r = cv2.split(frame)
        images.append(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY))
        neutrals.append(np.maximum(np.maximum(b, g), r) - np.minimum(np.minimum(b, g), r) <= 46)
    background = np.median(images[::4], axis=0).astype('uint8')
    tracks, counts = [], []
    # A bright transient spot can be a glint or a codec artifact. Use the dry clip as a control.
    for img, neutral in zip(images, neutrals):
        contrast = cv2.subtract(img, background)
        mask = (contrast >= 60) & (img >= 128) & neutral & (background < 95)
        points = [point for (x, y, w, h, a), point in objects(mask, 3, 200)
                  if max(w, h) <= 22]
        tracks.append(np.asarray(points).reshape(-1, 2))
        counts.append(len(points))
    down = up = 0
    for a, b in zip(tracks, tracks[1:]):
        if not len(a) or not len(b):
            continue
        # Mutual nearest points, moving by at least one pixel vertically.
        sq = ((a[:, None] - b[None, :]) ** 2).sum(axis=2)
        dest = sq.argmin(axis=1)
        start = sq.argmin(axis=0)
        i = np.arange(len(a))
        keep = (start[dest] == i) & (sq[i, dest] < 25**2)
        dy = (b[dest, 1] - a[:, 1])[keep]
        down += int((dy >= 1).sum())
        up += int((dy <= -1).sum())
    return dict(frames=len(counts), medianSpotsByThird=[float(np.median(part)) for part in np.array_split(counts, 3)],
                peakSpots=max(counts), downward=down, upward=up,
                downPct=round(100 * down / (down + up), 1) if down + up else None)


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('test', choices=['balloons', 'peekaboo', 'flakes'])
    parser.add_argument('files', nargs='+')
    args = parser.parse_args()
    if args.test == 'balloons':
        if len(args.files) < 2 or args.files[0] not in ('red', 'blue'):
            parser.error('balloons expects red or blue followed by filenames')
        target = args.files.pop(0)
    for filename in args.files:
        data = (balloons(filename, target) if args.test == 'balloons' else
                peekaboo(filename) if args.test == 'peekaboo' else flakes(filename))
        print(json.dumps({'file': filename, **data}))
