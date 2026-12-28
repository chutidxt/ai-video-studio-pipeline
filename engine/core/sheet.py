import glob
import os
import sys
from PIL import Image, ImageDraw

src, dst = sys.argv[1], sys.argv[2]
cols = int(sys.argv[3]) if len(sys.argv) > 3 else 6
fs = sorted(glob.glob(os.path.join(src, "*.jpg")))
if not fs:
    raise SystemExit("No stills found in " + src)
im0 = Image.open(fs[0])
ratio = im0.height / im0.width
w = 270
h = int(w * ratio)
rows = (len(fs) + cols - 1) // cols
S = Image.new("RGB", (cols * w, rows * (h + 24)), "#111318")
d = ImageDraw.Draw(S)
for i, f in enumerate(fs):
    im = Image.open(f).resize((w, h), Image.Resampling.LANCZOS)
    x, y = (i % cols) * w, (i // cols) * (h + 24)
    S.paste(im, (x, y + 24))
    d.text((x + 8, y + 5), os.path.basename(f), fill="white")
os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
S.save(dst, quality=90)
print("SHEET OK:", dst)
