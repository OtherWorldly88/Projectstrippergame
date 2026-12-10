"""Accessories painted in place on a reference avatar, extracted by difference. usage: python ag.py <name> [n=2] [d=0.85]"""
import sys, os, random, json
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
sys.path.insert(0, "D:/ProjectStripperGame/art-source/tools")
os.environ["BG"] = "00ff00"; os.environ["TOPPAD"] = "400"
import gen
import compose_avatar as ca
from scipy import ndimage as ndi
OUT = os.path.join(HERE, "accs"); os.makedirs(OUT, exist_ok=True)
REFHEAD = os.environ.get("REFHEAD", "head_human_light_female")
PAD = 400

A = {
    "hood_mask": ("head", "a black leather hood mask that tightly covers the whole top of the head and the upper face down to the nose, with two "
                  "almond-shaped eye openings showing the eyes, stitched seams and a silver zip running over the top of the head; the mouth and chin are uncovered"),
    "bunny_ears": ("head", "a black satin headband with two tall upright black bunny ears with pink satin inner ears, worn on top of the head"),
    "collar_leather": ("body", "a plain black leather choker collar with a silver buckle and a small silver O-ring at the front, worn around the neck"),
    "collar_spiked": ("body", "a black leather collar with a row of short silver cone spikes all around it, worn around the neck"),
}

def setup(name):
    kind, desc = A[name]
    full_p = os.path.join(HERE, f"a_full_{name}.png")
    info = ca.compose("outfit_slit_gown", REFHEAD, None, None, dest=full_p)
    full = Image.open(full_p).convert("RGB")
    sw, cr, ccx, eye, chin = info["sw"], info["cr"], info["ccx"], info["eye"], info["chin"]
    y0 = 80 if kind == "head" else 620
    crop = full.crop((0, y0, 832, y0 + 1024))
    Y = lambda v: v - y0
    m = Image.new("L", crop.size, 0); dm = ImageDraw.Draw(m)
    sd = Image.new("L", crop.size, 0); ds = ImageDraw.Draw(sd)
    col = (25, 22, 25)
    if name == "hood_mask":
        dm.ellipse([ccx - 0.62 * sw, Y(cr - 0.12 * sw), ccx + 0.62 * sw, Y(eye + 0.42 * sw)], fill=255)
        ds.ellipse([ccx - 0.53 * sw, Y(cr - 0.03 * sw), ccx + 0.53 * sw, Y(eye + 0.30 * sw)], fill=255)
        ds.rectangle([0, Y(eye + 0.22 * sw), 832, 2000], fill=0)
        for s in (-1, 1):   # eye openings
            ds.ellipse([ccx + s * 0.20 * sw - 0.13 * sw, Y(eye - 0.08 * sw), ccx + s * 0.20 * sw + 0.13 * sw, Y(eye + 0.08 * sw)], fill=0)
    elif name == "bunny_ears":
        dm.rectangle([ccx - 0.55 * sw, Y(cr - 0.95 * sw), ccx + 0.55 * sw, Y(cr + 0.22 * sw)], fill=255)
        ds.ellipse([ccx - 0.50 * sw, Y(cr - 0.02 * sw), ccx + 0.50 * sw, Y(cr + 0.16 * sw)], fill=255)
        ds.ellipse([ccx - 0.48 * sw, Y(cr + 0.04 * sw), ccx + 0.48 * sw, Y(cr + 0.30 * sw)], fill=0)
        for s in (-1, 1):
            x = ccx + s * 0.20 * sw
            ds.ellipse([x - 0.11 * sw, Y(cr - 0.85 * sw), x + 0.11 * sw, Y(cr + 0.08 * sw)], fill=255)
    else:
        nb = 452 + PAD  # chin line on the canvas; the visible neck runs about 20px below it
        dm.rectangle([ccx - 0.30 * sw, Y(nb - 30), ccx + 0.30 * sw, Y(nb + 40)], fill=255)
        ds.rectangle([ccx - 0.20 * sw, Y(nb - 6), ccx + 0.20 * sw, Y(nb + 20)], fill=255)
    sd = sd.filter(ImageFilter.GaussianBlur(2))
    init = Image.composite(Image.new("RGB", crop.size, col), crop, sd)
    m = m.filter(ImageFilter.GaussianBlur(4))
    ip, mp = os.path.join(HERE, f"a_init_{name}.png"), os.path.join(HERE, f"a_mask_{name}.png")
    init.save(ip); m.save(mp)
    return kind, desc, crop, init, np.asarray(m) > 100, y0, info

def run(name, n=2, d=0.85, extra=""):
    kind, desc, crop, init, mask, y0, info = setup(name)
    prompt = ("Cozy hand-painted storybook game art, soft gouache texture, warm lamplight shading, thin dark-brown outlines, rich muted colours. "
              "Flat 2D illustration, flat pure bright green (#00FF00) background. A stylized cartoon grown woman in her thirties with a bald head, "
              f"front view, wearing {desc}." + extra + " Same face, no extra faces, no animals, no hair.")
    ui, um = gen.upload(os.path.join(HERE, f"a_init_{name}.png")), gen.upload(os.path.join(HERE, f"a_mask_{name}.png"))
    for i in range(n):
        sd = random.randint(1, 2**31)
        outs = gen.run(gen.workflow(prompt, 832, 1024, sd, f"stage2/acc_{name}", ui, d, mask=um))
        raw = os.path.join(OUT, f"{name}__{sd}_raw.png"); gen.fetch(outs[0], raw)
        extract(name, kind, crop, raw, mask, y0, info, os.path.join(OUT, f"{name}__{sd}"))
        print(os.path.join(OUT, f"{name}__{sd}.png"), flush=True)

def extract(name, kind, crop, raw, mask, y0, info, dest):
    a = np.asarray(crop).astype(int); b = np.asarray(Image.open(raw).convert("RGB")).astype(int)
    diff = np.abs(a - b).sum(2)
    green = (b[:, :, 1] > 120) & (b[:, :, 1] > b[:, :, 0] + 40) & (b[:, :, 1] > b[:, :, 2] + 40)
    t = mask & (diff > 60) & ~green
    if name == "hood_mask":   # leather only: the eyes, nose and lips of the reference face stay out
        lum = b.mean(2); t &= (lum < 120) & (b.max(2) - b.min(2) < 60)
    if kind == "body":   # collar: dark leather plus the bright metal on it, in the neck band
        lum = b.mean(2); sat = b.max(2) - b.min(2)
        t = mask & ~green & ((lum < 85) | ((sat < 40) & (lum > 130) & (diff > 60)))
        t = ndi.binary_closing(t, iterations=2)
    t = ndi.binary_opening(t, iterations=2)
    lab, k = ndi.label(t)
    if k:
        sz = ndi.sum(t, lab, range(1, k + 1))
        if kind == "body":   # the band only (the dress straps below are dark too): components touching the neck line
            nbY = 452 + PAD - y0
            keep = [i + 1 for i in range(k) if (lab[nbY - 5:nbY + 40] == i + 1).any() and sz[i] > 150]
            t = np.isin(lab, keep)
        else:
            t = np.isin(lab, [i + 1 for i, v in enumerate(sz) if v > 0.08 * sz.max()])
    if name != "hood_mask":
        t = ndi.binary_fill_holes(t)
    else:   # fill small specks (stitching), keep the big eye holes
        holes = ndi.binary_fill_holes(t) & ~t; lab2, k2 = ndi.label(holes)
        if k2:
            sz2 = ndi.sum(holes, lab2, range(1, k2 + 1)); t |= np.isin(lab2, [i + 1 for i, v in enumerate(sz2) if v < 400])
    t = ndi.binary_closing(t, iterations=2) & mask
    H = 1648 if kind == "head" else 1248
    oy = y0 if kind == "head" else y0 - PAD
    out = np.zeros((H, 832, 3), np.uint8); out[:] = (0, 255, 0)
    sub = out[oy:oy + 1024]; sub[t] = b[t]
    Image.fromarray(out).save(dest + ".png")
    meta = {"anchor": kind, "sw": float(info["sw"]), "ccx": float(info["ccx"]), "cr": float(info["cr"]), "chin": float(info["chin"]),
            "eye": float(info["eye"]), "ref": REFHEAD}
    json.dump(meta, open(dest + ".json", "w"))

def reextract(name, raw):
    kind, desc, crop, init, mask, y0, info = setup(name)
    dest = raw.replace("_raw.png", ""); extract(name, kind, crop, raw, mask, y0, info, dest); return dest + ".png"

if __name__ == "__main__":
    n, d, extra, names = 2, 0.85, "", []
    for a in sys.argv[1:]:
        if a.startswith("n="): n = int(a[2:])
        elif a.startswith("d="): d = float(a[2:])
        elif a.startswith("x="): extra = " " + a[2:]
        else: names.append(a)
    for nm in names:
        try: run(nm, n, d, extra)
        except Exception as e:
            import traceback; traceback.print_exc(); print("FAIL", nm, e, flush=True)
