"""Outfit generation on the fixed ball-head canvas. usage: python og.py <job> [n=2] [d=0.9]"""
import sys, os, random, json
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import gen
ART = "D:/ProjectStripperGame/art-source"
OUT = os.path.join(HERE, "out"); os.makedirs(OUT, exist_ok=True)
CX, CY, R = 414, 263, 179

STYLE = ("Flat 2D hand-painted illustration, not a 3D render. Stylized cartoon art of a fully clothed ADULT character in a cozy hand-painted storybook style: soft gouache texture, "
         "warm lamplight shading, thin dark-brown outlines, rich muted colours. Super-deformed proportions like a collectible vinyl "
         "figure of a grown-up: about 2.5 heads tall, oversized head, compact adult torso with a defined waist and shoulders, short "
         "sturdy legs. Front view, standing straight, arms relaxed slightly away from the body, feet together. Centered, filling 90% "
         "of the image height. Flat pure bright green (#00FF00) background, no gradient, no ground shadow, no text, no border. ")
BUILD = {
    "glam": "A grown-up woman's figure with a defined waist, full bust and curvy hips, clearly an adult. ",
    "heavy": "A grown-up figure with a heavy, very wide body: a big round belly, broad soft hips, thick arms and thick short legs, clearly a large adult. ",
    "heavyf": "A grown-up woman's figure that is very fat and plus-size: a big round belly, very wide hips, thick heavy thighs, thick soft arms and a full heavy bust, clearly a large mature adult woman. ",
    "heavym": "A grown-up man's figure that is very fat and heavy: a huge round beer belly, broad shoulders, thick heavy arms and thick legs, clearly a large mature adult man. ",
    "bear": "A grown-up figure that is enormous, tall and hefty like a big burly bear: massive broad shoulders, a huge round heavy gut, very thick arms and thick tree-trunk legs, clearly a huge mature adult. ",
    "big": "A grown-up man's figure that is very broad and muscular like a bodybuilder: huge shoulders, a wide barrel chest, thick muscular arms, a thick waist and sturdy legs, clearly a large adult. ",
}
TAIL = (" Keep the plain grey ball head and the short white mitten gloves. Any bare skin is painted in a plain light peach skin tone. "
        "Fully clothed: the chest, hips and groin are covered by opaque clothing. Clean image with no signature, no watermark, no lettering. "
        "The head is a plain smooth featureless light-grey ball with no face: no eyes, no nose, no mouth.")

# name: (build, init outfit, clothes)
JOBS = {
    "harness_leather": ("glam", "corset_leather", "a black leather strappy chest harness with silver rings worn over a black leather bandeau top that fully covers the bust, high-waisted tight black leather trousers and black ankle boots"),
    "leather_vest": ("glam", "corset_leather", "a fitted black leather vest buttoned up to the chest with silver buttons and nothing else on top, bare arms, tight black leather trousers with a studded belt and black boots"),
    "latex_catsuit": ("glam", "corset_leather", "a glossy black latex catsuit covering the whole body from the neck to the ankles, with long sleeves, a high collar, a silver front zip, a wide black belt with a silver buckle, and glossy black thigh-high high-heeled boots over it"),
    "corset_boots": ("glam", "corset_leather", "a black leather corset with lacing and a sweetheart neckline that fully covers the bust, a short black leather skirt, opaque black tights and glossy black thigh-high high-heeled boots"),
    "bunny_suit": ("glam", "bodycon", "a classic black satin strapless bunny-suit leotard with a white wing collar and black bow tie, white wrist cuffs, opaque black tights and black high heels"),
    "lace_set": ("glam", "bodycon", "a matching black lace set: a lined opaque black lace bralette that fully covers the bust and high-waisted black lace shorts, black stockings held up by garter straps from a lace garter belt, and black high heels"),
    "fishnet_club": ("glam", "corset_leather", "a black fishnet long-sleeve crop top worn over an opaque black bandeau bra top, a shiny black vinyl mini skirt, fishnet tights over opaque black shorts and chunky black platform boots"),
    "pimp_suit": ("glam", "silk_shirt", "a flashy purple three-piece suit with wide lapels and flared trousers, a gold chain, a wide-collared pink shirt, a long white fur coat worn open over the shoulders, and pointed purple shoes"),
    # heavy build (pig characters)
    "corset_set_heavy": ("heavy", "corset_leather", "a black leather corset with lacing that covers the bust and belly, a black leather skirt to the knee, opaque black tights and black leather boots"),
    "harness_heavy": ("heavy", "silk_shirt", "a black leather chest harness of crossed straps over a tight black t-shirt, black leather trousers and black boots"),
    "pink_dress_heavy": ("heavy", "bodycon", "an elegant pink satin knee-length wrap dress with a V-neck and three-quarter sleeves, a pearl necklace, sheer nude tights and pink high-heeled pumps, like a grown woman at a cocktail party"),
    "green_suit_heavy": ("heavy", "silk_shirt", "a green three-piece suit with a waistcoat, a white shirt, a yellow tie and brown shoes"),
    # big build (gorilla characters)
    "harness_big": ("big", "silk_shirt", "a black leather chest harness of crossed straps over a bare muscular chest and stomach painted in light peach skin, tight black leather trousers and black boots"),
    "purple_suit_big": ("big", "silk_shirt", "a sharp purple double-breasted suit with wide shoulders, a black shirt, a gold tie and black shoes"),
    "fur_coat_big": ("big", "silk_shirt", "a huge shaggy fluffy brown faux-fur coat with long fluffy fur, worn open over a gold brocade waistcoat and white shirt, black trousers and black shoes"),
    # heavy female (pigs)
    "sequin_mini_heavyf": ("heavyf", "heavyf", "a tight sparkly gold sequin mini dress with thin straps and a modest neckline that covers the bust, ending mid-thigh, sheer black tights and gold high heels"),
    "latex_dress_heavyf": ("heavyf", "heavyf", "a tight glossy red latex dress with short sleeves and a neckline that covers the bust, ending at the knee, red high heels"),
    "lace_lingerie_heavyf": ("heavyf", "heavyf", "a black lace lingerie set: a lined opaque black lace bra that fully covers the bust, high-waisted opaque black lace briefs, a black lace garter belt with garter straps holding up sheer black stockings, and black high heels"),
    "corset_boots_heavyf": ("heavyf", "heavyf", "a black leather corset with lacing that covers the bust and belly, black leather harness straps across the shoulders and upper chest, a short black leather skirt, and glossy black thigh-high high-heeled boots"),
    "bunny_suit_heavyf": ("heavyf", "heavyf", "a classic black satin strapless bunny-suit leotard that covers the bust and belly, a white wing collar with a black bow tie, white wrist cuffs, black fishnet tights over the legs, and black high heels"),
    "sheer_robe_heavyf": ("heavyf", "heavyf", "a long sheer pink chiffon robe with feather trim worn open over an opaque pink satin bralette that fully covers the bust and high-waisted opaque pink satin briefs, and pink high-heeled slippers"),
    "slit_gown_heavyf": ("heavyf", "heavyf", "a floor-length deep royal-blue satin evening gown with a high slit up one thigh, a neckline that covers the bust, a sparkly necklace, and gold high heels"),
    # heavy male (pigs)
    "harness_heavym": ("heavym", "heavym", "a black leather chest harness of crossed straps with silver rings over a bare round belly and chest painted in light peach skin, tight black leather trousers, black leather wrist cuffs and black boots"),
    "vest_jeans_heavym": ("heavym", "heavym", "a black leather biker vest worn open over a bare round belly and chest painted in light peach skin, blue jeans with a big silver belt buckle, and brown boots"),
    "latex_shorts_heavym": ("heavym", "heavym", "shiny black latex shorts to mid-thigh, red braces over a bare round belly and chest painted in light peach skin, and tall black lace-up boots"),
    "silk_shirt_heavym": ("heavym", "heavym", "a shiny red silk shirt unbuttoned and open over a bare round belly and chest painted in light peach skin, a thick gold chain necklace, tight black trousers and black shoes"),
    "pimp_suit_heavym": ("heavym", "heavym", "a flashy purple suit with wide lapels and flared trousers, a wide-collared pink shirt, a gold chain, a long white fur coat worn open over the shoulders, and pointed purple shoes"),
    "singlet_heavym": ("heavym", "heavym", "a tight red wrestling singlet that covers the belly and chest with wide shoulder straps, bare thick arms painted in light peach skin, and red wrestling boots"),
    # large bear build
    "harness_bear": ("bear", "bear", "a black leather chest harness of crossed straps with silver rings over a bare round hairy belly and chest painted in light peach skin, tight black leather trousers and black boots"),
    "flannel_bear": ("bear", "bear", "a red and black plaid flannel shirt unbuttoned and open over a white tank top, blue jeans with a leather belt, and brown work boots"),
    "chaps_bear": ("bear", "bear", "a black leather vest worn open over a bare round belly and chest painted in light peach skin, blue jeans, and over the jeans a pair of black leather cowboy chaps: wide black leather leg panels with silver studs and fringe covering the front of both legs from the belt to the boots, so the jeans show only at the crotch, a studded belt and black boots"),
    "tux_bear": ("bear", "bear", "a classic black tuxedo with satin lapels, a white dress shirt, a black bow tie, a black cummerbund, black trousers and shiny black shoes"),
    "gown_bear": ("bear", "bear", "a tight deep purple velvet evening gown with a long skirt that flares out at the bottom and reaches the floor, hiding the legs completely like a mermaid gown, a neckline that covers the bust, sparkly sequins along the hem, and a sparkly necklace; a large curvy adult woman's figure with a full bust and wide hips. No trousers, no separate legs visible"),
    "corset_bear": ("bear", "bear", "a black leather corset with lacing that covers the bust and belly, a short black leather skirt, opaque black tights and glossy black thigh-high high-heeled boots; a large curvy adult woman's figure with a full bust and wide hips"),
}

def make_mask(top=436, widen=0, path=None, init=None):
    from scipy import ndimage as ndi
    a = np.asarray(Image.open(init).convert("RGB")).astype(int)
    g = (a[:, :, 1] > 140) & (a[:, :, 1] > a[:, :, 0] + 50) & (a[:, :, 1] > a[:, :, 2] + 50)
    body = ndi.binary_dilation(~g, iterations=widen)
    yy, xx = np.mgrid[0:1248, 0:832]
    body &= (yy >= top) & ((xx - CX) ** 2 + (yy - CY) ** 2 > (R + 3) ** 2)
    m = Image.fromarray((body * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(4))
    m.save(path); return path

def fix_ball(raw, init, dest, plate_y=6):
    """paste the exact ball disc back from the init so every file has the same circle"""
    a = np.asarray(Image.open(raw).convert("RGB")).copy()
    b = np.asarray(Image.open(init).convert("RGB"))
    yy, xx = np.mgrid[0:1248, 0:832]
    disc = (xx - CX) ** 2 + (yy - CY) ** 2 <= (R + 2) ** 2
    ai = a.astype(int); sat = ai.max(2) - ai.min(2); lum = ai.mean(2)
    # grey "plate" Flux sometimes grows out of the ball bottom: clear grey pixels beside/below the ball rim
    plate = ~disc & (yy < CY + R + plate_y) & (yy > CY) & (sat < 30) & (lum > 110) & ((xx - CX) ** 2 + (yy - CY) ** 2 < (R + 70) ** 2)
    a[plate] = (0, 255, 0)
    a[disc] = b[disc]
    g = (a[:, :, 1].astype(int) > 120) & (a[:, :, 1].astype(int) > a[:, :, 0].astype(int) + 45) & (a[:, :, 1].astype(int) > a[:, :, 2].astype(int) + 45)
    a[g] = (0, 255, 0)
    a[:CY] = np.where(disc[:CY, :, None], a[:CY], np.array([0, 255, 0], np.uint8))  # clean green above
    Image.fromarray(a).save(dest)

def run(name, n=2, d=0.9, extra="", init=None, top=436, widen=None):
    build, base, clothes = JOBS[name]
    init = init or (os.path.join(HERE, f"init_{base}.png") if build in ("heavyf", "heavym", "bear") else
                    os.path.join(HERE, f"init_{build}_{base}.png") if build != "glam" else f"{ART}/outfit_{base}.png")
    prompt = STYLE + BUILD[build] + "Dress the body in " + clothes + "." + extra + TAIL
    widen = widen or {"glam": 45, "heavy": 60, "big": 60, "heavyf": 70, "heavym": 70, "bear": 75}[build]
    mpath = make_mask(top, widen, path=os.path.join(HERE, f"mask_{name}.png"), init=init)
    up_i = gen.upload(init); up_m = gen.upload(mpath)
    res = []
    for i in range(n):
        seed = random.randint(1, 2**31)
        outs = gen.run(gen.workflow(prompt, 832, 1248, seed, f"stage2/{name}", up_i, d, mask=up_m))
        raw = os.path.join(OUT, f"{name}__{seed}_raw.png"); gen.fetch(outs[0], raw)
        dest = os.path.join(OUT, f"{name}__{seed}.png"); fix_ball(raw, init, dest)
        print(dest, flush=True); res.append(dest)
    return res

if __name__ == "__main__":
    n, d, extra, init, names = 2, 0.9, "", None, []
    W_ = None
    for a in sys.argv[1:]:
        if a.startswith("n="): n = int(a[2:])
        elif a.startswith("d="): d = float(a[2:])
        elif a.startswith("x="): extra = " " + a[2:]
        elif a.startswith("init="): init = a[5:]
        elif a.startswith("w="): W_ = int(a[2:])
        else: names.append(a)
    for nm in names:
        try: run(nm, n, d, extra, init, widen=W_)
        except Exception as e: print("FAIL", nm, e, flush=True)
