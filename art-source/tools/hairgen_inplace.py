import sys, os, random, json
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
os.environ["BG"] = "00ff00"
import gen, compose
from scipy import ndimage as ndi
REF = os.environ.get("REFHEAD", "head_human_light_female")
OUTD = os.path.join(HERE, "hair_new"); os.makedirs(OUTD, exist_ok=True)

def build():
    info = compose.compose("outfit_sweater", REF, None, None, dest=os.path.join(HERE, "hb_full.png"))
    sw, cr, ccx, eye, chin = info["sw"], info["cr"], info["ccx"], info["eye"], info["chin"]
    y0 = int(max(0, cr - 0.75 * sw)); y0 -= y0 % 8
    full = Image.open(os.path.join(HERE, "hb_full.png")).convert("RGB")
    crop = full.crop((0, y0, 832, y0 + 832))
    m = Image.new("L", (832, 832), 0); d = ImageDraw.Draw(m)
    Y = lambda v: v - y0
    d.ellipse([ccx - 0.98 * sw, Y(cr - 0.62 * sw), ccx + 0.98 * sw, Y(chin + 1.0 * sw)], fill=255)
    # keep the face (brows down) and the front of the neck/sweater
    d.ellipse([ccx - 0.37 * sw, Y(eye - 0.16 * sw), ccx + 0.37 * sw, Y(chin + 0.06 * sw)], fill=0)
    d.rectangle([ccx - 0.30 * sw, Y(chin - 0.05 * sw), ccx + 0.30 * sw, 832], fill=0)
    m = m.filter(ImageFilter.GaussianBlur(5))
    if os.environ.get("HELMET", "1") == "1":
        # paint a rough brown hair shape over the bald skull so the model paints hair there, not a second face
        hel = Image.new("L", (832, 832), 0); dh = ImageDraw.Draw(hel)
        dh.ellipse([ccx - 0.60 * sw, Y(cr - 0.12 * sw), ccx + 0.60 * sw, Y(eye + 0.45 * sw)], fill=255)
        dh.ellipse([ccx - 0.37 * sw, Y(eye - 0.16 * sw), ccx + 0.37 * sw, Y(chin + 0.3 * sw)], fill=0)
        dh.rectangle([0, Y(eye + 0.2 * sw), 832, 832], fill=0)
        hel = hel.filter(ImageFilter.GaussianBlur(3))
        init = Image.composite(Image.new("RGB", crop.size, (118, 68, 34)), crop, hel)
    else:
        init = crop
    init.save(os.path.join(HERE, "hb_init.png")); m.save(os.path.join(HERE, "hb_mask.png"))
    face = Image.new("L", (832, 832), 0); ImageDraw.Draw(face).ellipse(
        [ccx - 0.36 * sw, Y(eye - 0.14 * sw), ccx + 0.36 * sw, Y(chin + 0.05 * sw)], fill=255)
    return crop, np.asarray(m) > 100, np.asarray(face) > 0, y0, info

def extract(orig, raw, mask, face, y0, info, dest):
    a = np.asarray(orig).astype(int); b = np.asarray(Image.open(raw).convert("RGB")).astype(int)
    diff = np.abs(a - b).sum(2)
    r, g, bl = b[:, :, 0], b[:, :, 1], b[:, :, 2]
    lum = b.mean(2)
    green = (g > r + 30) & (g > bl + 30)
    ag = a[:, :, 1] > a[:, :, 0] + 60
    Y = np.arange(832)[:, None] + y0
    skull = ~ag & (Y < info["chin"]) & ~((a[:, :, 1] > a[:, :, 0] + 30) & (a[:, :, 1] > a[:, :, 2] + 30))
    skull = ndi.binary_fill_holes(ndi.binary_opening(skull, iterations=2))
    skin = a[skull].reshape(-1, 3); skin_l = np.median(skin.mean(1))
    sk = np.median(skin, 0)
    skinlike = np.sqrt(((b - sk) ** 2).sum(2)) < 55
    hair = mask & (diff > 70) & ~skinlike & ~green & (r + 12 >= g) & (r >= bl) & (lum < min(200, skin_l - 25))
    hair = ndi.median_filter(hair.astype(np.uint8), 5) > 0
    hair = ndi.binary_opening(hair, iterations=2)
    # inside the bald head only hair above the brows that joins the hair outside the head counts (no painted-over faces)
    cut = info["eye"] - 0.21 * info["sw"]
    scalp = skull & (Y < cut)
    inner = scalp & (diff > 45) & ~green & ~skinlike
    inner = ndi.binary_opening(inner, iterations=1)
    outer = hair & ~skull
    lab, n = ndi.label(inner | outer)
    keep = np.unique(lab[outer]); keep = keep[keep > 0]
    hair = np.isin(lab, keep)
    lab, n = ndi.label(hair)
    if n:
        sz = ndi.sum(hair, lab, range(1, n + 1))
        hair = np.isin(lab, [i + 1 for i, v in enumerate(sz) if v > 0.03 * sz.max()])
    filled = ndi.binary_fill_holes(hair)
    hair = hair | (filled & ~skull) | (filled & scalp)
    hair = ndi.binary_closing(hair, iterations=2) & mask
    hair = ndi.binary_erosion(hair, iterations=1)
    # fill bald gaps on the scalp that sit under/inside the hair with nearby hair colour
    import cv2
    gaps = scalp & ~hair
    rows_l = np.where(hair.any(1), hair.argmax(1), 10**6); rows_r = np.where(hair.any(1), 831 - hair[:, ::-1].argmax(1), -1)
    X = np.arange(832)[None, :]
    enclosed = (X > rows_l[:, None]) & (X < rows_r[:, None])
    below = np.flipud(np.cumsum(np.flipud(hair), 0)) > 0
    fillm = gaps & (enclosed | below)
    if fillm.any():
        med = np.median(b[hair], 0).astype(np.uint8)
        src = b.astype(np.uint8).copy(); src[~hair] = med
        src = cv2.inpaint(src, fillm.astype(np.uint8) * 255, 9, cv2.INPAINT_TELEA)
        b = b.copy(); b[fillm] = src[fillm]
        hair = hair | fillm
    cov = (hair & scalp).sum() / max(scalp.sum(), 1)
    open(os.path.join(HERE, "hair_cov.txt"), "a").write(f"{os.path.basename(dest)} {cov:.3f}" + chr(10))
    alpha = (ndi.gaussian_filter(hair.astype(float), 0.8) * 255).clip(0, 255).astype(np.uint8)
    rgb = b.copy(); rgb[:, :, 1] = np.minimum(rgb[:, :, 1], rgb[:, :, 0])
    layer = np.zeros((info["H"], 832, 4), np.uint8)
    layer[y0:y0 + 832, :, :3] = rgb.astype(np.uint8); layer[y0:y0 + 832, :, 3] = alpha
    Image.fromarray(layer, "RGBA").save(dest)
    json.dump({"sw": info["sw"], "cr": info["cr"], "ccx": info["ccx"], "ref": REF}, open(dest[:-4] + ".json", "w"))

if __name__ == "__main__":
    items = gen.parse_prompts()
    orig, mask, face, y0, info = build()
    init = gen.upload(os.path.join(HERE, "hb_init.png")); mk = gen.upload(os.path.join(HERE, "hb_mask.png"))
    n = 2; names = []; den = 1.0
    for a in sys.argv[1:]:
        if a.startswith("n="): n = int(a[2:])
        elif a.startswith("d="): den = float(a[2:])
        else: names.append(a)
    for name in names:
        desc = items[name]["prompt"].split("Only an adult cartoon hairstyle:")[1].split(".")[0].strip()
        prompt = ("Cozy hand-painted storybook game art, soft gouache texture, warm shading, thin dark-brown outlines. "
                  f"Head and shoulders of a grown adult woman in her thirties, front view, with {desc}. "
                  "Her hair is rich medium chestnut brown with soft painted highlights and full volume, a natural hairline. "
                  "She wears a green knit sweater. Flat pure bright green (#00FF00) background. "
                  "Clean image with no signature, no watermark, no lettering.")
        for i in range(n):
            seed = random.randint(1, 2**31)
            outs = gen.run(gen.workflow(prompt, 832, 832, seed, f"stage/{name[:-4]}", init, den, mask=mk))
            raw = os.path.join(OUTD, f"{name[:-4]}__{seed}_raw.png"); gen.fetch(outs[0], raw)
            dest = os.path.join(OUTD, f"{name[:-4]}__{seed}.png")
            extract(orig, raw, mask, face, y0, info, dest)
            print(dest, flush=True)
