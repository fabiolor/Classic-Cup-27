"""Builds src/sounds from recordings (all CC0, see SUONI.md) and from voices made here.

    python3 scripts/sounds.py <game-sound-effects>/public/sounds

Needs numpy, scipy and ffmpeg. Only for whoever changes a sound: the results are in the repository.
"""
import subprocess, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
from scipy.signal import butter, fftconvolve, resample_poly, sosfilt

SR, V = 44100, 22050  # voices are made at half rate: a crowd across a stadium has nothing up there
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('.')
OUT = Path(__file__).resolve().parent.parent / 'src' / 'sounds'
VOWELS = {'a': (850, 1350, 2750), 'e': (520, 1850, 2600), 'o': (520, 920, 2550), 'u': (340, 780, 2300), 'i': (310, 2250, 3000)}


def load(name):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(SRC / f'{name}.mp3'), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(float)


def norm(x, peak=0.9): return x * (peak / max(1e-9, np.abs(x).max()))
def filt(x, kind, f, sr=SR, order=2): return sosfilt(butter(order, f, kind, fs=sr, output='sos'), x, axis=0)
def rate(x, r): n = int(len(x) / r); return np.interp(np.arange(n) * r, np.arange(len(x)), x)
def ramp(points, n, sr): t, v = zip(*points); return np.interp(np.arange(n) / sr, t, v)


def mix(*parts):
    """(signal, seconds, gain)"""
    n = max(int(at * SR) + len(x) for x, at, _ in parts); y = np.zeros(n)
    for x, at, g in parts: i = int(at * SR); y[i:i + len(x)] += x * g
    return y


def tail(x, seconds): n = min(len(x), int(seconds * SR)); x = x.copy(); x[-n:] *= np.linspace(1, 0, n)[(...,) + (None,) * (x.ndim - 1)] ** 2; return x


# ---------------------------------------------------------------- voices

def voice(r, f0, vowel, tract=1.0, press=0.7, breath=0.05, rough=0.02):
    """One person: harmonics of f0 (an array, Hz) under the resonances of a vowel. `press` is how hard he shouts."""
    n = len(f0); t = np.arange(n)
    wob = np.interp(t, np.linspace(0, n, max(3, n // 300)), r.normal(0, rough, max(3, n // 300)))
    f = f0 * (1 + wob + 0.012 * np.sin(2 * np.pi * r.uniform(4.5, 6.5) * t / V + r.uniform(0, 6)))
    ph = 2 * np.pi * np.cumsum(f) / V
    F = [q * tract for q in VOWELS[vowel]]; y = np.zeros(n); tilt = 1.5 - press
    for k in range(1, int(5200 / f.min()) + 1):
        h = k * f; env = sum(g / (1 + ((h - q) / (bw * (1 + 0.4 * press))) ** 2) for q, bw, g in zip(F, (90, 120, 190), (1, 0.75, 0.45))) + 0.03
        y += np.sin(ph * k + r.uniform(0, 6.28)) * env * k ** -tilt * (h < 5200)
    w = r.normal(0, 1, n); w = sosfilt(butter(1, [F[0] * 0.8, min(9000, F[2] * 1.3)], 'band', fs=V, output='sos'), w)
    return y + w * breath * 6


def shape(n, a=0.05, d=0.15, sr=V):
    e = np.ones(n); i, j = min(n, int(a * sr)), min(n, int(d * sr)); e[:i] *= np.linspace(0, 1, i) ** 0.7; e[n - j:] *= np.linspace(1, 0, j); return e


def hall(x, seconds=1.7, wet=0.5, seed=1):
    """A stadium: the far stands answer late and dull."""
    r = np.random.default_rng(seed); n = int(seconds * SR); t = np.arange(n) / SR
    ir = r.normal(0, 1, (n, 2)) * np.exp(-6.9 * t / seconds)[:, None]; ir = filt(ir, 'low', 2600, order=1); ir[: int(0.02 * SR)] = 0
    ir /= np.sqrt((ir ** 2).sum(0)); w = np.stack([fftconvolve(x[:, c], ir[:, c]) for c in (0, 1)], 1)
    y = np.zeros_like(w); y[: len(x)] = x * (1 - wet); return y + w * wet


class Stand:
    """Stereo bed to which people are added one at a time."""
    def __init__(self, seconds, loop=False): self.y = np.zeros((int(seconds * V), 2)); self.loop = loop
    def add(self, x, at, pan, gain=1.0):
        i = int(at * V); g = np.array([np.cos(pan * np.pi / 2), np.sin(pan * np.pi / 2)]) * gain
        idx = np.arange(i, i + len(x))
        if self.loop: np.add.at(self.y, idx % len(self.y), x[:, None] * g)
        else: k = max(0, min(len(x), len(self.y) - i)); self.y[i:i + k] += x[:k, None] * g
    def out(self): return resample_poly(self.y, 2, 1, axis=0)


def wrap(x, seconds):
    """Folds a tail longer than the loop back on its beginning."""
    n = int(seconds * SR); y = np.zeros((n, 2))
    for i in range(0, len(x), n): p = x[i:i + n]; y[: len(p)] += p
    return y


def shouting(r, s, count, start, length, vowels, pitch, bend, press=0.9, breath=0.07, gain=1.0):
    for _ in range(count):
        n = int(r.uniform(*length) * V); f = r.uniform(*pitch) * (1.55 if r.random() < 0.3 else 1)
        c = ramp([(0, bend[0]), (n / V * r.uniform(0.15, 0.4), bend[1]), (n / V, bend[2])], n, V) * f
        x = voice(r, c, r.choice(list(vowels)), r.uniform(0.9, 1.18), press, breath, 0.03) * shape(n, r.uniform(0.03, 0.12), r.uniform(0.15, 0.5))
        s.add(x, max(0, start(r)), r.random(), gain * r.uniform(0.3, 1) ** 1.5)


def whistles(r, s, count, span, gain=0.25):
    for _ in range(count):
        n = int(r.uniform(0.25, 0.9) * V); f = r.uniform(1700, 3300); k = r.choice([(1, 1.35, 0.8), (0.75, 1.1, 1.15), (1, 1.05, 1)])
        ph = 2 * np.pi * np.cumsum(ramp([(0, f * k[0]), (n / V * 0.4, f * k[1]), (n / V, f * k[2])], n, V)) / V
        s.add((np.sin(ph) + 0.12 * r.normal(0, 1, n)) * shape(n, 0.04, 0.12), r.uniform(*span), r.random(), gain * r.uniform(0.2, 1))


def far(x, f=2300): return filt(x, 'low', f, order=1)  # air eats the top of anything said on the other side of a stadium


def ring(f, x): return f(np.concatenate([x, x]))[len(x):]  # a filter on a loop has to start already warm


def hum(x, seconds, seed, level):
    """The thousands too far to be told apart. Low and quiet: any louder and it turns into a waterfall."""
    r = np.random.default_rng(seed); n = r.normal(0, 1, (int(seconds * SR), 2)); n = filt(np.concatenate([n[-SR:], n]), 'band', [180, 800], order=1)[SR:]
    t = np.arange(len(n)) / SR; sw = 1 + 0.3 * np.sin(2 * np.pi * t * 2 / seconds + 1) + 0.2 * np.sin(2 * np.pi * t * 5 / seconds)
    return x + n / np.sqrt((n ** 2).mean()) * np.sqrt((x ** 2).mean()) * level * sw[:, None]


def spread(x): return np.stack([x, np.roll(x, 480)], 1)
def loose(lo, hi): return lambda q: q.uniform(lo, hi)


def calm():
    L = 13; s = Stand(L, True); r = np.random.default_rng(3); talk = loop_of(norm(load('opengameart/crowd-1')), L)
    shouting(r, s, 34, loose(0, L), (0.35, 1.0), 'aaeo', (200, 420), (0.8, 1.15, 0.85), 0.35, 0.02, 0.8); whistles(r, s, 6, (0, L - 1), 0.12)
    x = norm(ring(far, wrap(hall(s.out(), 1.6, 0.4), L)), 0.8); return hum(x + ring(lambda y: hall(y, 1.2, 0.4)[: len(y)], spread(talk)) * 0.75, L, 4, 0.4)


def hot():
    """The same people on their feet."""
    L = 10; r = np.random.default_rng(8); s = Stand(L, True)
    shouting(r, s, 100, loose(0, L), (0.35, 1.15), 'a', (235, 600), (0.8, 1.15, 0.85), 0.32, 0.02); whistles(r, s, 9, (0, L - 1), 0.2)
    x = norm(ring(far, wrap(hall(s.out(), 1.6, 0.35), L))); return hum(x + spread(loop_of(norm(load('opengameart/applause-1')), L)) * 0.28, L, 9, 0.25)


def roar(seed):
    r = np.random.default_rng(seed); s = Stand(8)
    shouting(r, s, 60, lambda q: abs(q.normal(0.0, 0.14)), (1.0, 2.8), 'aaae', (230, 480), (0.72, 1.2, 0.9), 0.4, 0.03, 1.2)
    shouting(r, s, 105, lambda q: min(5.5, 0.4 + q.exponential(2)), (0.35, 1.15), 'a', (235, 640), (0.8, 1.15, 0.85), 0.35, 0.02); whistles(r, s, 12, (0.7, 5), 0.25)
    x = norm(far(hall(s.out(), 1.8, 0.35, seed), 2800))[: int(7 * SR)]; n = len(x)
    x = x + spread(norm(load('opengameart/applause-1')[:n]) * ramp([(0, 0), (0.8, 0.12), (2.5, 0.4), (7, 0.45)], n, SR))
    return tail(x * ramp([(0, 1), (4.5, 1), (7, 0.4)], n, SR)[:, None], 1.6)


def ooh(seed, vowel='ooa', bend=(0.86, 1.2, 0.66), pitch=(170, 380), people=55, length=(0.8, 1.6)):
    r = np.random.default_rng(seed); s = Stand(3)
    shouting(r, s, people, lambda q: abs(q.normal(0.02, 0.09)), length, vowel, pitch, bend, 0.6, 0.03)
    return tail(filt(far(hall(s.out(), 1.6, 0.35, seed)), 'high', 380)[: int(3 * SR)], 1)


def boo(seed):
    r = np.random.default_rng(seed); s = Stand(3.4)
    shouting(r, s, 45, lambda q: abs(q.normal(0.15, 0.25)), (1.0, 2.2), 'uooo', (150, 300), (0.95, 1.06, 0.8), 0.65, 0.03); whistles(r, s, 30, (0.1, 2.4), 0.5)
    return tail(filt(far(hall(s.out(), 1.5, 0.35, seed), 3200), 'high', 330)[: int(3.5 * SR)], 1)


def laughing(seed):
    r = np.random.default_rng(seed); s = Stand(3.2)
    for _ in range(26):
        at, pan, f, tr, g, v = abs(r.normal(0.1, 0.3)), r.random(), r.uniform(180, 400), r.uniform(0.95, 1.2), r.uniform(0.2, 1) ** 1.6, r.choice(list('aae')); step = r.uniform(0.15, 0.22)
        for k in range(r.integers(4, 10)):
            n = int(step * 0.62 * V); q = f * (1.15 - k * 0.045)
            s.add(voice(r, np.linspace(q * 1.12, q * 0.88, n), v, tr, 0.45, 0.09) * shape(n, 0.015, 0.06), at, pan, g * 0.9 ** k); at += step
    return tail(far(hall(s.out(), 1.2, 0.25, seed), 3400)[: int(3 * SR)], 0.8)


def chant(notes, beat, claps, drums, seed, vowel, bars, base=174.6):
    """notes: (beat, length, semitones). Everybody more or less together, more or less in tune."""
    r = np.random.default_rng(seed); L = bars * 4 * beat; s = Stand(L, True)
    for _ in range(75):
        off, det, pan, tr, g, up = r.normal(0.02, 0.035), r.normal(0, 0.012), r.random(), r.uniform(0.92, 1.16), r.uniform(0.3, 1), (2 if r.random() < 0.22 else 1)
        for b, d, st in notes:
            n = int(d * beat * 0.92 * V); f = base * up * 2 ** (st / 12) * (1 + det)
            s.add(voice(r, ramp([(0, f * 0.94), (0.07, f), (n / V, f * 0.985)], n, V), vowel, tr, 0.45, 0.03, 0.008) * shape(n, 0.04, 0.09), (b * beat + off) % L, pan, g)
    x = norm(wrap(hall(s.out(), 1.5, 0.4, seed), L), 0.7); extra = np.zeros((int(L * SR) + 2 * SR, 2)); hands = [load(f'opengameart/clap-{i}') for i in (1, 2, 3)]
    for b in claps:
        for _ in range(26):
            h = rate(norm(hands[r.integers(3)]), r.uniform(0.8, 1.25)); i = int((b * beat + abs(r.normal(0, 0.018))) * SR); p = r.random(); extra[i:i + len(h)] += h[:, None] * [1 - p, p] * r.uniform(0.02, 0.1)
    for b in drums:
        n = int(0.5 * SR); t = np.arange(n) / SR; d = np.sin(2 * np.pi * np.cumsum(62 + 60 * np.exp(-t * 30)) / SR) * np.exp(-t * 9) + filt(r.normal(0, 1, n), 'low', 900) * np.exp(-t * 60) * 0.5; i = int(b * beat * SR); extra[i:i + n] += d[:, None] * 0.38
    return x + wrap(hall(extra, 1.2, 0.35, seed), L)[: len(x)]


def chant_a():  # original tune
    bar = [(0, 1.5, 0), (1.5, 0.5, 2), (2, 1, 4), (3, 1, 2)]; end = [(0, 1, 7), (1, 1, 4), (2, 2, 0)]
    return chant([(b + o * 4, d, s) for o, p in enumerate([bar, end, bar, [(0, 1, 5), (1, 1, 2), (2, 2, 0)]]) for b, d, s in p], 0.5, [], [i * 2 for i in range(8)], 21, 'o', 4)
def chant_b():  # hands and drum, and a shout to close
    return chant([(6, 0.7, 5), (7, 0.8, 5), (14, 0.7, 5), (15, 0.8, 7)], 0.44, [0, 1, 2, 2.5, 3, 4, 4.5, 5, 8, 9, 10, 10.5, 11, 12, 12.5, 13], [0, 2, 4, 6, 7, 8, 10, 12, 14, 15], 22, 'e', 4)


# ---------------------------------------------------------------- pitch side

def whistle(seconds, seed=1):
    """A pea whistle: one note shaken by the pea, eighty times a second."""
    r = np.random.default_rng(seed); n = int(seconds * SR); t = np.arange(n) / SR
    pea = 78 + 7 * np.sin(2 * np.pi * 3 * t + seed); g = 0.5 + 0.5 * np.sin(2 * np.pi * np.cumsum(pea) / SR)
    f = (1960 + 230 * g) * ramp([(0, 0.86), (0.035, 1), (seconds - 0.05, 1), (seconds, 0.9)], n, SR); p = 2 * np.pi * np.cumsum(f) / SR
    y = np.sin(p) + 0.14 * np.sin(2 * p) + 0.05 * np.sin(3 * p) + filt(r.normal(0, 1, n), 'band', [1700, 3000]) * 0.35
    y *= (0.3 + 0.7 * g) * shape(n, 0.012, 0.05, SR); y = np.stack([y, y], 1); return norm(hall(y, 1.3, 0.16), 0.8)


def thump(f, d, seed, slap=0.4, bright=2500, drop=0.8):
    """The ball itself: a taut skin that sinks in pitch, and leather against it."""
    r = np.random.default_rng(seed); n = int(0.28 * SR); t = np.arange(n) / SR
    y = np.sin(2 * np.pi * np.cumsum(f * (1 + drop * np.exp(-t * 55))) / SR) * np.exp(-t / d) + 0.55 * np.sin(2 * np.pi * np.cumsum(f * 2.3 * (1 + 0.4 * np.exp(-t * 70))) / SR) * np.exp(-t / d * 1.8)
    y = y * np.minimum(1, t / 0.0015) + filt(r.normal(0, 1, n), 'band', [350, bright]) * np.exp(-t * 95) * slap * 2.6
    return y + filt(y, 'high', 280) * 1.6  # small speakers have nothing under 200 Hz


def bar(seed):
    r = np.random.default_rng(seed); n = int(1.5 * SR); t = np.arange(n) / SR; f = 395 * r.uniform(0.94, 1.06)
    y = sum(g * np.sin(2 * np.pi * f * k * t + r.uniform(0, 6)) * np.exp(-t * d) for k, g, d in ((1, 0.8, 3.2), (2.76, 0.7, 5), (5.4, 0.4, 9), (8.93, 0.25, 16)))
    return mix((norm(y), 0, 0.7), (norm(load(f'impact-sounds/impactMetal_heavy_00{seed}')), 0, 0.5), (thump(120, 0.05, seed), 0, 0.5))


def swish(seconds, seed, lo, hi, peak=0.35):
    r = np.random.default_rng(seed); n = int(seconds * SR); w = r.normal(0, 1, n); e = ramp([(0, 0), (seconds * peak, 1), (seconds, 0)], n, SR) ** 1.6; return filt(w, 'band', [lo, hi]) * e


def scrape(seconds, seed, lo, hi, grain):
    r = np.random.default_rng(seed); n = int(seconds * SR); g = 0.45 + 0.55 * np.interp(np.arange(n), np.arange(0, n + 1, grain), r.random(n // grain + 1)); return filt(r.normal(0, 1, n), 'band', [lo, hi]) * g * ramp([(0, 0), (0.09, 1), (seconds * 0.5, 0.6), (seconds, 0)], n, SR)


I = lambda n, i: norm(load(f'impact-sounds/{n}_00{i}'))
O = lambda n: norm(load(f'opengameart/{n}'))


def loop_of(x, seconds, fade=1.0):
    n, k = int(seconds * SR), int(fade * SR); y = x[:n].copy(); w = np.linspace(0, 1, k); y[:k] = y[:k] * np.sqrt(w) + x[n:n + k] * np.sqrt(1 - w); return y


def cuts(name, n):  # the liveliest moments of a longer recording
    x = O(name); w = int(0.7 * SR); e = np.convolve(x ** 2, np.ones(w), 'valid')[:: SR // 20]; out = []
    for _ in range(n): i = int(e.argmax()); out.append(tail(x[i * SR // 20: i * SR // 20 + w], 0.15)); e[max(0, i - 14): i + 14] = 0
    return out


JOBS = {
    # loops: name -> (maker, seconds)
    'loop-calm': (calm, 13), 'loop-hot': (hot, 10), 'loop-rain': (lambda: loop_of(filt(O('rain-2'), 'high', 180), 9), 9), 'loop-chant-1': (chant_a, 8), 'loop-chant-2': (chant_b, 7.04),
    'roar-1': (lambda: roar(31), 0), 'roar-2': (lambda: roar(47), 0),
    'ooh-1': (lambda: ooh(51), 0), 'ooh-2': (lambda: ooh(52, 'ooa', (0.9, 1.28, 0.72)), 0), 'boo-1': (lambda: boo(61), 0), 'laugh-1': (lambda: laughing(71), 0),
    'gasp-1': (lambda: ooh(55, 'ao', (0.8, 1.15, 1.25), (220, 420), 45, (0.3, 0.6))[: int(1.4 * SR)], 0),
    'clap-1': (lambda: tail(O('applause-1')[SR: 6 * SR], 3), 0), 'thunder-1': (lambda: O('thunder-1'), 0),
    'whistle-1': (lambda: whistle(0.42, 1), 0), 'whistle-2': (lambda: whistle(0.24, 2), 0), 'longwhistle-1': (lambda: whistle(0.95, 3), 0), 'longwhistle-2': (lambda: whistle(1.15, 5), 0),
    'net-1': (lambda: mix((swish(0.5, 1, 900, 5200, 0.12), 0, 1), (scrape(0.6, 2, 300, 1600, 260), 0.02, 0.7)), 0),
    'net-2': (lambda: mix((swish(0.42, 5, 1100, 5600, 0.15), 0, 1), (scrape(0.7, 6, 260, 1500, 300), 0.03, 0.8)), 0),
    'splash-1': (lambda: O('splash-1'), 0), 'splash-2': (lambda: O('splash-2'), 0), 'splash-3': (lambda: O('splash-4'), 0),
    'squish-1': (lambda: O('squish-1'), 0), 'squish-2': (lambda: O('squish-3'), 0),
    'flock-1': (lambda: tail(O('bird-5'), 0.4), 0), 'flock-2': (lambda: tail(O('bird-1')[: int(2.6 * SR)], 0.6), 0),
    'squawk-1': (lambda: mix((rate(O('crow-1'), 1.4), 0.06, 1), (thump(130, 0.03, 9), 0, 0.3)), 0), 'squawk-2': (lambda: mix((rate(norm(load('freesound/duck-1')), 1.3), 0.06, 1), (thump(130, 0.03, 8), 0, 0.3)), 0),
    'boing-1': (lambda: mix((O('spring-1'), 0, 0.8), (thump(85, 0.09, 3, 0.2, 900), 0, 0.7)), 0), 'boing-2': (lambda: mix((O('spring-2'), 0, 0.8), (thump(80, 0.09, 4, 0.2, 900), 0, 0.7)), 0),
    'fall-1': (lambda: mix((thump(62, 0.12, 5, 0.5, 700), 0, 1), (I('impactPunch_heavy', 1), 0.01, 0.6), (I('footstep_grass', 2), 0.1, 0.5)), 0),
    'pant-1': (lambda: mix((O('breath-1'), 0, 0.7), (O('breath-2'), 0.55, 0.6), (O('breath-1'), 1.05, 0.5)), 0),
    'heart-1': (lambda: mix((thump(52, 0.07, 1, 0.02, 500, 0.3), 0, 1), (thump(46, 0.08, 2, 0.02, 500, 0.3), 0.17, 0.75)), 0),
}
for i in range(5):
    JOBS |= {
        f'kick-{i + 1}': (lambda i=i: mix((thump(118 + 6 * i, 0.05, i, 0.55, 3400), 0, 1), (I('impactPunch_medium', i), 0, 0.4)), 0),
        f'boot-{i + 1}': (lambda i=i: mix((thump(96 + 5 * i, 0.075, 10 + i, 1.0, 5200, 1.3), 0, 1), (I('impactPunch_heavy', i), 0, 0.65)), 0),
        f'touch-{i + 1}': (lambda i=i: tail(mix((thump(118 + 9 * i, 0.016, 20 + i, 0.8, 2400, 1.2), 0, 0.9), (I('footstep_grass', i), 0, 0.12))[: int(0.16 * SR)], 0.05), 0),
        f'bounce-{i + 1}': (lambda i=i: tail(mix((thump(112 + 6 * i, 0.035, 30 + i, 0.5, 1700, 0.8), 0, 1), (I('footstep_grass', i), 0, 0.22))[: int(0.3 * SR)], 0.08), 0),
        f'run-{i + 1}': (lambda i=i: mix((I('footstep_grass', i), 0, 0.8), (I('footstep_grass', (i + 1) % 5), 0.13, 0.7), (I('footstep_grass', (i + 2) % 5), 0.25, 0.55), (norm(swish(0.35, i, 500, 2200)), 0, 0.3)), 0),
    }
for i in range(3):
    JOBS |= {
        f'post-{i + 1}': (lambda i=i: bar(i), 0),
        f'glove-{i + 1}': (lambda i=i: mix((thump(135 + 9 * i, 0.04, 40 + i, 0.9, 3000), 0, 1), (I('impactSoft_heavy', i), 0, 0.5), (I('impactPunch_medium', i + 1), 0, 0.4)), 0),
        f'tackle-{i + 1}': (lambda i=i: mix((thump(110 + 8 * i, 0.05, 50 + i, 0.6), 0, 0.8), (I('footstep_grass', i), 0, 0.7), (I('impactSoft_heavy', i + 1), 0.01, 0.4)), 0),
        f'slide-{i + 1}': (lambda i=i: mix((norm(swish(0.75, 80 + i, 400, 2400, 0.35)), 0, 0.9), (rate(O('leaves-2'), 1.5 + 0.12 * i), 0.08, 0.4)), 0),
        f'ice-{i + 1}': (lambda i=i: norm(scrape(1.1, 60 + i, 1800, 7000, 90)), 0),
    }
PAD = 0.12  # a loop is written a little longer than it lasts: MP3 adds silence at the ends


def build(name):
    make, loop = JOBS[name]; x = make()
    if loop: k = int(PAD * SR); x = np.concatenate([x[-k:], x, x[:k]])
    x = norm(x, 0.89); wide = x.ndim == 2; raw = x.astype(np.float32).tobytes()
    q = ['-b:a', '80k' if name.startswith(('loop', 'roar')) else '64k'] if wide else ['-b:a', '64k']
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', '2' if wide else '1', '-i', '-', '-map_metadata', '-1', *q, str(OUT / f'{name}.mp3')], input=raw, check=True)
    return f'{name:14s} {len(x) / SR:5.2f} s'


if __name__ == '__main__':
    OUT.mkdir(exist_ok=True); names = sys.argv[2:] or list(JOBS)
    with ProcessPoolExecutor() as p:
        for line in p.map(build, names): print(line)
