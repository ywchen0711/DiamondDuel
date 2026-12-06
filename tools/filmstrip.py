# Lays out the frames written by tools/filmstrip.mjs: shots/filmstrip_pitch.png and shots/filmstrip_swing.png, one row per
# view (right-handed side and behind, then left-handed), frames left to right.       python tools/filmstrip.py
import os, glob
from PIL import Image, ImageDraw
d = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'shots')
for clip, rows in [('pitch', ['pitchR_side', 'pitchR_behind', 'pitchL_side', 'pitchL_behind']), ('swing', ['swingR_front', 'swingR_behind', 'swingL_front', 'swingL_behind']), ('check', ['check', 'bunt'])]:
    grid = [sorted(glob.glob(os.path.join(d, 'film', r + '_*.png'))) for r in rows]
    if not all(grid): continue
    s = 0.5
    w, h = Image.open(grid[0][0]).size; w, h = int(w * s), int(h * s)
    n = max(len(g) for g in grid)
    sheet = Image.new('RGB', (n * w, len(rows) * (h + 18)), '#10161f'); dr = ImageDraw.Draw(sheet)
    for ri, g in enumerate(grid):
        for ci, f in enumerate(g):
            im = Image.open(f).convert('RGB').resize((w, h), Image.LANCZOS)
            sheet.paste(im, (ci * w, ri * (h + 18) + 18))
        dr.text((6, ri * (h + 18) + 3), rows[ri], fill='#e8edf2')
    out = os.path.join(d, 'filmstrip_' + clip + '.png'); sheet.save(out); print('wrote', out)
