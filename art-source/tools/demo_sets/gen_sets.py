"""
Demo performer photo sets for the card game and stage show, made with the local ComfyUI (Flux).
Painted pin-up illustrations of invented adults, clothed to lingerie/swimwear level only: no nudity.
Every image gets an "AI-generated demo" strip so nobody mistakes it for a real performer.
Run: D:\ComfyUI\python_embeded\python.exe gen_sets.py [Name ...]
Output: art-source/demo_sets/<Name>/t<tier>.jpg and t<tier>_x.jpg (the tier's extra photo).
The game picks up new or changed folders by itself (server/demoSets.ts): no code edit or seed run needed.
Optional: add division="women" or division="men" to an entry to put the performer in that voting division.
"""
import os, sys, json
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "animal_gen"))
from gen import workflow, run, fetch
from PIL import Image, ImageDraw, ImageFont

OUT = "D:/ProjectStripperGame/art-source/demo_sets"
STYLE = ("Glamorous painted pin-up illustration, rich digital oil painting with visible brushwork, warm nightclub stage lighting, "
         "velvet curtain background, full figure from head to knees, tasteful and classy, not a photograph. ")
ADULT = " Clearly a mature adult with a grown-up face and adult proportions."
SETS = {
    "Ruby": dict(seed=41017, who="A confident curvy woman in her late thirties with long wavy auburn red hair, bold red lipstick, laugh lines and a knowing smile", tiers=[
        "wearing a floor-length red sequin evening gown with a white faux-fur stole around her shoulders and long satin gloves",
        "wearing a floor-length red sequin evening gown, bare shoulders, one strap slipping off her shoulder, gloves off",
        "wearing a short red satin cocktail slip dress with thin straps and high heels",
        "wearing a red satin dressing robe hanging open over a red lace bra and matching high-waisted briefs",
        "wearing a red lace lingerie set, bra and high-waisted briefs with a garter belt and sheer black stockings, fully covered",
    ]),
    "Jade": dict(seed=52023, who="An elegant athletic woman in her mid-thirties with a sleek black bob haircut, sharp cheekbones and a sly half-smile", tiers=[
        "wearing a tailored emerald green trouser suit with a buttoned blazer and a black silk blouse",
        "wearing emerald green suit trousers and a black silk camisole, the blazer slung over one shoulder",
        "wearing a short emerald green satin slip dress with lace trim",
        "wearing an emerald green lace bralette and matching high-waisted briefs under a sheer black robe, fully covered",
    ]),
    "Sky": dict(seed=63029, who="A broad-shouldered muscular man in his late thirties with short dark hair greying at the temples, a trimmed stubble beard and a relaxed grin", tiers=[
        "wearing a sharp navy blue three-piece suit with a loosened tie",
        "wearing navy suit trousers and a white dress shirt unbuttoned to the waist showing his chest, tie hanging loose around his neck",
        "shirtless with a hairy chest, wearing snug navy blue boxer briefs and an undone bow tie around his neck, fully covered below the waist",
    ]),
    "Opal": dict(seed=74031, who="A fat plus-size woman in her early forties with a big round belly, wide hips, thick arms and a full round face, platinum blonde victory-roll curls, a beauty mark and a huge warm laugh", tiers=[
        "wearing a violet purple velvet wrap evening gown with long sleeves and a feather boa",
        "wearing a violet purple velvet evening gown slipping off both shoulders, feather boa trailing from one hand",
        "wearing a short violet satin babydoll slip with lace trim over her big soft belly",
        "wearing a violet lace plus-size lingerie set, full-coverage bra and high-waisted briefs with a sheer open robe, fully covered",
    ]),
    "Coral": dict(seed=85037, who="A tall slim Black woman in her early thirties with a big natural afro, gold hoop earrings, glowing dark brown skin and a dazzling confident smile", tiers=[
        "wearing a gold sequin halter jumpsuit with wide flared legs and a short white jacket",
        "wearing a gold sequin halter jumpsuit, jacket off, bare shoulders and arms",
        "wearing a short gold fringe flapper dress with thin straps",
        "wearing a gold satin bralette and matching high-waisted shorts with a long sheer gold robe, fully covered",
    ]),
    "Ivy": dict(seed=96043, who="A petite tattooed woman in her late twenties with a shaggy pastel pink bob, a nose ring, flower tattoos down both arms and a mischievous smirk", tiers=[
        "wearing a black leather biker jacket over a band t-shirt, a tartan mini skirt, fishnet tights and chunky boots",
        "wearing a cropped black tank top, a tartan mini skirt and fishnet tights, the leather jacket hanging off one arm",
        "wearing a black cropped tank top and black high-waisted shorts with fishnet tights",
        "wearing a black lace bralette and black high-waisted briefs with suspender straps and thigh-high socks, fully covered",
    ]),
    "Bruno": dict(seed=17047, who="A fat heavyset man in his mid-forties with a very big round belly, thick arms, a full dark beard, a bald head and a jolly booming grin", tiers=[
        "wearing a burgundy velvet smoking jacket over a black shirt and black trousers, holding a cigar",
        "wearing black trousers with red braces over a white vest undershirt stretched over his big belly, smoking jacket over one shoulder",
        "shirtless with a big round hairy belly and hairy chest, wearing black trousers with red braces hanging down at his sides",
        "shirtless with a big round hairy belly, a tall man of normal height with long legs, wearing roomy burgundy satin boxer shorts and sock garters, fully covered below the waist",
    ]),
    "Dante": dict(seed=28051, who="A lean Latino man in his early thirties with slicked-back black hair, a thin moustache, olive skin and a smouldering look", tiers=[
        "wearing a white tuxedo jacket with a black bow tie, black trousers and a red rose in the lapel",
        "wearing a white dress shirt open at the collar with rolled sleeves and black trousers, bow tie undone",
        "shirtless with a lean toned chest, wearing black tuxedo trousers and an undone bow tie around his neck",
        "shirtless, wearing snug black boxer briefs and an undone bow tie around his neck, fully covered below the waist",
    ]),
    "Finn": dict(seed=39059, who="A stocky ginger man in his mid-thirties with a thick red beard, freckles, a hairy chest, an average dad-bod build and a cheeky wink", tiers=[
        "dressed as a lumberjack in a red plaid flannel shirt buttoned all the way up to the collar, braces, jeans and work boots, a wool beanie on his head",
        "wearing a red plaid flannel shirt hanging fully open over his bare chest, jeans and a wool beanie",
        "shirtless with a hairy chest, wearing jeans with braces hanging down and a wool beanie",
        "shirtless with a hairy chest, a tall man of normal height with long legs, wearing green tartan boxer shorts, thick wool socks and a wool beanie, fully covered below the waist",
    ]),
}
POSES = ["standing with one hand on the hip, facing the viewer", "glancing back over one shoulder in a playful pose, turned three-quarters away"]

def stamp(src, dest):
    im = Image.open(src).convert("RGB")
    w, h = im.size
    d = ImageDraw.Draw(im, "RGBA")
    bar = int(h * 0.045)
    d.rectangle([0, h - bar, w, h], fill=(0, 0, 0, 170))
    try: font = ImageFont.truetype("arialbd.ttf", int(bar * 0.55))
    except OSError: font = ImageFont.load_default()
    text = "AI-GENERATED DEMO · NOT A REAL PERSON"
    tw = d.textlength(text, font=font)
    d.text(((w - tw) / 2, h - bar + bar * 0.2), text, fill=(255, 255, 255, 235), font=font)
    im.save(dest, quality=88)

for name in (sys.argv[1:] or SETS):
    s = SETS[name]
    os.makedirs(f"{OUT}/{name}", exist_ok=True)
    if s.get("division"): json.dump({"division": s["division"]}, open(f"{OUT}/{name}/set.json", "w"))
    for i, outfit in enumerate(s["tiers"], 1):
        for x, pose in enumerate(POSES if i <= 2 else POSES[:1]):
            dest = f"{OUT}/{name}/t{i}{'_x' if x else ''}.jpg"
            if os.path.exists(dest) and not os.environ.get("REDO"): continue
            prompt = f"{STYLE}{s['who']}, {outfit}, {pose}.{ADULT}"
            g = workflow(prompt, 768, 1024, s["seed"] + x * 7 + int(os.environ.get("SEEDADD", "0")), f"demo_{name}_{i}_{x}")
            outs = run(g)
            tmp = dest.replace(".jpg", "_raw.png")
            fetch(outs[0], tmp)
            stamp(tmp, dest)
            os.remove(tmp)
            print("done", dest, flush=True)
