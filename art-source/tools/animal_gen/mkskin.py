"""Make <outfit>_skin.png masks by hue for the new outfits, and an overlay sheet to check them by eye.
usage: python mkskin.py <artdir> name[,name...]"""
import sys, os
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
ART = sys.argv[1]
# per outfit: hue range (deg), sat range, min brightness, y range, extra exclusion boxes (x0,y0,x1,y1)
OPT = {
    "default": dict(hue=(2, 42), sat=(0.10, 0.80), mx=70, y=(436, 1248), ex=[]),
    "bunny_suit": dict(y=(436, 800), sat=(0.03, 0.8), core=170),              # the brown tights below are not skin
    "pink_dress_heavy": dict(hue=(8, 42)),         # pink dress
    "green_suit_heavy": dict(sat=(0.10, 0.6)),     # orange waistcoat
    "fur_coat_big": dict(sat=(0.10, 0.6)),
    "pimp_suit": dict(sat=(0.15, 0.7), y=(436, 560), ex=[(0, 0, 350, 1248), (480, 0, 832, 1248)]),
    "harness_big": dict(sat=(0.10, 0.95), mx=60),  # deep orange muscle shading
    "harness_heavy": dict(sat=(0.10, 0.95), mx=60, ex=[(0, 1100, 832, 1248)]),
    "lace_set": dict(sat=(0.10, 0.95), mx=60, y=(436, 870)),
    "corset_boots": dict(sat=(0.10, 0.95), mx=60),
    "fishnet_club": dict(sat=(0.10, 0.95), mx=60),
    "harness_leather": dict(sat=(0.10, 0.95), mx=60),
    "leather_vest": dict(sat=(0.10, 0.95), mx=60, ex=[(322, 690, 512, 1248), (0, 1040, 832, 1248)]),
    "tux_bear": dict(y=(0, 0)),
    "pimp_suit_heavym": dict(y=(0, 0)),
    "chaps_bear": dict(hole=5000, ex=[(0, 860, 832, 1248)]),
    "gown_bear": dict(hole=5000),
    "harness_bear": dict(hole=5000),
    "corset_bear": dict(hole=5000),
    "flannel_bear": dict(y=(436, 600)),
    "sheer_robe_heavyf": dict(hue=(17, 40), white=0.14),
    "sequin_mini_heavyf": dict(hue=(13, 34), white=0.14),
    "silk_shirt_heavym": dict(white=0.14),
    "lace_lingerie_heavyf": dict(y=(436, 890)),
    "bunny_suit_heavyf": dict(y=(436, 840)),
    "vest_jeans_heavym": dict(mx=130, white=0.14, ex=[(0, 790, 832, 1248)]),
    "singlet_heavym": dict(ex=[(0, 1000, 832, 1248)]),
}
for k in ("sequin_mini_heavyf", "latex_dress_heavyf", "lace_lingerie_heavyf", "corset_boots_heavyf", "bunny_suit_heavyf", "sheer_robe_heavyf",
          "slit_gown_heavyf", "harness_heavym", "vest_jeans_heavym", "latex_shorts_heavym", "silk_shirt_heavym", "pimp_suit_heavym",
          "singlet_heavym", "harness_bear", "flannel_bear", "chaps_bear", "gown_bear", "corset_bear"):
    OPT.setdefault(k, {}); OPT[k] = {**dict(hue=(13, 42), sat=(0.10, 0.95), mx=60, white=0.30), **OPT[k]}

def make(name):
    o = dict(OPT["default"]); o.update(OPT.get(name, {}))
    a = np.asarray(Image.open(f"{ART}/outfit_{name}.png").convert("RGB")).astype(float)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx, mn = a.max(2), a.min(2); sat = (mx - mn) / np.maximum(mx, 1)
    hue = np.degrees(np.arctan2(np.sqrt(3) * (g - b), 2 * r - g - b))
    green = (g > 140) & (g > r + 50) & (g > b + 50)
    loose = (hue > o["hue"][0] - 6) & (hue < o["hue"][1] + 6) & (sat > 0.05) & (sat < o["sat"][1]) & (mx > o["mx"]) & ~green
    core = (hue > o["hue"][0]) & (hue < o["hue"][1]) & (sat > o["sat"][0]) & (sat < min(o["sat"][1], 0.75)) & (mx > o.get("core", 150)) & ~green
    core = ndi.binary_opening(core, iterations=2)
    white = (sat < o.get("white", 0.0)) & (mx > 175)   # white gloves / shirts with warm shading
    loose &= ~white; core &= ~white
    m = ndi.binary_propagation(core, mask=loose | core)
    yy, xx = np.mgrid[0:a.shape[0], 0:a.shape[1]]
    m &= (yy >= o["y"][0]) & (yy < o["y"][1])
    m &= (xx - 414) ** 2 + (yy - 263) ** 2 > 187 ** 2
    for x0, y0, x1, y1 in o["ex"]:
        m[y0:y1, x0:x1] = False
    m = ndi.binary_opening(m, iterations=1)
    m = ndi.binary_closing(m, iterations=2) & ~green
    lab, n = ndi.label(m)
    if n:
        sz = ndi.sum(m, lab, range(1, n + 1)); m = np.isin(lab, [i + 1 for i, v in enumerate(sz) if v > 200])
    holes = ndi.binary_fill_holes(m) & ~m; hl, hn = ndi.label(holes)
    if hn:
        hs = ndi.sum(holes, hl, range(1, hn + 1)); m |= np.isin(hl, [i + 1 for i, v in enumerate(hs) if v < o.get("hole", 600)])
    Image.fromarray((m * 255).astype(np.uint8)).save(f"{ART}/outfit_{name}_skin.png")
    ov = a.copy(); ov[m] = 0.35 * ov[m] + 0.65 * np.array([255, 0, 255])
    return Image.fromarray(ov.astype(np.uint8))

if __name__ == "__main__":
    names = sys.argv[2].split(",")
    ims = [make(n) for n in names]
    W, H = 277, 416
    s = Image.new("RGB", (W * len(ims), H))
    for i, im in enumerate(ims): s.paste(im.resize((W, H)), (W * i, 0))
    s.save(os.path.join(os.path.dirname(os.path.abspath(__file__)), "skin_check.png"))
