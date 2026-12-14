# v9 marker family: one construction for every map marker (soft contact shadow, hairline graphite rim,
# warm-white or frosted face, hairline glyph). Drawn as vectors at 8x and downsampled to 1x/2x/3x.
# The meet-up pin comes from the Blender render (blender_assets.py).
import os, sys, math
from PIL import Image, ImageDraw, ImageFilter
OUT = sys.argv[1] if len(sys.argv) > 1 else 'public/markers'
SRC = sys.argv[2] if len(sys.argv) > 2 else '/workspace/bogus-v4-work/v9design'
os.makedirs(OUT, exist_ok=True)
SS = 8
INK = (23, 28, 38, 255)
WARM = (248, 245, 238, 255)
GRAPHITE = (28, 33, 43, 235)
ICE = (110, 196, 246, 255)

def canvas(w, h):
    im = Image.new('RGBA', (w * SS, h * SS), (0, 0, 0, 0)); return im, ImageDraw.Draw(im)

def shadow(im, mask, dy, blur, alpha):
    sh = Image.new('RGBA', im.size, (0, 0, 0, 0))
    col = Image.new('RGBA', im.size, (4, 6, 10, alpha))
    sh.paste(col, (0, int(dy * SS)), mask)
    sh = sh.filter(ImageFilter.GaussianBlur(blur * SS))
    return Image.alpha_composite(sh, im)

def disc(d, cx, cy, r, fill, outline=None, ow=0):
    d.ellipse([(cx - r) * SS, (cy - r) * SS, (cx + r) * SS, (cy + r) * SS], fill=fill, outline=outline, width=int(ow * SS))

def disc_mask(size, cx, cy, r):
    m = Image.new('L', size, 0); ImageDraw.Draw(m).ellipse([(cx - r) * SS, (cy - r) * SS, (cx + r) * SS, (cy + r) * SS], fill=255); return m

def stroke(d, pts, w, col):
    d.line([(x * SS, y * SS) for x, y in pts], fill=col, width=int(w * SS), joint='curve')
    for x, y in (pts[0], pts[-1]):
        d.ellipse([(x - w / 2) * SS, (y - w / 2) * SS, (x + w / 2) * SS, (y + w / 2) * SS], fill=col)

def save(im, name, w, h):
    for k in (1, 2, 3):
        o = im.resize((w * k, h * k), Image.LANCZOS)
        o.save(os.path.join(OUT, f'{name}{"@" + str(k) + "x" if k > 1 else ""}.png'))

# ---- lodge: 26 px box, 18 px disc
def lodge():
    W = H = 26; cx = cy = 13; r = 9
    im, d = canvas(W, H)
    im = shadow(im, disc_mask(im.size, cx, cy, r), 1.2, 1.6, 120); d = ImageDraw.Draw(im)
    disc(d, cx, cy, r, WARM, (20, 24, 32, 150), 0.75)
    # roofline: gable + walls, hairline
    stroke(d, [(8.2, 13.6), (13, 9.2), (17.8, 13.6)], 1.35, INK)
    stroke(d, [(9.6, 13.2), (9.6, 17.2), (16.4, 17.2), (16.4, 13.2)], 1.35, INK)
    save(im, 'mk-lodge', W, H)

# ---- summit: 18 px triangle mark, warm white with graphite edge
def summit():
    W = H = 20; im, d = canvas(W, H)
    pts = [(10, 4.2), (16.6, 15.6), (3.4, 15.6)]
    m = Image.new('L', im.size, 0); ImageDraw.Draw(m).polygon([(x * SS, y * SS) for x, y in pts], fill=255)
    im = shadow(im, m, 1.0, 1.4, 140); d = ImageDraw.Draw(im)
    d.polygon([(x * SS, y * SS) for x, y in pts], fill=WARM, outline=(20, 24, 32, 170), width=int(0.8 * SS))
    save(im, 'mk-summit', W, H)

# ---- lift terminal: 16 px box, 10.5 px frosted graphite disc with warm-white ring; top gets an up-chevron
def terminal(top):
    W = H = 16; cx = cy = 8; r = 5.25
    im, d = canvas(W, H)
    im = shadow(im, disc_mask(im.size, cx, cy, r), 0.8, 1.2, 120); d = ImageDraw.Draw(im)
    disc(d, cx, cy, r, (26, 31, 41, 225))
    disc(d, cx, cy, r - 0.9, None, WARM, 1.1)
    if top: stroke(d, [(5.9, 9.0), (8, 6.8), (10.1, 9.0)], 1.1, WARM)
    else: disc(d, cx, cy, 1.35, WARM)
    save(im, 'mk-lift-top' if top else 'mk-lift-base', W, H)

# ---- route start / end: 22 px boxes
def route_start():
    W = H = 22; cx = cy = 11
    im, d = canvas(W, H)
    im = shadow(im, disc_mask(im.size, cx, cy, 7), 1.0, 1.4, 120); d = ImageDraw.Draw(im)
    disc(d, cx, cy, 7, WARM, (20, 24, 32, 160), 0.7)
    disc(d, cx, cy, 3.0, INK)
    save(im, 'mk-route-start', W, H)

def route_end():
    W = H = 26; cx = cy = 13
    im, d = canvas(W, H)
    glow = Image.new('RGBA', im.size, (0, 0, 0, 0)); gd = ImageDraw.Draw(glow)
    gd.ellipse([(cx - 11) * SS, (cy - 11) * SS, (cx + 11) * SS, (cy + 11) * SS], fill=(110, 196, 246, 90))
    im = Image.alpha_composite(im, glow.filter(ImageFilter.GaussianBlur(2.2 * SS)))
    im = shadow(im, disc_mask(im.size, cx, cy, 7.5), 1.0, 1.4, 120); d = ImageDraw.Draw(im)
    disc(d, cx, cy, 7.5, (255, 255, 255, 255))
    disc(d, cx, cy, 5.4, ICE)
    save(im, 'mk-route-end', W, H)

# ---- you-are-here: 22 px disc, ice blue with white ring (the cone and pulse stay in CSS)
def me():
    W = H = 24; cx = cy = 12
    im, d = canvas(W, H)
    glow = Image.new('RGBA', im.size, (0, 0, 0, 0)); gd = ImageDraw.Draw(glow)
    gd.ellipse([(cx - 11) * SS, (cy - 11) * SS, (cx + 11) * SS, (cy + 11) * SS], fill=(10, 132, 255, 80))
    im = Image.alpha_composite(im, glow.filter(ImageFilter.GaussianBlur(2.0 * SS)))
    im = shadow(im, disc_mask(im.size, cx, cy, 8), 1.0, 1.4, 120); d = ImageDraw.Draw(im)
    disc(d, cx, cy, 8, (255, 255, 255, 255))
    disc(d, cx, cy, 5.8, (10, 132, 255, 255))
    save(im, 'mk-me', W, H)

# ---- meet-up pin: Blender render -> trim, add soft contact shadow, export 1x/2x/3x (display 34x44)
def pin():
    src = Image.open(os.path.join(SRC, 'meetup-pin-3x.png')).convert('RGBA')
    bb = src.getbbox(); src = src.crop(bb)
    H3 = 44 * 3; W3 = int(round(src.width * H3 / src.height))
    p3 = src.resize((W3, H3), Image.LANCZOS)
    CW, CH = W3 + 36, H3 + 24
    base = Image.new('RGBA', (CW, CH), (0, 0, 0, 0))
    sh = Image.new('RGBA', (CW, CH), (0, 0, 0, 0))
    ImageDraw.Draw(sh).ellipse([CW / 2 - 22, CH - 22, CW / 2 + 22, CH - 8], fill=(4, 6, 10, 120))
    sh = sh.filter(ImageFilter.GaussianBlur(5))
    base = Image.alpha_composite(base, sh)
    base.alpha_composite(p3, ((CW - W3) // 2, 6))
    for k in (1, 2, 3):
        base.resize((CW * k // 3, CH * k // 3), Image.LANCZOS).save(os.path.join(OUT, f'mk-meetup{"@" + str(k) + "x" if k > 1 else ""}.png'))
    print('pin box', CW / 3, CH / 3)

lodge(); summit(); terminal(True); terminal(False); route_start(); route_end(); me(); pin()
# frost grain for panels: neutral tile -> webp
g = Image.open(os.path.join(SRC, 'frost-grain.png')).convert('L')
g.save(os.path.join(OUT, 'frost-grain.png'), optimize=True)
print(sorted(os.listdir(OUT)))
