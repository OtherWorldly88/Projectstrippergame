import sys
from PIL import Image, ImageDraw
fs = sys.argv[2:]; W, H = 300, 450
s = Image.new("RGB", (W * min(len(fs), 6), (H + 16) * ((len(fs) + 5) // 6)), (30, 30, 30)); d = ImageDraw.Draw(s)
for i, f in enumerate(fs):
    x, y = (i % 6) * W, (i // 6) * (H + 16)
    s.paste(Image.open(f).convert("RGB").resize((W, H)), (x, y + 16)); d.text((x + 3, y + 2), f.split("/")[-1][:46], fill="white")
s.save(sys.argv[1])
