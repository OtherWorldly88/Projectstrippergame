"""Fill the bald crown gap inside each hair asset so no scalp shows through."""
import sys, glob, os
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as ndi
ART = "D:/ProjectStripperGame/art-source"
SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "hair_orig")
os.makedirs(SRC, exist_ok=True)

head = Image.open(f"{ART}/head_human_light_female.png").convert("RGB")
ha = np.asarray(head).astype(int)
hmask = ~((ha[:, :, 1] > 140) & (ha[:, :, 1] > ha[:, :, 0] + 50) & (ha[:, :, 1] > ha[:, :, 2] + 50))
hm = Image.fromarray((hmask * 255).astype(np.uint8)).resize((634, 634), Image.NEAREST)
skull = np.zeros((1024, 1024), bool)
skull[90:90 + 634, 195:195 + 634] = np.asarray(hm) > 0
CROWN = int(sys.argv[1]) if len(sys.argv) > 1 else 300   # canvas y above which the scalp must be covered

for p in sorted(glob.glob(f"{ART}/hair_*.png")):
    keep = os.path.join(SRC, os.path.basename(p))
    if not os.path.exists(keep):
        Image.open(p).save(keep)
    a = np.asarray(Image.open(keep).convert("RGB")).astype(int)
    green = (a[:, :, 1] > 140) & (a[:, :, 1] > a[:, :, 0] + 50) & (a[:, :, 1] > a[:, :, 2] + 50)
    hair = ~green
    cap = skull.copy(); cap[CROWN:] = False
    # shrink the cap 3px inside the skull outline so it never pokes out
    cap = ndi.binary_erosion(cap, iterations=3)
    fill = cap & ~hair
    if fill.sum() == 0:
        continue
    col = np.median(a[hair & cap] if (hair & cap).sum() > 200 else a[hair], 0)
    # soft shading: darker towards the sides of the skull
    yy, xx = np.mgrid[0:1024, 0:1024]
    cx = 195 + 317
    shade = 1.0 - 0.25 * np.clip(np.abs(xx - cx) / 300.0, 0, 1)
    out = a.copy()
    fillcol = (col[None, None, :] * shade[..., None])
    out[fill] = fillcol[fill]
    # blend the seam a little
    img = Image.fromarray(out.astype(np.uint8))
    blur = np.asarray(img.filter(ImageFilter.GaussianBlur(2))).astype(int)
    seam = ndi.binary_dilation(fill, iterations=3) & ~ndi.binary_erosion(fill, iterations=3) & ~green | fill
    out[seam] = blur[seam]
    out[green & ~fill] = [0, 255, 0]
    Image.fromarray(out.astype(np.uint8)).save(p)
    print(os.path.basename(p), int(fill.sum()))
