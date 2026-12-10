"""Fatter inits: stretch an existing outfit wider below the neck, add a belly blob. usage: python mkinit.py"""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
ART = "D:/ProjectStripperGame/art-source"
CX = 414
def isgreen(a):
    a = a.astype(int); return (a[..., 1] > 140) & (a[..., 1] > a[..., 0] + 50) & (a[..., 1] > a[..., 2] + 50)
def stretch(src, f, y0=440, ramp=110, belly=None, bcol=None, hips=None):
    a = np.asarray(Image.open(f"{ART}/outfit_{src}.png").convert("RGB")).copy()
    out = a.copy()
    xs = np.arange(832)
    for y in range(y0, 1248):
        k = 1 + (f - 1) * min(1, (y - y0) / ramp)
        sx = CX + (xs - CX) / k
        sx = np.clip(np.round(sx).astype(int), 0, 831)
        out[y] = a[y, sx]
    im = Image.fromarray(out)
    d = ImageDraw.Draw(im)
    for e, c in ((belly, bcol), (hips, bcol)):
        if e: d.ellipse(e, fill=c, outline=(40, 25, 20), width=3)
    return im
jobs = {
  # heavy female: from the black corset dress, wider, bigger belly and hips
  "heavyf": ("corset_set_heavy", 1.28, [250, 600, 578, 930], (30, 28, 32), [215, 760, 613, 960]),
  # heavy male: from the black t-shirt harness look
  "heavym": ("harness_heavy", 1.25, [205, 570, 623, 960], (35, 38, 40), None),
  # bear: from the muscular big build, much wider, a big round gut in skin tone
  "bear": ("harness_big", 1.42, [190, 570, 638, 960], (235, 170, 130), None),
}
for k, (src, f, belly, col, hips) in jobs.items():
    im = stretch(src, f, hips=hips, bcol=col) if hips else stretch(src, f)
    d = ImageDraw.Draw(im)
    if hips: d.ellipse(hips, fill=col)
    d.ellipse(belly, fill=col, outline=(40, 25, 20), width=3)
    im.save(f"init_{k}.png")
s = Image.new("RGB", (277 * 3, 416))
for i, k in enumerate(jobs): s.paste(Image.open(f"init_{k}.png").resize((277, 416)), (277 * i, 0))
s.save("C:/Users/Owner/AppData/Local/Temp/claude/s/702584800672/scratchpad/inits.png")
