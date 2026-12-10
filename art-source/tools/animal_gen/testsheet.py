import sys, os
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, "D:/ProjectStripperGame/art-source/tools")
import compose_avatar as c
HERE = os.path.dirname(os.path.abspath(__file__))
OUTP = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "_animal_test.png")
# (outfit, head, hat/acc layers, tail)
COMBOS = [
    ("outfit_bunny_suit", "head_bunny", "acc_collar_leather", "tail_bunny"),
    ("outfit_fishnet_club", "head_cat", "acc_collar_spiked", "tail_cat"),
    ("outfit_corset_boots", "head_fox", None, "tail_fox"),
    ("outfit_corset_set_heavy", "head_pig", None, "tail_pig"),
    ("outfit_harness_big", "head_gorilla", None, None),
    ("outfit_latex_catsuit", "head_wolf", None, "tail_wolf"),
    ("outfit_leather_vest", "head_raccoon", None, "tail_raccoon"),
    ("outfit_pimp_suit", "head_monkey", None, "tail_monkey"),
    ("outfit_green_suit_heavy", "head_pig", None, "tail_pig"),
    ("outfit_purple_suit_big", "head_gorilla", None, None),
    ("outfit_lace_set", "head_cat_white", "hat_bunny_ears", "tail_cat"),
    ("outfit_bunny_suit", "head_human_dark_female", "hat_bunny_ears+acc_collar_leather", None),
    ("outfit_harness_leather", "head_fox_red", "acc_hood_mask", "tail_fox"),
    ("outfit_pink_dress_heavy", "head_pig", None, "tail_pig"),
    ("outfit_fur_coat_big", "head_gorilla", None, None),
    ("outfit_harness_heavy", "head_pig", "acc_collar_spiked", "tail_pig"),
    ("outfit_fishnet_club", "head_human_medium_female", "acc_collar_spiked", "tail_mouse"),
    ("outfit_latex_catsuit", "head_human_light_male", "acc_hood_mask", None),
]
W, H = 300, 525
cols = 6
rows = (len(COMBOS) + cols - 1) // cols
sheet = Image.new("RGB", (W * cols, (H + 34) * rows), (40, 22, 48))
d = ImageDraw.Draw(sheet)
for i, (o, h, hat, tail) in enumerate(COMBOS):
    if not os.path.exists(f"{c.ART}/{o}.png"):
        continue
    tmp = os.path.join(HERE, "_ts.png")
    c.compose(o, h, None, hat, dest=tmp, tail=tail)
    im = Image.open(tmp).convert("RGB").resize((W, int(W * 1448 / 832)), Image.LANCZOS)
    x, y = (i % cols) * W, (i // cols) * (H + 34)
    sheet.paste(im, (x, y + 34))
    d.text((x + 4, y + 3), f"{h[5:]} / {o[7:]}", fill="white")
    d.text((x + 4, y + 17), f"{hat or ''} {tail or ''}", fill=(220, 200, 230))
sheet.save(OUTP)
print(OUTP)
