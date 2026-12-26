"""Inspect a bright red subject against cool scenery. Run python crossings.py clip.mp4 ... (OpenCV, NumPy, ffprobe)."""
import json, subprocess, sys
from pathlib import Path
import cv2 as cv
import numpy as np

cv.setNumThreads(1)
def centroid(frame):
    hue, sat, val = cv.split(cv.cvtColor(frame, cv.COLOR_BGR2HSV))
    mask = (((hue < 12) | (hue > 171)) & (sat >= 120) & (val >= 75))
    ys, xs = np.where(mask)
    if xs.size < mask.size * 0.001:
        return (np.nan, np.nan, xs.size)
    return (np.median(xs), np.median(ys), xs.size)

def view(path):
    vid = cv.VideoCapture(str(path))
    width = int(vid.get(cv.CAP_PROP_FRAME_WIDTH))
    height = int(vid.get(cv.CAP_PROP_FRAME_HEIGHT))
    count = 0
    centers, dx, dy, moved, changes, support = [], [], [], [], [], []
    while True:
        ok, frame = vid.read()
        if not ok:
            break
        centers.append(centroid(frame))
        gray = cv.cvtColor(frame, cv.COLOR_BGR2GRAY)
        if count == 0:
            first = gray
            region = np.full_like(first, 255, np.uint8)
            # Mask the strip containing the path, with a fifth of the frame above and below it.
            mid = int(centers[0][1] if np.isfinite(centers[0][1]) else height / 2)
            region[max(0, mid - height//5):mid + height//5] = 0
            features = cv.goodFeaturesToTrack(first, maxCorners=240, qualityLevel=0.01, minDistance=10, mask=region)
            if features is None:
                raise ValueError('No fixed scenery features')
        pts, tracked, err = cv.calcOpticalFlowPyrLK(first, gray, features, None)
        valid = (tracked.ravel() == 1) & (err.ravel() < 24)
        support.append(np.sum(valid) / len(features))
        if np.any(valid):
            x, y = np.median((pts - features)[valid, 0, :], axis=0)
            dx.append(x / width)
            dy.append(y / height)
        diff = cv.absdiff(first, gray)
        changes.append(np.mean(diff > 20))
        moved.append(np.mean(diff[region!=0] > 20))
        count += 1
    vid.release()
    if count < 2:
        raise ValueError('Could not decode clip')
    info = json.loads(subprocess.check_output(['ffprobe', '-v','error','-show_entries','format=duration:stream=codec_type','-of','json',str(path)]))
    x,y,n = np.array(centers).T
    valid = np.isfinite(x) & (n >= n[0] / 4)
    start,end = int(np.argmax(valid)), int(count - 1 - np.argmax(valid[::-1]))
    travel = (x[end] - x[start]) / width
    drift = np.ptp(y[valid]) / height if valid.any() else float('nan')
    bg = float(np.max(np.hypot(dx, dy))) if dx else float('nan')
    audio = any(s['codec_type']=='audio' for s in info['streams'])
    pct = lambda v: round(float(v * 100), 2)
    passes = {
        'seen': valid.mean() >= 0.90,
        'moves_right': travel >= 0.25,
        'level': drift <= 0.1,
        'camera': bg <= 0.025 and min(support) >= 0.5,
        'silent': not audio,
    }
    return dict(file=Path(path).name, frames=count, size=[width,height], seconds=round(float(info['format']['duration']),3),
                visible_frames=int(np.sum(valid)), visible_pct=pct(valid.mean()), first_last=[start,end],
                right_pct=pct(travel), vertical_range_pct=pct(drift), max_camera_shift_pct=pct(bg),
                min_background_tracks_pct=pct(min(support)), changed_pixels_pct=pct(np.mean(changes)), background_change_pct=pct(np.mean(moved)),
                red_area_pct=[pct(n[i] / (width*height)) for i in [0,count//2,count-1]],
                subject_x_pct=[pct(x[i] / width) if valid[i] else None for i in np.linspace(0,count-1,7,dtype=int)],
                audio=audio, passed=int(sum(passes.values())), missed=[k for k,v in passes.items() if not v])

if __name__ == '__main__':
    for name in sys.argv[1:]:
        print(json.dumps(view(name)))
