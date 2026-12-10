import sys, os
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
ART = "D:/ProjectStripperGame/art-source"
HAIRCOL = os.environ.get("HAIRCOL", "#6b3e1f")

def keyed(path, loose=False):
    im = Image.open(path).convert("RGB")
    a = np.asarray(im).astype(int)
    g = (a[:, :, 1] > 140) & (a[:, :, 1] > a[:, :, 0] + 50) & (a[:, :, 1] > a[:, :, 2] + 50)
    if loose:
        g |= (a[:, :, 1] > 80) & (a[:, :, 1] > a[:, :, 0] + 22) & (a[:, :, 1] > a[:, :, 2] + 22)
    alpha = (~g).astype(np.uint8) * 255
    alpha = ndi.binary_erosion(alpha > 0, iterations=1).astype(np.uint8) * 255
    if loose:
        # drop shadows / dark green halos: greenish pixels connected to the background
        gr = (a[:, :, 1] > a[:, :, 0] + 4) & (a[:, :, 1] > a[:, :, 2] + 4)
        lab, n = ndi.label(gr | (alpha == 0))
        bgl = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
        alpha[np.isin(lab, list(bgl))] = 0
        alpha = (ndi.binary_opening(alpha > 0, iterations=2)).astype(np.uint8) * 255
    rgba = np.dstack([a.astype(np.uint8), alpha])
    return Image.fromarray(rgba, "RGBA")

def bbox(img):
    ys, xs = np.where(np.asarray(img)[:, :, 3] > 0)
    return xs.min(), ys.min(), xs.max(), ys.max()

def skull(img):
    a = np.asarray(img)[:, :, 3] > 0
    ys, xs = np.where(a)
    y0, y1 = ys.min(), ys.max()
    best = (0, 0, 0)
    for y in range(y0, y0 + int((y1 - y0) * 0.6)):
        r = np.where(a[y])[0]
        if len(r) and r.max() - r.min() > best[0]:
            best = (r.max() - r.min(), r.min(), r.max())
    return best[1], y0, best[2]   # left, top, right

def crown(img_alpha, skw):
    """first row (from the top) where the head is at least 55% of its skull width: top of the skull, ignoring ears"""
    for y in range(img_alpha.shape[0]):
        if img_alpha[y].sum() >= 0.55 * skw:
            return y
    return 0

def tint2(img, hexcol):
    """recolour a hair layer painted in mid brown: keep its shading relative to its median brightness"""
    a = np.asarray(img).astype(float)
    c = np.array([int(hexcol[i:i + 2], 16) for i in (1, 3, 5)], float)
    lum = a[:, :, :3].mean(2, keepdims=True)
    med = np.median(lum[a[:, :, 3] > 128]) if (a[:, :, 3] > 128).any() else 100
    rgb = np.clip(lum / med * c, 0, 255)
    return Image.fromarray(np.dstack([rgb, a[:, :, 3:]]).astype(np.uint8), "RGBA")

def tint(img, hexcol):
    a = np.asarray(img).astype(float)
    c = np.array([int(hexcol[i:i + 2], 16) for i in (1, 3, 5)], float)
    lum = a[:, :, :3].mean(2, keepdims=True) / 200.0
    rgb = np.clip(lum * c, 0, 255)
    return Image.fromarray(np.dstack([rgb, a[:, :, 3:]]).astype(np.uint8), "RGBA")

# chin height as a fraction of each head image (read off a gridded sheet by eye)
CHIN = {"bear": .80, "bunny": .76, "cat": .70, "fox": .72, "frog": .72, "gorilla": .72, "human_dark_female": .70,
        "human_dark_male": .75, "human_light_female": 0.77, "human_light_female_blue": 0.78, "human_light_female_v2": .72,
        "human_light_male": .75, "human_light_male_blue": 0.77, "human_medium_female": .72, "human_medium_male": .75,
        "monkey": .80, "owl": .63, "pig": .74, "raccoon": .58, "sheep": .73, "wolf": .76}

EYE = {"bear": .48, "bunny": .55, "cat": .52, "fox": .53, "frog": .44, "gorilla": .47, "human_dark_female": .48,
       "human_dark_male": .48, "human_light_female": 0.47, "human_light_female_blue": 0.47, "human_light_female_v2": .50,
       "human_light_male": .49, "human_light_male_blue": 0.45, "human_medium_female": .49, "human_medium_male": .47,
       "monkey": .50, "owl": .41, "pig": .52, "raccoon": .42, "sheep": .51, "wolf": .52}
# top of the skull (ignoring ears / tufts) as a fraction of the head image height
CROWN = {"bear": .20, "bunny": .37, "cat": .25, "fox": .28, "frog": .30, "gorilla": .17, "human_dark_female": .10,
         "human_dark_male": .12, "human_light_female": 0.05, "human_light_female_blue": 0.05, "human_light_female_v2": .10,
         "human_light_male": .12, "human_light_male_blue": 0.08, "human_medium_female": .10, "human_medium_male": .12,
         "monkey": .22, "owl": .30, "pig": .23, "raccoon": .22, "sheep": .11, "wolf": .27}
# hat: (y of the line that meets the head, width of the part that fits the head; both fractions of the hat image,
#       target width in skull widths, how far below the skull top that line sits in skull widths)
HATS = {"beanie": (.88, .57, .95, .40), "cowboy": (.72, .48, .84, .22), "fedora": (.70, .50, .84, .22),
        "crown": (.85, .48, .58, .10), "party": (.85, .52, .42, .08), "propeller": (.72, .50, .95, .34),
        "tophat": (.78, .50, .78, .18), "witch": (.75, .42, .84, .22), "wizard": (.82, .37, .84, .22)}

def compose(outfit, head, hair=None, hat=None, dest="avatar.png", head_scale=0.95):
    body = keyed(f"{ART}/{outfit}.png").resize((832, 1248), Image.LANCZOS)
    W, H = body.size
    ba = np.asarray(body).copy()
    # remove the grey ball head: everything above the collar
    op = ba[:, :, 3] > 0
    # collar = narrowest opaque row between 30% and 40% of height (the neck gap of the mannequin)
    rows = range(int(H * 0.30), int(H * 0.40))
    def span(y):
        r = np.where(op[y])[0]
        return (r.min(), r.max()) if len(r) else None
    neck_y = min(rows, key=lambda y: (span(y)[1] - span(y)[0]) if span(y) else 10**6)
    collar_y = neck_y
    for y in range(neck_y, int(H * 0.5)):
        sp = span(y)
        if sp and sp[1] - sp[0] > (span(neck_y)[1] - span(neck_y)[0]) * 1.6:
            collar_y = y; break
    ba[:neck_y + 2, :, 3] = 0
    # hide the outfit's own neck stub between the ball and the collar so the head's neck shows instead
    ns = span(neck_y)
    if ns:
        pad = int((ns[1] - ns[0]) * 0.15)
        ba[neck_y:collar_y, max(ns[0] - pad, 0):ns[1] + pad + 1, 3] = 0
    # leftover grey mannequin neck just under the ball
    reg = ba[neck_y:neck_y + 60, :, :3].astype(int)
    mxr, mnr = reg.max(2), reg.min(2)
    greyn = ((mxr - mnr) < 18) & (mxr > 110) & (mxr < 235)
    ba[neck_y:neck_y + 60, :, 3][greyn] = 0
    cs = span(collar_y + 4)
    collar_cx = (cs[0] + cs[1]) / 2
    body = Image.fromarray(ba, "RGBA")
    bw = 348  # width of the mannequin's ball head in outfit space
    hd = keyed(f"{ART}/{head}.png")
    am = np.asarray(hd)[:, :, 3] > 0
    lab, n = ndi.label(am)
    if n > 1:
        big = 1 + int(np.argmax(ndi.sum(am, lab, range(1, n + 1))))
        am = lab == big
        hda = np.asarray(hd).copy(); hda[:, :, 3] = am * 255; hd = Image.fromarray(hda, "RGBA")
    ys, xs = np.where(am)
    hy0, hy1 = ys.min(), ys.max()
    # --- match bare skin on the outfit to this head's neck colour ---
    hp = np.asarray(hd).astype(float)
    cy = int(CHIN.get(head[5:], 0.74) * hd.height + 0.04 * hd.height)
    cy = min(cy, hy1 - 2)
    row = np.where(am[cy])[0]
    if len(row):
        mid = (row.min() + row.max()) // 2; wq = max(3, (row.max() - row.min()) // 6)
        target = np.median(hp[cy - 3:cy + 4, mid - wq:mid + wq, :3].reshape(-1, 3), 0)
        bo = np.asarray(body).astype(float).copy()
        r, g, b = bo[:, :, 0], bo[:, :, 1], bo[:, :, 2]
        mx = np.max(bo[:, :, :3], 2); mn = np.min(bo[:, :, :3], 2)
        sat = (mx - mn) / np.maximum(mx, 1)
        # seed: the outfit's own neck just under the removed ball
        seedreg = bo[neck_y + 6:neck_y + 26, int(collar_cx) - 12:int(collar_cx) + 12]
        seedreg = seedreg[seedreg[:, :, 3] > 0][:, :3] if (seedreg[:, :, 3] > 0).any() else np.zeros((0, 3))
        seed = np.median(seedreg, 0) if len(seedreg) > 20 else None
        if seed is None:   # neck stub hidden: sample the chest just under the collar
            sr2 = bo[collar_y + 4:collar_y + 24, int(collar_cx) - 12:int(collar_cx) + 12]
            sr2 = sr2[sr2[:, :, 3] > 0][:, :3]
            seed = np.median(sr2, 0) if len(sr2) > 20 else None
        skin = np.zeros(bo.shape[:2], bool)
        if seed is not None and seed[0] > seed[2] + 25 and seed[0] > 90 and (seed.max() - seed.min()) / max(seed.max(), 1) < 0.65:
            ch = bo[:, :, :3] / np.maximum(bo[:, :, :3].sum(2, keepdims=True), 1)
            c0 = seed / seed.sum()
            lum0 = seed.mean(); lum = bo[:, :, :3].mean(2)
            skin = (np.abs(ch - c0).sum(2) < 0.07) & (lum > 0.3 * lum0) & (lum < 1.35 * lum0 + 30) & (bo[:, :, 3] > 0)
            skin[:neck_y] = False
        elif seed is not None and (seed.max() - seed.min()) / max(seed.max(), 1) < 0.12 and 110 < seed.mean() < 235:
            # this outfit kept the grey mannequin skin: recolour the grey skin instead
            lum0 = seed.mean(); lum = bo[:, :, :3].mean(2)
            skin = (sat < 0.10) & (lum > 0.55 * lum0) & (lum < min(1.15 * lum0, 236)) & (bo[:, :, 3] > 0)
            skin[:neck_y] = False
        skin = ndi.binary_opening(skin, iterations=1)
        lab2, n2 = ndi.label(skin)
        if n2:
            sz = ndi.sum(skin, lab2, range(1, n2 + 1))
            skin = np.isin(lab2, [i + 1 for i, v in enumerate(sz) if v > 150])
        if skin.sum() > 300:
            lum = bo[:, :, :3].mean(2)
            ref = np.median(lum[skin])
            k = (lum / max(ref, 1))[..., None]
            bo[skin, :3] = np.clip(k[skin] * target, 0, 255)
            body = Image.fromarray(bo.astype(np.uint8), "RGBA")
    widths = [am[y].sum() for y in range(hy0, hy0 + int((hy1 - hy0) * 0.6))]
    skw = max(widths)
    s = bw * head_scale / skw
    hdr = hd.resize((int(hd.width * s), int(hd.height * s)), Image.LANCZOS)
    # neck centre from the bottom 8% of the head image
    nb = [x for y in range(int(hy1 - (hy1 - hy0) * 0.08), hy1 + 1) for x in np.where(am[y])[0]]
    neck_cx = np.mean(nb)
    ox = int(collar_cx - neck_cx * s)
    # chin = top of the narrow neck run at the bottom of the head image
    chin = CHIN.get(head[5:], 0.74) * hd.height
    sl, _, sr = skull(hd)
    ox = int(collar_cx - (sl + sr) / 2 * s)
    oy = int(neck_y - 0.02 * bw - chin * s)   # chin just above the collar, neck hidden behind the outfit
    PAD = int(os.environ.get("TOPPAD", "200"))   # headroom so tall hats are never cut off
    oy += PAD
    canvas = Image.new("RGBA", (W, H + PAD), (0, 0, 0, 0))
    canvas.alpha_composite(hdr, (ox, oy)) if ox >= 0 and oy >= 0 else canvas.paste(hdr, (ox, oy), hdr)
    canvas.alpha_composite(body, (0, PAD))   # outfit covers the neck
    sw = skw * s                                        # skull width on the canvas
    cr = oy + CROWN.get(head[5:], .12) * hdr.height    # skull top on the canvas
    ccx = ox + (sl + sr) / 2 * s                        # skull centre x on the canvas
    eye_y = oy + EYE.get(head[5:], .5) * hdr.height
    info = {"sw": sw, "cr": cr, "ccx": ccx, "eye": eye_y, "chin": oy + chin * s, "W": canvas.width, "H": canvas.height}
    import json
    hpath = (hair if os.path.isabs(hair) else f"{ART}/{hair}") if hair else None
    hj = hpath + ".json" if hair else None
    if hair and os.path.exists(hj):
        # hair layer painted on the avatar canvas around a reference head: map its skull onto this one
        meta = json.load(open(hj))
        hr = Image.open(hpath + ".png").convert("RGBA")
        if os.environ.get("HAIRCOL"):
            hr = tint2(hr, os.environ["HAIRCOL"])
        k = sw / meta["sw"]
        hr2 = hr.resize((int(hr.width * k), int(hr.height * k)), Image.LANCZOS)
        canvas.paste(hr2, (int(ccx - meta["ccx"] * k), int(cr - meta["cr"] * k)), hr2)
        hair_done = True
    else:
        hair_done = False
    if hair and not hair_done:
        hr = keyed(f"{ART}/{hair}.png")
        hr = tint(hr, HAIRCOL)
        # reference head inside the hair canvas: light-female head scaled 0.62 at (195, 90)
        ref = keyed(f"{ART}/head_human_light_female.png")
        rl, rt, rr = skull(ref); f0 = 634 / ref.width
        rl, rt, rr = 195 + rl * f0, 90 + rt * f0, 195 + rr * f0
        tl, tt, tr = skull(hdr); tl += ox; tt += oy; tr += ox
        k = (tr - tl) / (rr - rl)
        hr2 = hr.resize((int(hr.width * k), int(hr.height * k)), Image.LANCZOS)
        hox = int(tl - rl * k); hoy = int(tt - rt * k - 0.05 * (tr - tl))
        canvas.paste(hr2, (hox, hoy), hr2)
    if hat:
        ht = keyed(f"{ART}/{hat}.png", loose=True)
        if hat == "hat_headphones":   # cut the floor shadows under the cups
            q = np.asarray(ht).copy(); q[int(0.835 * ht.height):, :, 3] = 0; ht = Image.fromarray(q, "RGBA")
        tx0, ty0, tx1, ty1 = bbox(ht)
        if hat.startswith("acc_"):
            hs2 = sw * 0.95 / (tx1 - tx0); ht2 = ht.resize((int(ht.width * hs2), int(ht.height * hs2)), Image.LANCZOS)
            hx = int(ccx - (tx0 + tx1) / 2 * hs2)
            hy = int(oy + EYE.get(head[5:], 0.5) * hdr.height - (ty0 + ty1) / 2 * hs2)
        elif hat == "hat_headphones":
            # cups at ear level, band over the skull top
            top = cr - (0.10 if hair else 0.04) * sw
            ear = oy + (EYE.get(head[5:], .5) + .03) * hdr.height
            hsx = sw * (1.22 if hair else 1.12) / (0.42 * ht.width)
            hsy = (ear - top) / ((0.73 - 0.20) * ht.height)
            hsy = min(max(hsy, 0.48 * hsx), 0.95 * hsx)
            ht2 = ht.resize((int(ht.width * hsx), int(ht.height * hsy)), Image.LANCZOS)
            hx = int(ccx - 0.5 * ht.width * hsx + (0.5 - (tx0 + tx1) / 2 / ht.width) * 0 )
            hx = int(ccx - (tx0 + tx1) / 2 * hsx)
            hy = int(ear - 0.73 * ht.height * hsy)
        else:
            ay, wf, tw, dp = HATS.get(hat[4:], (.8, .5, 1.0, .2))
            if hair:
                tw *= 1.10
            hs = sw * tw / (wf * ht.width)
            ht2 = ht.resize((int(ht.width * hs), int(ht.height * hs)), Image.LANCZOS)
            hx = int(ccx - (tx0 + tx1) / 2 * hs)
            line = min(cr + dp * sw, oy + EYE.get(head[5:], .5) * hdr.height - 0.16 * sw)
            hy = int(line - ay * ht.height * hs)
            lowest = oy + (EYE.get(head[5:], .5) * hdr.height) - 0.08 * sw   # never let a brim cover the eyes
            if hy + ty1 * hs > lowest:
                hy = int(lowest - ty1 * hs)
        if os.environ.get("DBG"): print(head, hat, "oy", oy, "cr", cr, "sw", round(sw), "hx,hy", hx, hy, "hat", ht2.size, (tx0, ty0, tx1, ty1))
        canvas.paste(ht2, (hx, hy), ht2)
    bgc = tuple(int(os.environ.get("BG", "3c1e46")[i:i + 2], 16) for i in (0, 2, 4))
    bg = Image.new("RGBA", canvas.size, bgc + (255,))
    bg.alpha_composite(canvas)
    bg.convert("RGB").save(dest)
    return info

if __name__ == "__main__":
    a = sys.argv[1:]
    compose(a[0], a[1], a[2] if len(a) > 2 and a[2] != "-" else None, a[3] if len(a) > 3 and a[3] != "-" else None, dest=a[4] if len(a) > 4 else "avatar.png")












