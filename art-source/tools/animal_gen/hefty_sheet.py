"""Test sheet of the hefty outfits -> art-source/_hefty_test.png and _hefty_test_small.png"""
import sys, os
from PIL import Image, ImageDraw
sys.path.insert(0, "D:/ProjectStripperGame/art-source/tools")
import compose_avatar as c
HERE = os.path.dirname(os.path.abspath(__file__))
COMBOS = [
    ("outfit_sequin_mini_heavyf", "head_pig", None, "tail_pig_big"),
    ("outfit_latex_dress_heavyf", "head_pig", None, "tail_pig_big"),
    ("outfit_lace_lingerie_heavyf", "head_pig", None, "tail_pig_big"),
    ("outfit_corset_boots_heavyf", "head_pig", "acc_collar_spiked", "tail_pig_big"),
    ("outfit_bunny_suit_heavyf", "head_pig", "hat_bunny_ears", "tail_pig_big"),
    ("outfit_sheer_robe_heavyf", "head_pig", None, "tail_pig_big"),
    ("outfit_slit_gown_heavyf", "head_pig", None, "tail_pig_big"),
    ("outfit_harness_heavym", "head_pig", "acc_collar_leather", "tail_pig_big"),
    ("outfit_vest_jeans_heavym", "head_pig", None, "tail_pig_big"),
    ("outfit_latex_shorts_heavym", "head_pig", None, "tail_pig_big"),
    ("outfit_silk_shirt_heavym", "head_pig", None, "tail_pig_big"),
    ("outfit_pimp_suit_heavym", "head_pig", None, "tail_pig_big"),
    ("outfit_singlet_heavym", "head_pig", None, "tail_pig_big"),
    ("outfit_harness_bear", "head_bear", None, "tail_bear"),
    ("outfit_flannel_bear", "head_bear", None, "tail_bear"),
    ("outfit_chaps_bear", "head_bear", None, "tail_bear"),
    ("outfit_tux_bear", "head_bear", None, "tail_bear"),
    ("outfit_gown_bear", "head_bear", None, "tail_bear"),
    ("outfit_corset_bear", "head_bear", None, "tail_bear"),
    ("outfit_tux_bear", "head_gorilla", None, None),
    ("outfit_lace_lingerie_heavyf", "head_cat_white", None, "tail_cat"),
    ("outfit_slit_gown_heavyf", "head_fox_red", None, "tail_fox"),
    ("outfit_vest_jeans_heavym", "head_wolf", None, "tail_wolf"),
    ("outfit_singlet_heavym", "head_raccoon", None, "tail_raccoon"),
]
W, H, cols = 300, 525, 6
COMBOS = [x for x in COMBOS if os.path.exists(f"{c.ART}/{x[0]}.png")]
rows = (len(COMBOS) + cols - 1) // cols
sheet = Image.new("RGB", (W * cols, (H + 34) * rows), (40, 22, 48)); d = ImageDraw.Draw(sheet)
for i, (o, h, hat, tail) in enumerate(COMBOS):
    tmp = os.path.join(HERE, "_ts.png")
    c.compose(o, h, None, hat, dest=tmp, tail=tail)
    im = Image.open(tmp).convert("RGB").resize((W, int(W * 1448 / 832)), Image.LANCZOS)
    x, y = (i % cols) * W, (i // cols) * (H + 34)
    sheet.paste(im, (x, y + 34))
    d.text((x + 4, y + 3), f"{h[5:]} / {o[7:]}", fill="white"); d.text((x + 4, y + 17), f"{hat or ''} {tail or ''}", fill=(220, 200, 230))
sheet.save(f"{c.ART}/_hefty_test.png")
k = min(1, 2000 / sheet.width)
sheet.resize((int(sheet.width * k), int(sheet.height * k)), Image.LANCZOS).save(f"{c.ART}/_hefty_test_small.png")
print(sheet.size)
