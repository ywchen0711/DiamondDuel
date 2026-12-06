# Contact sheet of every screenshot in shots/ (shots/contact_sheet.jpg).   python tools/contact.py
import os, sys
from PIL import Image, ImageDraw
d = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'shots')
names = sorted(f for f in os.listdir(d) if f.endswith('.png') and f[:2].isdigit())
W, H, cols = 480, 270, 3
rows = (len(names) + cols - 1) // cols
sheet = Image.new('RGB', (cols * W, rows * (H + 22)), '#10161f')
dr = ImageDraw.Draw(sheet)
for i, n in enumerate(names):
    im = Image.open(os.path.join(d, n)).convert('RGB')
    im.thumbnail((W, H), Image.LANCZOS)
    x, y = (i % cols) * W, (i // cols) * (H + 22)
    sheet.paste(im, (x + (W - im.width) // 2, y + 22 + (H - im.height) // 2))
    dr.text((x + 6, y + 5), n[:-4], fill='#e8edf2')
sheet.save(os.path.join(d, 'contact_sheet.jpg'), quality=86)
print('wrote shots/contact_sheet.jpg with', len(names), 'shots')
