# Lays the title over shots/thumb_raw.png and writes thumb.jpg (1280x720).   python tools/thumb.py
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
im = Image.open(os.path.join(ROOT, 'shots', 'thumb_raw.png')).convert('RGB').resize((1280, 720))
ov = Image.new('RGBA', im.size, (0, 0, 0, 0)); d = ImageDraw.Draw(ov)
for y in range(200):
    d.line([(0, y), (1280, y)], fill=(8, 14, 26, int(190 * (1 - y / 200))))
zh = ImageFont.truetype('C:/Windows/Fonts/msjhbd.ttc', 86)
en = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 34)
sh = Image.new('RGBA', im.size, (0, 0, 0, 0)); ds = ImageDraw.Draw(sh)
ds.text((1244, 28), '鑽石對決', anchor='ra', font=zh, fill=(0, 0, 0, 200)); ds.text((1240, 134), 'D I A M O N D   D U E L', anchor='ra', font=en, fill=(0, 0, 0, 200))
sh = sh.filter(ImageFilter.GaussianBlur(3))
out = Image.alpha_composite(Image.alpha_composite(im.convert('RGBA'), ov), sh)
d = ImageDraw.Draw(out)
d.text((1240, 24), '鑽石對決', anchor='ra', font=zh, fill=(255, 240, 200, 255))
d.text((1236, 130), 'D I A M O N D   D U E L', anchor='ra', font=en, fill=(242, 194, 48, 255))
out.convert('RGB').save(os.path.join(ROOT, 'thumb.jpg'), quality=88)
print('thumb.jpg', out.size)
