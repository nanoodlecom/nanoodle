"""Compare three annotated landmarks on the public prints. Use Pillow, NumPy and SciPy."""
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from scipy.signal import fftconvolve

# These rectangles are in the first (cut-paper) panel only. Search the
# whole destination panel for the edges of each patch, without color.
anchors = {
    "shore": {
        "Moon": (35, 26, 285, 272),
        "Tower": (327, 147, 414, 412),
        "Boat": (435, 492, 547, 640),
    },
    "mountain": {
        "Sun": (32, 52, 213, 231),
        "Cable car": (191, 178, 456, 424),
        "Chalet": (445, 527, 553, 610),
    },
}
def edge(image):
    a = np.array(image.convert("L"), dtype=float) / 255
    dy, dx = np.gradient(gaussian_filter(a, 2.2))
    return np.hypot(dy, dx)

def locate(template, target):
    # Normalized cross-correlation at every location that fits this patch.
    t = template - template.mean()
    kernel = np.ones_like(template) / template.size
    def slide(kind, x=target):
        return fftconvolve(x, kind[::-1, ::-1], mode='valid')
    var = np.maximum(slide(kernel, target ** 2) - slide(kernel) ** 2, 0)
    denominator = np.sqrt(np.sum(t ** 2) * var * template.size)
    corr = slide(t) / np.maximum(1e-12, denominator)
    y, x = np.unravel_index(np.argmax(corr), corr.shape)
    return x, y, corr[y, x]

def inspect(scene, path):
    with Image.open(path) as image:
        assert image.size == (1778, 784), 'Use a 1778 by 784 sample print'
        faces = [edge(image.crop((x, 0, x+588, 784))) for x in (0, 595, 1190)]
        shades = [np.array(image.crop((x, 0, x+588, 784)).convert("L"), dtype=float)
                  for x in (0, 595, 1190)]
    differences = [np.abs(shades[i] - shades[j]).mean() for i, j in ((0,1), (0,2), (1,2))]
    print(f'Closest pair differs by {min(differences):.1f}/255 in grayscale')
    good = total = 0
    for name, (x,y,right,bottom) in anchors[scene].items():
        crop = faces[0][y:bottom, x:right]
        for target, style in zip(faces[1:], ['watercolor','woodcut']):
            xx, yy, corr = locate(crop, target)
            dx, dy = (xx - x) / 588, (yy - y) / 784
            ok = corr >= .35 and max(abs(dx), abs(dy)) <= .05
            print(f'{name:10s} {style:11s} edge match {corr:.2f}, offset ({xx-x:+4d},{yy-y:+4d}) px, '
                  f'{"kept" if ok else "check visually"}')
            good += int(ok)
            total += 1
    print(f'{scene} {good}/{total} edge matches within 5% on each axis')
    return good
if __name__ == "__main__":
    here = Path(__file__).resolve().parent
    for scene in anchors:
        source = here / (scene + '.webp')
        if scene == 'shore':
            source = here.parents[3] / 'examples/gallery/same-shot-three-looks/2026-12-26/shore.webp'
        inspect(scene, source)
    if (here / 'direct.webp').exists():
        print('Comparison using the paper scene for both edits')
        inspect('shore', here / 'direct.webp')
