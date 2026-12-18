# Dec 18 2026: draws the tall Southern pine cut-out (art/trees/pine.webp) and a pine-straw-bed shrub variant — our own art, made in code.
# A loblolly pine: long straight reddish trunk with bark plates, a few dead branch stubs, a high ragged crown of needle tufts.
import cairocffi as cairo, random, math, sys
from PIL import Image
def pine(seed, W=200, H=600, out='pine.webp'):
    R = random.Random(seed); s = cairo.ImageSurface(cairo.FORMAT_ARGB32, W, H); c = cairo.Context(s)
    cx = W / 2 + R.uniform(-6, 6); top = H * 0.04; crown0 = H * R.uniform(0.40, 0.48)
    # trunk: tapered, slight lean
    lean = R.uniform(-8, 8)
    def tx(y): return cx + lean * (1 - y / H)
    def tw(y): return 4.5 + 7.5 * (y / H) ** 1.4
    c.move_to(tx(top) - 2, top)
    for y in range(int(top), H + 1, 8): c.line_to(tx(y) - tw(y), y)
    for y in range(H, int(top) - 1, -8): c.line_to(tx(y) + tw(y), y)
    c.close_path(); g = cairo.LinearGradient(cx - 12, 0, cx + 12, 0); g.add_color_stop_rgb(0, .17, .11, .08); g.add_color_stop_rgb(.45, .40, .27, .19); g.add_color_stop_rgb(1, .13, .09, .06); c.set_source(g); c.fill()
    # bark plates
    for i in range(260):
        y = R.uniform(crown0, H); w = tw(y); x = tx(y) + R.uniform(-w, w) * 0.85; c.set_source_rgba(.12, .07, .04, R.uniform(.25, .55)); c.set_line_width(R.uniform(.8, 1.6)); c.move_to(x, y); c.line_to(x + R.uniform(-1, 1), y + R.uniform(4, 11)); c.stroke()
    # dead branch stubs on the bare trunk
    for i in range(R.randint(3, 6)):
        y = R.uniform(crown0 + 20, H * 0.8); d = R.choice([-1, 1]); c.set_source_rgba(.25, .17, .11, .9); c.set_line_width(1.6); c.move_to(tx(y), y); c.line_to(tx(y) + d * R.uniform(8, 20), y - R.uniform(3, 10)); c.stroke()
    # crown: branches out to tufts
    tufts = []
    n = R.randint(16, 22)
    for i in range(n):
        t = i / (n - 1); y = top + 10 + t * (crown0 - top - 6) + R.uniform(-8, 8); span = (0.25 + 0.75 * math.sin(min(1, t * 1.25) * math.pi * 0.62)) * W * 0.47 * R.uniform(0.6, 1.05)
        d = 1 if i % 2 else -1; ex = tx(y) + d * span; ey = y - R.uniform(6, 24)
        c.set_source_rgba(.17, .11, .07, 1); c.set_line_width(1.6 - t * 0.4); c.move_to(tx(y), y + 6); c.curve_to(tx(y) + d * span * 0.4, y, ex - d * span * 0.2, ey + 4, ex, ey); c.stroke()
        tufts.append((ex, ey, 1.3 * R.uniform(14, 26) * (0.7 + 0.5 * (1 - abs(t - 0.45)))))
        tufts.append((tx(y) + d * span * R.uniform(0.35, 0.65), y - R.uniform(4, 14), R.uniform(13, 22)))
    tufts.append((tx(top) , top + 14, 18))
    for (x, y, r) in tufts:  # dark base clumps then needle strokes and highlights
        for k in range(int(r * 2.4)):
            a = R.uniform(0, 6.283); d = R.uniform(0, r); px = x + math.cos(a) * d; py = y + math.sin(a) * d * 0.62
            c.set_source_rgba(R.uniform(.08, .14), R.uniform(.22, .3), R.uniform(.08, .13), .9); c.arc(px, py, R.uniform(2.5, 5), 0, 6.283); c.fill()
        for k in range(int(r * 5)):
            a = R.uniform(0, 6.283); d = R.uniform(0, r * 1.05); px = x + math.cos(a) * d; py = y + math.sin(a) * d * 0.62; L = R.uniform(4, 9); b = R.uniform(-0.7, 0.7) + (-math.pi / 2 if py < y else math.pi / 2) * 0.3
            hi = py < y - r * 0.15; col = (R.uniform(.28, .42), R.uniform(.46, .58), R.uniform(.16, .24)) if hi else (R.uniform(.12, .2), R.uniform(.3, .4), R.uniform(.1, .16))
            c.set_source_rgba(*col, .95); c.set_line_width(1.1); c.move_to(px, py); c.line_to(px + math.cos(a + b) * L, py + math.sin(a + b) * L * 0.7); c.stroke()
    buf = s.get_data(); im = Image.frombuffer('RGBA', (W, H), bytes(buf), 'raw', 'BGRA', 0, 1)
    # cairo gives premultiplied alpha: un-premultiply
    px = im.load()
    for yy in range(H):
        for xx in range(W):
            r, g2, b2, a = px[xx, yy]
            if 0 < a < 255: px[xx, yy] = (min(255, r * 255 // a), min(255, g2 * 255 // a), min(255, b2 * 255 // a), a)
    bb = im.getbbox(); im = im.crop((max(0, bb[0] - 2), max(0, bb[1] - 2), min(W, bb[2] + 2), H))
    im.save(out, 'WEBP', quality=88)
    print(out, im.size)
pine(7, out=sys.argv[1] if len(sys.argv) > 1 else 'pine.webp')
