"""Export the painted avatar parts as game-ready layers for the in-game builder.

Reads art-source (heads, outfits, hair, hats, tails, accessories), cuts and places every part exactly as
compose_avatar.py does, and writes half-size transparent .webp layers plus manifest.json to client/public/art/parts.
All manifest coordinates are on the full avatar canvas (832 x 1448: the 832x1248 outfit canvas plus 200 headroom).

Run:  python export_parts.py [art-source folder] [output folder]
"""
import sys, os, json, glob
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
HERE = os.path.dirname(os.path.abspath(__file__))
ART = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(HERE)
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(ART), "client", "public", "art", "parts")
os.environ["ART"] = ART
sys.path.insert(0, HERE)
import compose_avatar as C
C.ART = ART
os.makedirs(OUT, exist_ok=True)
PAD, W, H = 200, 832, 1248
SW = 2 * C.BALL_R * 0.95          # skull width of every head on the canvas
CHIN_Y = C.BALL_BOTTOM + 10 + PAD
HALF = 0.5

def save(img, name, box=None):
    """crop to the opaque box, halve, save as webp; returns [x, y, w, h] of the crop on its own canvas"""
    a = np.asarray(img)[:, :, 3]
    ys, xs = np.where(a > 8)
    if box is None:
        box = (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)
    cr = img.crop(box)
    cr = cr.resize((max(1, round(cr.width * HALF)), max(1, round(cr.height * HALF))), Image.LANCZOS)
    cr.save(os.path.join(OUT, name + ".webp"), quality=86, method=5)
    return [box[0], box[1], box[2] - box[0], box[3] - box[1]]

def hexc(c):
    return "#%02x%02x%02x" % tuple(int(round(min(max(v, 0), 255))) for v in c)

def label(n):
    return n.replace("_", " ")

man = {"canvas": [W, H + PAD], "sw": SW, "ccx": C.BALL_CX, "chinY": CHIN_Y, "heads": {}, "outfits": {}, "hair": {},
       "hats": {}, "face": {}, "collars": {}, "tails": {}}

# ---- heads -------------------------------------------------------------------------------------------------------
for name in C.CHIN:
    p = f"{ART}/head_{name}.png"
    if not os.path.exists(p):
        continue
    hd = C.keyed(p)
    am = np.asarray(hd)[:, :, 3] > 0
    lab, n = ndi.label(am)
    if n > 1:
        am = lab == 1 + int(np.argmax(ndi.sum(am, lab, range(1, n + 1))))
    ys, xs = np.where(am)
    hy0, hy1 = ys.min(), ys.max()
    skw = max(am[y].sum() for y in range(hy0, hy0 + int((hy1 - hy0) * 0.6)))
    sl, _, sr = C.skull(hd)
    hcx = (sl + sr) / 2
    chin = min(C.CHIN[name] * hd.height, hy1)
    hp = np.asarray(hd).astype(float)
    ey = int(C.EYE.get(name, 0.5) * hd.height)
    band = am.copy(); band[:ey + int(0.08 * skw)] = False; band[int(chin - 0.05 * skw):] = False
    target = np.median(hp[band][:, :3], 0)
    yj = int(chin - 0.20 * skw)
    rj = np.where(am[yj])[0]
    jcx, jhw = (rj.min() + rj.max()) / 2, (rj.max() - rj.min()) / 2 + 2
    hyy, hxx = np.mgrid[0:hd.height, 0:hd.width]
    cut = chin + 0.03 * skw
    t = np.clip((hyy - yj) / max(cut - yj, 1), 0, 1)
    keep = (hyy <= yj) | ((hyy <= cut) & (np.abs(hxx - jcx) <= jhw * (1 - t ** 2) ** 0.8))
    soft = ndi.gaussian_filter((am & keep).astype(float), 1.2)
    hda = np.asarray(hd).copy()
    hda[:, :, 3] = np.clip(soft * 2 - 0.5, 0, 1) * 255 * am
    hd = Image.fromarray(hda, "RGBA")
    s = SW / skw
    hdr = hd.resize((int(hd.width * s), int(hd.height * s)), Image.LANCZOS)
    ox = int(round(C.BALL_CX - hcx * s))
    oy = int(round(CHIN_Y - PAD - chin * s)) + PAD
    b = save(hdr, "head_" + name)
    man["heads"][name] = {"label": label(name.replace("human_", "")), "box": [ox + b[0], oy + b[1], b[2], b[3]],
                          "skin": hexc(target), "cr": oy + C.CROWN.get(name, .12) * hdr.height,
                          "eye": oy + C.EYE.get(name, .5) * hdr.height, "hh": hdr.height, "human": name.startswith("human")}
    print("head", name)

# ---- outfits -----------------------------------------------------------------------------------------------------
GLAM = {"bodycon", "corset_leather", "latex_dress", "mesh_club", "sequin_mini", "showgirl", "silk_shirt", "slit_gown",
        "harness_leather", "leather_vest", "latex_catsuit", "corset_boots", "bunny_suit", "lace_set", "fishnet_club",
        "pimp_suit"}
def build_of(n):
    for suf, b in (("_heavyf", "heavy"), ("_heavym", "heavy"), ("_heavy", "heavy"), ("_big", "big"), ("_bear", "big")):
        if n.endswith(suf):
            return b
    return "glam" if n in GLAM else "classic"

yy, xx = np.mgrid[0:H, 0:W]
d2 = (xx - C.BALL_CX) ** 2 + (yy - C.BALL_CY) ** 2
for p in sorted(glob.glob(f"{ART}/outfit_*.png")):
    name = os.path.basename(p)[7:-4]
    if name.endswith("_skin"):
        continue
    ba = np.asarray(C.keyed(p).resize((W, H), Image.LANCZOS)).copy()
    ball = d2 <= (C.BALL_R + 8) ** 2
    ba[ball, 3] = 0
    ba[:C.BALL_CY, :, 3] = 0
    ring = (d2 <= (C.BALL_R + 13) ** 2) & ~ball & (yy > C.BALL_CY)
    rr = ba[:, :, :3].astype(int)
    ba[ring & ((rr.max(2) - rr.min(2)) < 22) & (rr.max(2) > 120), 3] = 0
    bo = ba.astype(float)
    skin = C.bare_skin(bo, bo[:, :, 3], "outfit_" + name)
    has_skin = bool(skin.sum() > 300)
    body = Image.fromarray(ba, "RGBA")
    box = save(body, "outfit_" + name)
    crop = (box[0], box[1], box[0] + box[2], box[1] + box[3])
    k = None
    if has_skin:
        lum = bo[:, :, :3].mean(2)
        k = np.clip(lum / max(np.percentile(lum[skin], 75), 1), 0.45, 1.2)
        g = (k / 1.2 * 255).astype(np.uint8)
        sl_ = np.dstack([g, g, g, (skin * ba[:, :, 3]).astype(np.uint8)])
        save(Image.fromarray(sl_, "RGBA"), "outfit_" + name + "_skin", crop)
    # neck plug behind the outfit (see compose_avatar.py)
    yq = C.BALL_BOTTOM + 12
    nw = int(0.10 * SW)
    x0, x1, shade = C.BALL_CX - nw, C.BALL_CX + nw, 0.72
    if ba[yq, C.BALL_CX, 3] > 0:
        l = C.BALL_CX
        while l > 0 and ba[yq, l - 1, 3] > 0: l -= 1
        r = C.BALL_CX
        while r < W - 1 and ba[yq, r + 1, 3] > 0: r += 1
        x0, x1 = max(x0, l + 1), min(x1, r)
        if has_skin and skin[yq, C.BALL_CX]:
            shade = float(np.median(k[yq:yq + 3, x0:x1]))
    man["outfits"][name] = {"label": label(name), "box": [box[0], box[1] + PAD, box[2], box[3]], "skin": has_skin,
                            "neck": [x0, x1, round(shade, 3)], "build": build_of(name)}
    print("outfit", name, has_skin)
man["neckY"] = [CHIN_Y - int(0.16 * SW), C.BALL_BOTTOM + 12 + 1 + PAD]

# ---- hair (painted around a reference head; stored as brightness so any colour can be applied) -------------------
for p in sorted(glob.glob(f"{ART}/hair_*.json")):
    name = os.path.basename(p)[5:-5]
    meta = json.load(open(p))
    hr = Image.open(p[:-5] + ".png").convert("RGBA")
    a = np.asarray(hr).astype(float)
    lum = a[:, :, :3].mean(2)
    med = np.median(lum[a[:, :, 3] > 128])
    g = np.clip(lum / med / 2, 0, 1) * 255
    hr = Image.fromarray(np.dstack([g, g, g, a[:, :, 3]]).astype(np.uint8), "RGBA")
    k = SW / meta["sw"]
    hr = hr.resize((int(hr.width * k), int(hr.height * k)), Image.LANCZOS)
    b = save(hr, "hair_" + name)
    man["hair"][name] = {"label": label(name), "x": C.BALL_CX - meta["ccx"] * k + b[0], "dy": -meta["cr"] * k + b[1],
                         "w": b[2], "h": b[3]}
    print("hair", name)

# ---- hats, face accessories, collars -----------------------------------------------------------------------------
for p in sorted(glob.glob(f"{ART}/hat_*.png") + glob.glob(f"{ART}/acc_*.png")):
    full = os.path.basename(p)[:-4]
    name = full[4:]
    jp = p[:-4] + ".json"
    if os.path.exists(jp):
        meta = json.load(open(jp))
        ly = C.keyed(p)
        if meta.get("anchor") == "body":
            b = save(ly, full)
            man["collars"][name] = {"label": label(name.replace("collar_", "")), "box": [b[0], b[1] + PAD, b[2], b[3]]}
        else:
            b = save(ly, full)
            slot = "hats" if full.startswith("hat_") else "face"
            man[slot][name] = {"label": label(name), "kind": "fit", "crop": b, "sw": meta["sw"], "ccx": meta["ccx"],
                               "cr": meta["cr"], "eye": meta["eye"], "crown": meta.get("fit") == "crown",
                               "drop": meta.get("drop", 0)}
        print("layer", full)
        continue
    ht = C.prep_face(full, C.prep_hat(full, C.keyed(p, loose=True)))
    if full == "hat_headphones":
        q = np.asarray(ht).copy(); q[int(0.835 * ht.height):, :, 3] = 0; ht = Image.fromarray(q, "RGBA")
    tx0, ty0, tx1, ty1 = [int(v) for v in C.bbox(ht)]
    save(ht, full, (tx0, ty0, tx1 + 1, ty1 + 1))
    e = {"label": label(name), "W": ht.width, "H": ht.height, "bbox": [tx0, ty0, tx1, ty1]}
    if full.startswith("acc_"):
        e["kind"] = "eyes"; man["face"][name] = e
    elif full == "hat_headphones":
        e["kind"] = "phones"; e["spread"] = list(C.PHONES); man["hats"][name] = e
    else:
        e["kind"] = "hat"; e["p"] = list(C.HATS.get(name, (.8, .5, 1.0, .2)))
        if e["p"][0] is None:
            e["p"][0] = ty1 / ht.height
        if name in C.HAT_CX:
            e["cx"] = C.HAT_CX[name] * ht.width
        man["hats"][name] = e
    print("hat", full)

# ---- tails -------------------------------------------------------------------------------------------------------
for p in sorted(glob.glob(f"{ART}/tail_*.png")):
    name = os.path.basename(p)[5:-4]
    if name.endswith("_v1"):
        continue
    tl = C.keyed(p, loose=True)
    if tl.size != (W, H):
        continue
    b = save(tl, "tail_" + name)
    man["tails"][name] = {"label": label(name), "box": [b[0], b[1] + PAD, b[2], b[3]]}
    print("tail", name)

json.dump(man, open(os.path.join(OUT, "manifest.json"), "w"), separators=(",", ":"))
print("done:", {k: len(v) for k, v in man.items() if isinstance(v, dict)})
