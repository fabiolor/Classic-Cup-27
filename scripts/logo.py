"""Draws the logo and the icon: src/art/logo.svg, src/art/icon.svg. Letters become outlines, so no font is needed to show them.

    pip install fonttools brotli && python3 scripts/logo.py
"""
import re
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

ROOT = Path(__file__).resolve().parent.parent
F = TTFont(ROOT / 'src/fonts/dela-gothic-one.woff2'); G, CMAP, EM = F.getGlyphSet(), F.getBestCmap(), F['head'].unitsPerEm
INK, SUN, DEEP, PALE, RED, WHITE, SHADE = '#0a1b3d', '#ffd92e', '#f59b13', '#fff3a6', '#e3243b', '#ffffff', '#c3d2ee'


def text(s, x, y, size, squeeze=1.0, track=0.0):
    """Outline of a word and where it ends."""
    k = size / EM; pen = SVGPathPen(G, ntos=lambda v: f'{v:.1f}'.rstrip('0').rstrip('.'))
    for ch in s: g = CMAP[ord(ch)]; G[g].draw(TransformPen(pen, (k * squeeze, 0, 0, -k, x, y))); x += F['hmtx'][g][0] * k * squeeze + track
    return pen.getCommands(), x - track


def solid(d):
    """The same letters with their holes filled: a contour that starts inside the box of another is a hole."""
    parts = ['M' + c for c in d.split('M')[1:]]; box = []
    for c in parts:
        n = [float(v) for v in re.findall(r'-?\d+\.?\d*', re.sub(r'[HV]-?[\d.]+', '', c))]; box.append((min(n[::2]), min(n[1::2]), max(n[::2]), max(n[1::2])))
    inside = lambda a, b: a != b and a[0] > b[0] and a[1] > b[1] and a[2] < b[2] and a[3] < b[3]
    return ''.join(c for c, b in zip(parts, box) if not any(inside(b, o) for o in box))


def trophy(cx, cy, r):
    """A die on a stem, with the handles of a cup. (cx, cy) is the middle of the die, r its half width. Returns [silhouette, drawing]."""
    h = r * 0.56; hh = r * 1.02  # rise of the top face, height of the sides
    T, R, B, L = (cx, cy - h - hh / 2), (cx + r, cy - hh / 2), (cx, cy + h - hh / 2), (cx - r, cy - hh / 2)
    P = lambda *q: 'M' + 'L'.join(f'{x:.1f} {y:.1f}' for x, y in q) + 'Z'; low = lambda p: (p[0], p[1] + hh)
    hand = lambda s: f'M{cx + s * r * 0.96:.1f} {cy - hh * 0.36:.1f}C{cx + s * r * 1.72:.1f} {cy - hh * 0.62:.1f} {cx + s * r * 1.66:.1f} {cy + hh * 0.42:.1f} {cx + s * r * 0.8:.1f} {cy + hh * 0.5:.1f}'
    by = cy + h + hh / 2; stem = P((cx - r * 0.2, by - r * 0.16), (cx + r * 0.2, by - r * 0.16), (cx + r * 0.26, by + r * 0.22), (cx - r * 0.26, by + r * 0.22))
    foot = f'M{cx - r * 0.62:.1f} {by + r * 0.48:.1f}L{cx - r * 0.46:.1f} {by + r * 0.18:.1f}H{cx + r * 0.46:.1f}L{cx + r * 0.62:.1f} {by + r * 0.48:.1f}Z'
    body = P(T, R, low(R), low(B), low(L), L)

    def pips(o, u, v, spots, colour, size=0.115):  # drawn on the face, so they lie flat on it
        m = f'matrix({u[0] - o[0]:.2f} {u[1] - o[1]:.2f} {v[0] - o[0]:.2f} {v[1] - o[1]:.2f} {o[0]:.2f} {o[1]:.2f})'
        return f'<g transform="{m}" fill="{colour}">' + ''.join(f'<circle cx="{a}" cy="{b}" r="{size}"/>' for a, b in spots) + '</g>'
    w = r * 0.16
    shape = lambda s: f'<path d="{body}{stem}{foot}" stroke-width="{s:.1f}"/><path d="{hand(-1)}{hand(1)}" fill="none" stroke-width="{s + w * 1.5:.1f}"/>'
    draw = (f'<g fill="none" stroke-linecap="round"><path d="{hand(-1)}{hand(1)}" stroke="{INK}" stroke-width="{w * 2.5:.1f}"/><path d="{hand(-1)}" stroke="{SUN}" stroke-width="{w * 1.3:.1f}"/><path d="{hand(1)}" stroke="{DEEP}" stroke-width="{w * 1.3:.1f}"/></g>'
            f'<g stroke="{INK}" stroke-width="{w * 0.6:.1f}" stroke-linejoin="round"><path d="{stem}" fill="{DEEP}"/><path d="{foot}" fill="{SUN}"/>'
            f'<path d="{P(L, B, low(B), low(L))}" fill="{WHITE}"/><path d="{P(B, R, low(R), low(B))}" fill="{SHADE}"/><path d="{P(T, R, B, L)}" fill="{SUN}"/></g>'
            + pips(L, B, low(L), [(.25, .25), (.75, .25), (.5, .5), (.25, .75), (.75, .75)], INK) + pips(B, R, low(B), [(.26, .26), (.5, .5), (.74, .74)], INK) + pips(L, T, B, [(.5, .5)], RED, 0.2))
    return shape, draw


def logo():
    S = 236; one, w1 = text('COPPA', 40, 236, S, 0.92); two, w2 = text('CAS', 172, 452, S, 0.9); tag, wt = text('DEL', 0, 0, 43)
    r = 92; cx = w2 + 152; shape, cup = trophy(cx, 352, r)
    letters = f'<path d="{one}{two}"/>'; everything = lambda s: f'<g stroke-width="{s}">{letters}</g>{shape(s)}'; under = f'<g stroke-width="58"><path d="{solid(one)}{solid(two)}M{w2 - 40:.0f} 250H{w1 - 40:.0f}V330H{w2 - 40:.0f}Z"/></g>{shape(40)}'
    tagbox = f'<path d="M34 316L{34 + 128} 300L{34 + 122} 392L28 408Z"/>'
    W, H = max(w1, cx + r * 1.7) + 64, 530
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W:.0f} {H}" role="img" aria-label="Coppa del Caso">
<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="60" x2="0" y2="236" ><stop offset="0" stop-color="{PALE}"/><stop offset=".3" stop-color="{PALE}"/><stop offset=".3" stop-color="{SUN}"/><stop offset=".7" stop-color="{SUN}"/><stop offset=".7" stop-color="{DEEP}"/><stop offset="1" stop-color="{DEEP}"/></linearGradient>
<linearGradient id="h" href="#g" gradientTransform="translate(0 216)"/></defs>
<g transform="rotate(-4 {W / 2:.0f} {H / 2}) skewX(-6) translate(26 0)" stroke-linejoin="round" stroke-linecap="round">
<g fill="{INK}" stroke="{INK}"><g transform="translate(0 24)">{under}</g><g transform="translate(0 12)">{under}</g>{under}<g stroke-width="38">{tagbox}<g transform="translate(0 24)">{tagbox}</g></g></g>
<g fill="{WHITE}" stroke="{WHITE}">{everything(16)}</g>
<g stroke="{INK}" stroke-width="7" paint-order="stroke"><path d="{one}" fill="url(#g)"/><path d="{two}" fill="url(#h)"/></g>
{cup}
<g fill="{RED}" stroke="{WHITE}" stroke-width="9">{tagbox}</g><path d="{tag}" transform="translate({97 - wt / 2:.1f} 372) rotate(-7)" fill="{WHITE}"/>
</g></svg>'''


def icon():
    shape, cup = trophy(64, 53, 34)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" rx="28" fill="#0b3fae"/><g fill="{INK}" stroke="{INK}" stroke-linejoin="round" stroke-linecap="round">{shape(9)}</g>{cup}</svg>'


if __name__ == '__main__':
    out = ROOT / 'src/art'; out.mkdir(exist_ok=True)
    for name, make in (('logo', logo), ('icon', icon)): (out / f'{name}.svg').write_text(make()); print(name, len(make()) // 1024, 'KB')
