# Lays the title over shots/thumb_raw.png and writes thumb.jpg (960x540).   python tools/thumb.py
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
im = Image.open(os.path.join(ROOT, 'shots', 'thumb_raw.png')).convert('RGB').resize((960, 540))
ov = Image.new('RGBA', im.size, (0, 0, 0, 0)); d = ImageDraw.Draw(ov)
for y in range(150):
    d.line([(0, y), (960, y)], fill=(8, 14, 26, int(190 * (1 - y / 150))))
zh = ImageFont.truetype('C:/Windows/Fonts/msjhbd.ttc', 64)
en = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 26)
sh = Image.new('RGBA', im.size, (0, 0, 0, 0)); ds = ImageDraw.Draw(sh)
ds.text((34, 22), '鑽石對決', font=zh, fill=(0, 0, 0, 200)); ds.text((38, 100), 'DIAMOND DUEL', font=en, fill=(0, 0, 0, 200))
sh = sh.filter(ImageFilter.GaussianBlur(3))
out = Image.alpha_composite(Image.alpha_composite(im.convert('RGBA'), ov), sh)
d = ImageDraw.Draw(out)
d.text((30, 18), '鑽石對決', font=zh, fill=(255, 240, 200, 255))
d.text((34, 96), 'D I A M O N D   D U E L', font=en, fill=(242, 194, 48, 255))
out.convert('RGB').save(os.path.join(ROOT, 'thumb.jpg'), quality=88)
print('thumb.jpg', out.size)
