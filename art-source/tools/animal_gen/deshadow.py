"""greenish ground shadows under the feet -> pure green (only greenish pixels joined to the background, below y=1080)"""
import sys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
for p in sys.argv[1:]:
    a = np.asarray(Image.open(p).convert("RGB")).copy(); ai = a.astype(int)
    r, g, b = ai[..., 0], ai[..., 1], ai[..., 2]
    pure = (g > 140) & (g > r + 50) & (g > b + 50)
    gr = (g > r + 12) & (g > b + 12)
    lab, n = ndi.label(gr | pure)
    bg = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    m = np.isin(lab, list(bg)) & ~pure
    m[:int(__import__("os").environ.get("YCUT", "1080"))] = False
    a[m] = (0, 255, 0)
    Image.fromarray(a).save(p); print(p, int(m.sum()))
