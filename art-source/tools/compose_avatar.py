import sys, os
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
ART = os.environ.get("ART", "D:/ProjectStripperGame/art-source")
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
        "crown": (.85, .48, .58, .10), "party": (.85, .52, .42, .08), "propeller": (None, .50, 1.02, .46),
        "tophat": (.78, .50, .78, .18), "witch": (.75, .42, .98, .30), "wizard": (.82, .37, .84, .22)}

def _hull(mask):
    """filled convex hull of a mask"""
    from scipy.spatial import ConvexHull
    from PIL import ImageDraw
    ys, xs = np.where(mask)
    pts = np.c_[xs, ys]
    h = ConvexHull(pts)
    im = Image.new("L", (mask.shape[1], mask.shape[0]), 0)
    ImageDraw.Draw(im).polygon([tuple(pts[i]) for i in h.vertices], fill=255)
    return np.asarray(im) > 0

def prep_face(name, img):
    """glasses: paint out the folded arms that show through the lenses, and make the lenses see-through"""
    if name not in ("acc_glasses", "acc_sunglasses"):
        return img
    a = np.asarray(img).astype(float).copy()
    op = a[:, :, 3] > 0
    rgb = a[:, :, :3]
    lum = rgb.mean(2); mx = rgb.max(2); mn = rgb.min(2); sat = (mx - mn) / np.maximum(mx, 1)
    dark = name == "acc_sunglasses"
    glass = op & ((lum < 85) & (sat < 0.55) if dark else (lum > 150) & (sat < 0.50) & (rgb[:, :, 0] < rgb[:, :, 2] + 110))
    core = ndi.binary_opening(glass, iterations=5)
    lab, n = ndi.label(core)
    sz = ndi.sum(core, lab, range(1, n + 1))
    lens = np.zeros_like(op)
    parts = []
    for i in np.argsort(sz)[-2:] + 1:
        hull = ndi.binary_erosion(_hull(lab == i), iterations=2) & op
        parts.append(hull); lens |= hull
    for m in parts:
        med = np.median(rgb[m & glass], 0)
        glint = m & (lum > (150 if dark else 238)) & (sat < (0.6 if dark else 0.12))
        glint = ndi.binary_opening(glint, iterations=1)
        if dark:
            arm = ndi.binary_dilation(m & ~glass & ~glint, iterations=3) & m & ~glint
            a[arm, :3] = med
            a[m, 3] = 228
        else:
            a[m & ~glint, :3] = med
            a[m, 3] = np.where(glint[m], 235, 64)
    sm = ndi.gaussian_filter(a, (1.5, 1.5, 0))
    a[lens] = sm[lens]
    return Image.fromarray(a.astype(np.uint8), "RGBA")

def prep_hat(name, img):
    """hat art fixes that go with the placement table below"""
    if name == "hat_propeller":
        # the cap was painted from below: drop the dark inside of the opening, so the cuff itself meets the head
        a = np.asarray(img).copy()
        op = a[:, :, 3] > 0
        ys = np.where(op.any(1))[0]
        y0, y1 = ys.min(), ys.max()
        lum = a[:, :, :3].astype(int).mean(2)
        yy = np.arange(a.shape[0])[:, None]
        inside = op & (lum < 100) & (yy > y0 + 0.72 * (y1 - y0))
        inside = ndi.binary_dilation(ndi.binary_opening(inside, iterations=2), iterations=2) & op & (yy > y0 + 0.72 * (y1 - y0))
        a[inside, 3] = 0
        lab, n = ndi.label(a[:, :, 3] > 0)
        if n > 1:
            big = 1 + int(np.argmax(ndi.sum(a[:, :, 3] > 0, lab, range(1, n + 1))))
            a[lab != big, 3] = 0
        return Image.fromarray(a, "RGBA")
    return img

# headphones: distance between the two cup centres in skull widths (bare head, over hair). Wide enough that the
# cups sit over the ears instead of the eyes.
PHONES = (1.26, 1.34)
# hats whose crown is not in the middle of the picture: where its centre is, as a fraction of the image width
HAT_CX = {"witch": .4875}

# The mannequin's ball head is the same circle in every outfit image (832x1248): the head has to sit exactly there.
BALL_CX, BALL_CY, BALL_R = 414, 263, 179
BALL_BOTTOM = BALL_CY + BALL_R
# Outfits whose neck type the automatic test gets wrong: "skin" (painted skin, anywhere on the body), "near" (painted
# skin, but only the patch joined to the neck: the clothes or gloves are too close to skin colour), "grey" (mannequin
# skin left in) or "none" (clothes right up to the chin).
NECK = {"leather": "none", "plaid_suit": "none", "sweater": "near", "tux": "near", "party_dress": "near", "bodycon": "grey",
        "bathrobe": "near", "denim": "near", "punk": "near"}

def _chroma(rgb):
    return rgb / np.maximum(rgb.sum(-1, keepdims=True), 1)

def bare_skin(bo, alpha, outfit=""):
    """Mask of the outfit's bare skin (painted skin, or grey mannequin skin) that must take the head's colour.
    Seeded from the neck stub that peeks out right under the ball; clothes that reach the ball give no mask.
    An outfit can ship its own hand-checked mask as <outfit>_skin.png (white = bare skin); it wins over detection."""
    H, W = alpha.shape
    mp = f"{ART}/{outfit}_skin.png"
    if outfit and os.path.exists(mp):
        sm = np.asarray(Image.open(mp).convert("L").resize((W, H), Image.NEAREST)) > 127
        return sm & (alpha > 0)
    rgb = bo[:, :, :3]
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    lum = rgb.mean(2)
    mx, mn = rgb.max(2), rgb.min(2)
    sat = (mx - mn) / np.maximum(mx, 1)
    box = np.zeros((H, W), bool)
    box[BALL_BOTTOM + 2:BALL_BOTTOM + 46, BALL_CX - 16:BALL_CX + 17] = True
    box &= alpha > 0
    skinny = box & (r > g + 15) & (g >= b - 5) & (r > 110) & (sat > 0.18) & (sat < 0.75)
    greyish = box & (sat < 0.20) & (lum > 95) & (lum < 215)
    kind = NECK.get(outfit[7:]) or ("skin" if skinny.sum() >= 80 else "grey" if greyish.sum() >= 80 else "none")
    if kind in ("skin", "near") and skinny.sum() >= 20:
        px = rgb[skinny]; px = px[px.mean(1) >= np.median(px.mean(1))]
        seed = np.median(px, 0); slum = seed.mean()
        # painted skin: the same hue anywhere on the body (neck, chest, arms, legs)
        m = (np.abs(_chroma(rgb) - _chroma(seed)).sum(2) < 0.08) & (lum > 0.3 * slum) & (lum < 1.35 * slum + 30)
        connected_only = kind == "near"
    elif kind == "grey" and greyish.sum() >= 20:
        slum = np.median(lum[greyish])
        # grey mannequin skin left in: only the patch joined to the neck, so white shirts and gloves are left alone
        m = (sat < 0.20) & (lum > 0.5 * slum) & (lum < 228)
        connected_only = True
    else:
        return np.zeros((H, W), bool)
    m &= alpha > 0
    m = ndi.binary_opening(m, iterations=1)
    # grow into the highlights and shadows of the same skin, which the tight colour match misses
    if kind == "skin":
        hue = np.degrees(np.arctan2(np.sqrt(3) * (g - b), 2 * r - g - b))
        loose = (hue > -10) & (hue < 36) & (sat > 0.14) & (sat < 0.70) & (mx > 80)
    elif NECK.get(outfit[7:]) == "grey":
        loose = (sat < 0.26) & (lum > 55) & (lum < 240)
    else:
        loose = m
    m = ndi.binary_propagation(m, mask=(loose | m) & (alpha > 0))
    if kind == "skin":   # the soft edge of the skin, so no pale fringe is left around arms and neck
        m |= ndi.binary_dilation(m, iterations=2) & (alpha > 0) & (r >= g) & (g >= b - 10) & (sat > 0.10) & (sat < 0.75)
    lab, n = ndi.label(m)
    if not n:
        return m
    if connected_only:
        ids = np.unique(lab[box]); ids = ids[ids > 0]
        return np.isin(lab, ids)
    sz = ndi.sum(m, lab, range(1, n + 1))
    return np.isin(lab, [i + 1 for i, v in enumerate(sz) if v > 150])

def compose(outfit, head, hair=None, hat=None, dest="avatar.png", head_scale=0.95, tail=None):
    """hat may be one layer name or several joined with '+' (e.g. "acc_collar_spiked+hat_bunny_ears").
    tail is a tail_X layer painted on the 832x1248 outfit canvas; it is drawn behind the body."""
    body = keyed(f"{ART}/{outfit}.png").resize((832, 1248), Image.LANCZOS)
    W, H = body.size
    ba = np.asarray(body).copy()
    yy, xx = np.mgrid[0:H, 0:W]
    # 1. take the ball head off: it is the same circle in every outfit
    d2 = (xx - BALL_CX) ** 2 + (yy - BALL_CY) ** 2
    ball = d2 <= (BALL_R + 8) ** 2
    ba[ball, 3] = 0
    ba[:BALL_CY, :, 3] = 0
    # grey rim the ball leaves on the clothes just outside the circle
    ring = (d2 <= (BALL_R + 13) ** 2) & ~ball & (yy > BALL_CY)
    rr = ba[:, :, :3].astype(int)
    ba[ring & ((rr.max(2) - rr.min(2)) < 22) & (rr.max(2) > 120), 3] = 0
    body = Image.fromarray(ba, "RGBA")

    # 2. the head, cut at the chin: its own neck and shoulders never fitted these bodies
    hd = keyed(f"{ART}/{head}.png")
    am = np.asarray(hd)[:, :, 3] > 0
    lab, n = ndi.label(am)
    if n > 1:
        big = 1 + int(np.argmax(ndi.sum(am, lab, range(1, n + 1))))
        am = lab == big
    ys, xs = np.where(am)
    hy0, hy1 = ys.min(), ys.max()
    widths = [am[y].sum() for y in range(hy0, hy0 + int((hy1 - hy0) * 0.6))]
    skw = max(widths)
    sl, _, sr = skull(hd)
    hcx = (sl + sr) / 2
    chin = min(CHIN.get(head[5:], 0.74) * hd.height, hy1)
    hp = np.asarray(hd).astype(float)
    # skin / fur colour for the neck and body: the typical colour of the lower face (not the shadow under the chin)
    ey = int(EYE.get(head[5:], 0.5) * hd.height)
    band = am.copy(); band[:ey + int(0.08 * skw)] = False; band[int(chin - 0.05 * skw):] = False
    target = np.median(hp[band][:, :3], 0)
    # round the jaw off down to the chin, so a thick neck or a bust does not come along
    yj = int(chin - 0.20 * skw)
    rj = np.where(am[yj])[0]
    jcx, jhw = (rj.min() + rj.max()) / 2, (rj.max() - rj.min()) / 2 + 2
    hyy, hxx = np.mgrid[0:hd.height, 0:hd.width]
    t = np.clip((hyy - yj) / max(chin - yj, 1), 0, 1)
    cut = chin + 0.03 * skw
    t = np.clip((hyy - yj) / max(cut - yj, 1), 0, 1)
    keep = (hyy <= yj) | ((hyy <= cut) & (np.abs(hxx - jcx) <= jhw * (1 - t ** 2) ** 0.8))
    soft = ndi.gaussian_filter((am & keep).astype(float), 1.2)
    hda = np.asarray(hd).copy()
    hda[:, :, 3] = np.clip(soft * 2 - 0.5, 0, 1) * 255 * am
    hd = Image.fromarray(hda, "RGBA")

    # 3. recolour the outfit's bare skin to this head, keeping the painted shading
    bo = np.asarray(body).astype(float).copy()
    skin = bare_skin(bo, bo[:, :, 3], outfit)
    if os.environ.get("DBGSKIN"):   # show what was taken for skin
        bo[skin, :3] = (255, 0, 255); skin[:] = False
        body = Image.fromarray(bo.astype(np.uint8), "RGBA")
    if skin.sum() > 300:
        lum = bo[:, :, :3].mean(2)
        ref = np.percentile(lum[skin], 75)
        k = np.clip(lum / max(ref, 1), 0.45, 1.2)[..., None]
        bo[skin, :3] = np.clip(k[skin] * target, 0, 255)
        body = Image.fromarray(bo.astype(np.uint8), "RGBA")

    # 4. put it together: neck behind the outfit, head in front of it, exactly where the ball was
    s = 2 * BALL_R * head_scale / skw
    hdr = hd.resize((int(hd.width * s), int(hd.height * s)), Image.LANCZOS)
    PAD = int(os.environ.get("TOPPAD", "200"))   # headroom so tall hats are never cut off
    ox = int(round(BALL_CX - hcx * s))
    chin_y = BALL_BOTTOM + 10                     # the chin tucks just into the collar, as the ball did
    oy = int(round(chin_y - chin * s)) + PAD
    canvas = Image.new("RGBA", (W, H + PAD), (0, 0, 0, 0))
    # a small plug of neck behind the outfit, for the gap the ball leaves between chin and collar: as wide as the
    # outfit's own neck where it has one, and in that neck's colour, so the two read as one neck
    bq = np.asarray(body)
    yq = BALL_BOTTOM + 12
    run = np.where(bq[yq, :, 3] > 0)[0]
    nw = int(0.10 * skw * s)
    x0, x1 = BALL_CX - nw, BALL_CX + nw
    col = np.clip(target * 0.72, 0, 255)
    if len(run) and bq[yq, BALL_CX, 3] > 0:
        l = BALL_CX
        while l > 0 and bq[yq, l - 1, 3] > 0: l -= 1
        rgt = BALL_CX
        while rgt < W - 1 and bq[yq, rgt + 1, 3] > 0: rgt += 1
        x0, x1 = max(x0, l + 1), min(x1, rgt)
        if skin[yq, BALL_CX]:
            col = np.median(bq[yq:yq + 3, x0:x1, :3].reshape(-1, 3), 0)
    neck = np.zeros((H + PAD, W, 4), np.uint8)
    y0, y1 = PAD + chin_y - int(0.16 * skw * s), PAD + yq + 1
    neck[y0:y1, x0:x1, :3] = col
    neck[y0:y1, x0:x1, 3] = 255
    canvas.alpha_composite(Image.fromarray(neck, "RGBA"))
    if tail:
        tl_img = keyed(f"{ART}/{tail}.png", loose=True)
        if tl_img.size != (W, H):   # loose old-style tail image: fit it beside the right hip
            tb = bbox(tl_img); tl_img = tl_img.crop((tb[0], tb[1], tb[2] + 1, tb[3] + 1))
            k = 300 / max(tl_img.size); tl_img = tl_img.resize((int(tl_img.width * k), int(tl_img.height * k)), Image.LANCZOS)
            tmp = Image.new("RGBA", (W, H), (0, 0, 0, 0)); tmp.paste(tl_img, (460, 760 - tl_img.height)); tl_img = tmp
        canvas.alpha_composite(tl_img, (0, PAD))
    canvas.alpha_composite(body, (0, PAD))
    import json
    # layers worn on the body (collars), painted on the 832x1248 outfit canvas: over the outfit, under the chin
    for ln in (hat.split("+") if hat else []):
        if os.path.exists(f"{ART}/{ln}.json") and json.load(open(f"{ART}/{ln}.json")).get("anchor") == "body":
            canvas.alpha_composite(keyed(f"{ART}/{ln}.png"), (0, PAD))
    if ox >= 0 and oy >= 0:
        canvas.alpha_composite(hdr, (ox, oy))
    else:
        tmp = Image.new("RGBA", canvas.size, (0, 0, 0, 0)); tmp.paste(hdr, (ox, oy)); canvas.alpha_composite(tmp)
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
    for hat in (hat.split("+") if hat else []):
        lj = f"{ART}/{hat}.json"
        if os.path.exists(lj):
            # layer painted in place on the avatar canvas around a reference head (like the hair json):
            # "body" layers (collars) stay where they are; "head" layers follow this head's skull width,
            # skull top and chin
            meta = json.load(open(lj))
            ly = keyed(f"{ART}/{hat}.png")
            if meta.get("anchor") == "body":
                continue   # already drawn under the head
            kx = sw / meta["sw"]
            ky = (info["eye"] - cr) / (meta["eye"] - meta["cr"])   # skull top and eye line both land on this head's
            ky = min(max(ky, 0.55 * kx), 1.3 * kx)
            if meta.get("fit") == "crown":   # headbands: keep their shape, only the skull top matters
                ky = kx
            ly2 = ly.resize((max(1, int(ly.width * kx)), max(1, int(ly.height * ky))), Image.LANCZOS)
            px = int(round(ccx - meta["ccx"] * kx))
            py = int(round(cr - meta["cr"] * ky + meta.get("drop", 0) * sw))
            tmp = Image.new("RGBA", canvas.size, (0, 0, 0, 0)); tmp.paste(ly2, (px, py), ly2)
            canvas.alpha_composite(tmp)
            continue
        ht = prep_face(hat, prep_hat(hat, keyed(f"{ART}/{hat}.png", loose=True)))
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
            hsx = sw * PHONES[1 if hair else 0] / (0.42 * ht.width)
            hsy = (ear - top) / ((0.73 - 0.20) * ht.height)
            hsy = min(max(hsy, 0.48 * hsx), 0.95 * hsx)
            ht2 = ht.resize((int(ht.width * hsx), int(ht.height * hsy)), Image.LANCZOS)
            hx = int(ccx - 0.5 * ht.width * hsx + (0.5 - (tx0 + tx1) / 2 / ht.width) * 0 )
            hx = int(ccx - (tx0 + tx1) / 2 * hsx)
            hy = int(ear - 0.73 * ht.height * hsy)
        else:
            ay, wf, tw, dp = HATS.get(hat[4:], (.8, .5, 1.0, .2))
            if ay is None:   # the hat's own bottom edge meets the head
                ay = ty1 / ht.height
            if hair:
                tw *= 1.10
            hs = sw * tw / (wf * ht.width)
            ht2 = ht.resize((int(ht.width * hs), int(ht.height * hs)), Image.LANCZOS)
            hx = int(ccx - (HAT_CX[hat[4:]] * ht.width if hat[4:] in HAT_CX else (tx0 + tx1) / 2) * hs)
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












