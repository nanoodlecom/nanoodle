"""Measure the red robot's trajectory on a blue set. Run with one or more MP4 paths.

Use Python 3, NumPy and OpenCV. No generator, account or network is needed.
These measurements quantify motion. Check pose, contact, count and framing by eye.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path

import cv2 as cv
import numpy as np


cv.setNumThreads(1)


def red_center(frame):
    """Median over red pixels. Use colors around the red hue boundary."""
    hsv = cv.cvtColor(frame, cv.COLOR_BGR2HSV)
    hue, sat, val = cv.split(hsv)
    mask = ((hue <= 10) | (hue >= 169)) & (sat >= 110) & (val >= 95)
    ys, xs = np.nonzero(mask)
    h, w = mask.shape
    if len(xs) < h * w / 1000:
        return math.nan, math.nan, len(xs), -1, -1
    return np.median(xs), np.median(ys), len(xs), int(ys.min()), int(ys.max())


def edge_shift(ref, target, point):
    """Track a small patch on an inner wall edge away from both feet."""
    x, y = point
    r = 24
    h, w = ref.shape
    x0, y0 = max(0, x-w//6), max(0, y-h//6)
    box = target[y0:y+h//6, x0:x+w//6]
    template = ref[y-r:y+r, x-r:x+r]
    if template.shape != (2*r, 2*r):
        raise ValueError("Pick an edge at least 24 pixels inside the frame")
    response = cv.matchTemplate(box, template, cv.TM_CCOEFF_NORMED)
    _, corr, _, (tx, ty) = cv.minMaxLoc(response)
    return [x0+tx+r, round(corr, 3)]


def track(path, trace=False, edges=()):
    cap = cv.VideoCapture(str(path))
    fps = cap.get(cv.CAP_PROP_FPS)
    rows = []
    walls = []
    while True:
        ok, image = cap.read()
        if not ok:
            break
        h, w, _ = image.shape
        if edges:
            gray = cv.cvtColor(image, cv.COLOR_BGR2GRAY)
            if not rows:
                ref = gray
            walls.append([edge_shift(ref, gray, p) for p in edges])
        rows.append(red_center(image))
    cap.release()
    if len(rows) < 2 or fps <= 0:
        raise ValueError(f'Cannot read {path}')
    x, y, _, top, bottom = np.array(rows).T
    found = np.isfinite(x)
    end_window = math.ceil(.4 * fps)
    info = dict(frames=len(rows), fps=fps, size=[w,h], tracked=int(found.sum()),
                sha256=hashlib.sha256(path.read_bytes()).hexdigest())
    if found.all():
        peak = int(y.argmin())
        info.update(
            first_xy_px=[float(x[0]), float(y[0])],
            peak_xy_px=[float(x[peak]), float(y[peak])],
            last_xy_px=[float(x[-1]), float(y[-1])],
            peak_frame=peak, peak_s=round(peak / fps, 3),
            min_red_y_px=int(top.min()),
            bottom_lift_px=int(bottom[0]-bottom.min()),
            bottom_peak_frame=int(bottom.argmin()),
            rise_pct=round(float(100*(y[0]-y[peak])/h),2),
            right_pct=round(float(100*(x[-1]-x[0])/w),2),
            last_frames=end_window,
            final_x_range_pct=round(float(100*np.ptp(x[-end_window:])/w),2),
            final_y_range_pct=round(float(100*np.ptp(y[-end_window:])/h),2))
    if edges and found.all():
        points = np.array(walls)
        info.update(
            wall_points=edges,
            wall_x_first_peak_last=points[[0,peak,-1],:,0].astype(int).tolist(),
            wall_min_correlation=float(points[:,:,1].min()),
            wall_max_span_pct=round(float(np.ptp(points[:,:,0],axis=0).max()*100/w),2))
    if trace:
        info['trace']=[[i,round(i/fps,3),float(a) if ok else None,float(b) if ok else None,int(c),t,u]
                       for i,((a,b,c,t,u),ok) in enumerate(zip(rows,found))]
    return info


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('clips', type=Path, nargs='+')
    parser.add_argument('--edges', nargs=4, type=int, metavar=('X1','Y1','X2','Y2'),
                        help='First frame inner wall points in pixels for template tracking')
    parser.add_argument('--trace', action='store_true', help='Include each frame, second, x, y and red pixel count, first and last red rows')
    args = parser.parse_args()
    for clip in args.clips:
        print(json.dumps(dict(file=clip.name, **track(clip,args.trace,() if args.edges is None else (args.edges[:2],args.edges[2:]))),ensure_ascii=False))
