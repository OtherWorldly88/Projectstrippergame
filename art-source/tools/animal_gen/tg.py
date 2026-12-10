"""Tails painted in place beside the standard body: seed a rough coloured shape, inpaint, extract outside the body.
usage: python tg.py <name> [n=2] [d=0.85]"""
import sys, os, random, math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
sys.path.insert(0, "D:/ProjectStripperGame/art-source/tools")
import gen
import compose_avatar as ca
from scipy import ndimage as ndi
ART = "D:/ProjectStripperGame/art-source"
OUT = os.path.join(HERE, "tails"); os.makedirs(OUT, exist_ok=True)
BASE = os.environ.get("TBASE", "outfit_corset_leather")

# (description, path points (x,y), half widths at those points, colours along it [(t, rgb)], ring colour or None)
T = {
    "fox": ("a big bushy orange fox tail with a white tip", [(470, 760), (640, 800), (760, 660), (735, 470)], [40, 75, 85, 30],
            [(0, (214, 110, 45)), (0.72, (214, 110, 45)), (0.8, (245, 238, 225))], None),
    "wolf": ("a big bushy grey wolf tail with a darker grey tip", [(470, 760), (640, 820), (760, 700), (760, 520)], [38, 70, 75, 28],
             [(0, (130, 130, 135)), (0.75, (130, 130, 135)), (0.85, (70, 70, 75))], None),
    "raccoon": ("a fluffy raccoon tail with thick dark-brown and grey rings and a dark tip", [(470, 760), (630, 820), (750, 700), (745, 520)],
                [35, 60, 60, 30], [(0, (140, 130, 120))], (55, 45, 40)),
    "cat": ("a long slender furry black cat tail curling up at the end", [(470, 760), (640, 830), (740, 700), (700, 520), (630, 560)],
            [14, 18, 18, 18, 14], [(0, (50, 45, 50))], None),
    "monkey": ("a long thin brown monkey tail ending in a curl", [(470, 760), (650, 830), (750, 680), (700, 560), (650, 620), (690, 650)],
               [12, 14, 14, 13, 12, 10], [(0, (110, 72, 45))], None),
    "mouse": ("a long thin hairless pink mouse tail", [(470, 770), (640, 850), (760, 760), (770, 600)], [11, 9, 7, 4],
              [(0, (225, 160, 165))], None),
    "bunny": ("a round fluffy white cotton-ball bunny tail", None, None, [(0, (240, 238, 232))], None),
    "pig_big": ("a big thick curly pink pig tail coiled like a corkscrew spring, clearly visible", None, None, [(0, (238, 160, 165))], None),
    "bear": ("a short stubby round fluffy brown bear tail, like a small furry ball", None, None, [(0, (120, 80, 50))], None),
    "pig": ("a small curly pink pig tail shaped like a corkscrew spring", None, None, [(0, (238, 160, 165))], None),
}

def bez(pts, n=200):
    """Catmull-Rom through the points"""
    P = [pts[0]] + pts + [pts[-1]]; out = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = map(np.array, (P[i - 1], P[i], P[i + 1], P[i + 2]))
        for t in np.linspace(0, 1, n // (len(pts) - 1), endpoint=False):
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(np.array(pts[-1], float)); return np.array(out)

def seed(name, img):
    desc, pts, hw, cols, ring = T[name]
    im = img.copy(); d = ImageDraw.Draw(im)
    shape = Image.new("L", im.size, 0); ds = ImageDraw.Draw(shape)
    def colat(t):
        c = cols[0][1]
        for tt, cc in cols:
            if t >= tt: c = cc
        return c
    if name == "bunny":
        ds.ellipse([540, 700, 640, 800], fill=255); d.ellipse([540, 700, 640, 800], fill=colat(0))
    elif name == "pig_big":
        cx, cy = 735, 870
        sp = [(cx + (52 - 14 * t) * math.cos(math.pi + 2.6 * math.pi * t), cy + (52 - 14 * t) * math.sin(math.pi + 2.6 * math.pi * t) * 0.85) for t in np.linspace(0, 1, 60)]
        pts = [(560, 885), (640, 882)] + sp
        for p0, p1 in zip(pts, pts[1:]):
            ds.line([p0, p1], fill=255, width=30)
            d.line([p0, p1], fill=(150, 70, 80), width=30); d.line([p0, p1], fill=colat(0), width=20)
            d.line([(p0[0], p0[1] - 4), (p1[0], p1[1] - 4)], fill=(250, 200, 205), width=5)
    elif name == "bear":
        ds.line([(560, 905), (680, 905)], fill=255, width=36); d.line([(560, 905), (680, 905)], fill=colat(0), width=36)
        for k in range(28):
            ang = 2 * math.pi * k / 28; r = 58 + 8 * (k % 2)
            ds.ellipse([712 + r * math.cos(ang) - 14, 900 + r * math.sin(ang) - 14, 712 + r * math.cos(ang) + 14, 900 + r * math.sin(ang) + 14], fill=255)
            d.ellipse([712 + r * math.cos(ang) - 14, 900 + r * math.sin(ang) - 14, 712 + r * math.cos(ang) + 14, 900 + r * math.sin(ang) + 14], fill=(95, 60, 38))
        ds.ellipse([652, 840, 772, 960], fill=255); d.ellipse([652, 840, 772, 960], fill=colat(0))
        d.ellipse([680, 860, 730, 905], fill=(160, 115, 75))
    elif name == "pig":
        for k in range(4):
            x = 540 + 26 * k; ds.ellipse([x, 690, x + 40, 745], outline=255, width=12); d.ellipse([x, 690, x + 40, 745], outline=colat(0), width=12)
        ds.line([(480, 740), (545, 720)], fill=255, width=14); d.line([(480, 740), (545, 720)], fill=colat(0), width=14)
    else:
        pts = [(470 + 0.78 * (x - 470), 760 + 0.9 * (y - 760)) for x, y in pts]
        c = bez(pts); L = len(c)
        hws = np.interp(np.linspace(0, 1, L), np.linspace(0, 1, len(hw)), hw)
        for i, (p, w) in enumerate(zip(c, hws)):
            t = i / (L - 1)
            col = colat(t)
            if ring and int(t * 9) % 2 == 1 and t < 0.95: col = ring
            if ring and t > 0.92: col = ring
            box = [p[0] - w, p[1] - w, p[0] + w, p[1] + w]
            d.ellipse(box, fill=col); ds.ellipse(box, fill=255)
    return im, shape

def body_alpha(img):
    a = np.asarray(img.convert("RGB")).astype(int)
    g = (a[:, :, 1] > 140) & (a[:, :, 1] > a[:, :, 0] + 50) & (a[:, :, 1] > a[:, :, 2] + 50)
    return ~g

def run(name, n=2, d=0.85, extra=""):
    base = Image.open(f"{ART}/{BASE}.png").convert("RGB")
    body = body_alpha(base)
    init, shape = seed(name, base)
    # the body stays as it was: the tail goes behind it
    init = Image.composite(base, init, Image.fromarray((body * 255).astype(np.uint8)))
    sh = np.asarray(shape) > 0
    global SHAPE; SHAPE = sh
    m = ndi.binary_dilation(sh, iterations=40) & ~ndi.binary_dilation(body, iterations=2)
    mi = Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3))
    ip, mp = os.path.join(HERE, f"t_init_{name}.png"), os.path.join(HERE, f"t_mask_{name}.png")
    init.save(ip); mi.save(mp)
    desc = T[name][0]
    prompt = ("Cozy hand-painted storybook game art, soft gouache texture, warm lamplight shading, thin dark-brown outlines, rich muted colours. "
              "A stylized cartoon adult character with a plain grey ball head, front view, standing straight, on a flat pure bright green (#00FF00) "
              f"background with no shadow. Behind the character's right hip, {desc} sticks out to the side and curves upward. "
              "Only the tail is added: no extra creature, no animal face, no extra limbs." + extra)
    ui, um = gen.upload(ip), gen.upload(mp)
    for i in range(n):
        sd = random.randint(1, 2**31)
        outs = gen.run(gen.workflow(prompt, 832, 1248, sd, f"stage2/tail_{name}", ui, d, mask=um))
        raw = os.path.join(OUT, f"tail_{name}__{sd}_raw.png"); gen.fetch(outs[0], raw)
        extract(raw, body, m, os.path.join(OUT, f"tail_{name}__{sd}.png"))
        print(os.path.join(OUT, f"tail_{name}__{sd}.png"), flush=True)

def extract(raw, body, m, dest):
    a = np.asarray(Image.open(raw).convert("RGB")).astype(int)
    g = (a[:, :, 1] > 120) & (a[:, :, 1] > a[:, :, 0] + 40) & (a[:, :, 1] > a[:, :, 2] + 40)
    t = ~g & m & ~ndi.binary_dilation(body, iterations=3)
    t = ndi.binary_opening(t, iterations=2)
    lab, k = ndi.label(t)
    if k:
        sz = ndi.sum(t, lab, range(1, k + 1)); t = lab == 1 + int(np.argmax(sz))
    t = ndi.binary_fill_holes(t)
    # let it run a little under the body edge, so it joins the hip with no gap
    out = np.zeros_like(a); out[:] = (0, 255, 0); out[t] = a[t]
    # the root of the tail under the body, in the colour of the nearest tail pixel, so it joins narrower outfits too
    root = SHAPE & ~t & (ndi.binary_dilation(body, iterations=6) | ~m)
    root &= ndi.binary_dilation(t, iterations=90)
    if t.any() and root.any():
        _, (iy, ix) = ndi.distance_transform_edt(~t, return_indices=True)
        out[root] = a[iy[root], ix[root]]
    Image.fromarray(out.astype(np.uint8)).save(dest)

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
