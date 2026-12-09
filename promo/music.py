"""Synthesises the soundtrack of the feature video from scratch (no samples, nothing borrowed).

125 BPM, F minor, 34 bars + tail. The video is cut on the same grid: a new scene every two bars.
  bars  0-1   intro: filtered arp, riser
  bars  2-9   drop 1
  bars 10-11  break: snare roll, riser
  bars 12-19  drop 2 (adds the lead)
  bars 20-21  break 2 (the Learn section opens)
  bars 22-31  drop 3
  bars 32-33  finale -> last hit on bar 34, tail

Run:  python music.py out/music.wav
"""
import sys, wave
import numpy as np
from scipy import signal

SR = 48000
BPM = 125
BEAT = 60 / BPM
BAR = 4 * BEAT
STEP = BEAT / 4
BARS = 34
TOTAL = BARS * BAR + 3.2
N = int(TOTAL * SR)
rng = np.random.default_rng(11)


# ------------------------------------------------------------------ helpers
def buf():
    return np.zeros((N, 2))


def stereo(x, pan=0.0):
    if x.ndim == 2:
        return x
    a = (pan + 1) * np.pi / 4
    return np.stack([x * np.cos(a) * 1.414, x * np.sin(a) * 1.414], 1)


def place(b, x, t, gain=1.0, pan=0.0):
    i = int(round(t * SR))
    if i >= N or i < 0:
        return
    x = stereo(x, pan)
    n = min(len(x), N - i)
    b[i:i + n] += x[:n] * gain


def tt(dur):
    return np.arange(int(dur * SR)) / SR


def edges(x, a=0.002, r=0.01):
    """short fade in and out so nothing clicks"""
    n = len(x)
    e = np.ones(n)
    na, nr = min(n, int(a * SR)), min(n, int(r * SR))
    e[:na] *= np.linspace(0, 1, na)
    e[n - nr:] *= np.linspace(1, 0, nr)
    return x * (e if x.ndim == 1 else e[:, None])


def filt(x, kind, fc, order=2):
    sos = signal.butter(order, fc, kind, fs=SR, output='sos')
    return signal.sosfilt(sos, x, axis=0)


def sweep(x, fc, q=0.9, kind='low', block=32):
    """a filter whose cutoff moves (fc is one value per sample)"""
    y = np.empty_like(x)
    zi = np.zeros((2,) + x.shape[1:])
    for s in range(0, len(x), block):
        f = float(min(max(fc[min(s, len(fc) - 1)], 25.0), SR * 0.45))
        w = 2 * np.pi * f / SR
        al, c = np.sin(w) / (2 * q), np.cos(w)
        if kind == 'low':
            b = np.array([(1 - c) / 2, 1 - c, (1 - c) / 2])
        elif kind == 'high':
            b = np.array([(1 + c) / 2, -(1 + c), (1 + c) / 2])
        else:
            b = np.array([al, 0.0, -al])
        a = np.array([1 + al, -2 * c, 1 - al])
        y[s:s + block], zi = signal.lfilter(b / a[0], a / a[0], x[s:s + block], axis=0, zi=zi)
    return y


def hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def saws(freqs, dur, detune=0.011, voices=7, spread=0.9):
    """stacked detuned saws, stereo; made at double rate so the top end stays clean"""
    sr2 = SR * 2
    n2 = int(dur * sr2)
    t = np.arange(n2) / sr2
    out = np.zeros((n2, 2))
    for f in freqs:
        for v in range(voices):
            k = v / (voices - 1) - 0.5 if voices > 1 else 0.0
            s = 2 * ((f * (1 + 2 * k * detune) * t + rng.random()) % 1) - 1
            a = (k * 2 * spread + 1) * np.pi / 4
            out[:, 0] += s * np.cos(a)
            out[:, 1] += s * np.sin(a)
    out /= np.sqrt(len(freqs) * voices)
    return signal.resample_poly(out, 1, 2, axis=0)


def reverb(x, secs=1.4, lo=350, hi=6500, seed=5):
    r = np.random.default_rng(seed)
    t = tt(secs)
    ir = r.standard_normal((len(t), 2)) * np.exp(-t * 5.0 / secs * 1.3)[:, None]
    ir = filt(filt(ir, 'low', hi), 'high', lo)
    ir /= np.sqrt((ir ** 2).sum(0)).max()
    return np.stack([signal.fftconvolve(x[:, c], ir[:, c])[:len(x)] for c in (0, 1)], 1)


def delay(x, time, fb=0.42, taps=5):
    out = np.zeros_like(x)
    d = int(time * SR)
    for k in range(1, taps + 1):
        if k * d >= len(x):
            break
        seg = x[:len(x) - k * d] * fb ** k
        out[k * d:] += seg[:, ::-1] if k % 2 else seg   # ping-pong
    return out


# ------------------------------------------------------------------ drums
def kick(drive=2.6):
    t = tt(0.42)
    f = 46 + 120 * np.exp(-t * 34) + 420 * np.exp(-t * 260)
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 7.5)
    click = filt(rng.standard_normal(len(t)), 'high', 3000) * np.exp(-t * 900) * 0.5
    return edges(np.tanh((x + click) * drive) / np.tanh(drive), 0.0005, 0.03)


def clap():
    t = tt(0.32)
    x = np.zeros(len(t))
    for off, g in ((0, 0.7), (0.011, 0.8), (0.021, 0.9), (0.032, 1.0)):
        i = int(off * SR)
        x[i:] += rng.standard_normal(len(t) - i) * np.exp(-t[:len(t) - i] * (60 if off < 0.03 else 17)) * g
    x = filt(filt(x, 'high', 800), 'low', 7500)
    body = np.sin(2 * np.pi * 185 * t) * np.exp(-t * 28) * 0.9
    return edges(np.tanh((x * 0.5 + body) * 1.6), 0.0005, 0.02)


def hat(open_=False):
    t = tt(0.4 if open_ else 0.07)
    x = filt(rng.standard_normal(len(t)), 'high', 6500 if open_ else 8000, 4)
    return edges(x * np.exp(-t * (11 if open_ else 85)), 0.0005, 0.01) * 0.5


def crash(dur=2.2):
    t = tt(dur)
    x = filt(rng.standard_normal((len(t), 2)), 'high', 3500, 2)
    return edges(x * np.exp(-t * 2.6)[:, None], 0.001, 0.05) * 0.4


def boom():
    t = tt(2.4)
    f = 32 + 55 * np.exp(-t * 9)
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 2.4)
    return edges(np.tanh(x * 2.2), 0.001, 0.2)


def tom(f0):
    t = tt(0.22)
    f = f0 * (1 + 0.6 * np.exp(-t * 40))
    return edges(np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 16), 0.0005, 0.02)


def riser(dur, top=10000.0):
    t = tt(dur)
    k = t / dur
    x = rng.standard_normal((len(t), 2))
    x = sweep(x, 250 * (top / 250) ** k, q=2.2, kind='band')
    tone = np.sin(2 * np.pi * np.cumsum(180 * 2 ** (3.2 * k)) / SR)[:, None] * 0.18
    return edges((x * 1.6 + tone) * (k ** 2.2)[:, None], 0.01, 0.004)


def whoosh(dur=0.34):
    t = tt(dur)
    k = t / dur
    x = sweep(rng.standard_normal((len(t), 2)), 600 * 14 ** k, q=1.6, kind='band')
    return edges(x * (k ** 1.8)[:, None], 0.01, 0.003)


# ------------------------------------------------------------------ pitched parts
#           Fm              Db              Ab              Eb
CHORDS = [(41, [53, 56, 60, 65]), (37, [53, 56, 61, 65]), (44, [51, 56, 60, 63]), (39, [51, 55, 58, 63])]
LEAD = [
    [72, 68, 72, 77, 75, 72, 68, 72],
    [73, 68, 73, 77, 75, 73, 68, 73],
    [72, 68, 72, 75, 72, 68, 75, 72],
    [70, 67, 70, 75, 77, 75, 70, 67],
]
HITS = [0, 3, 6, 10, 12, 14]          # the 3-3-4-2-2-2 push that bass and stabs share
_cache = {}


def stab(ci, bright=1.0, long=False):
    key = ('stab', ci, bright, long)
    if key not in _cache:
        dur = 1.0 if long else 0.34
        x = saws([hz(m) for m in CHORDS[ci][1]] + [hz(CHORDS[ci][1][0] + 12)], dur)
        t = tt(dur)[:len(x)]
        x = sweep(x, 700 + 8500 * bright * np.exp(-t * (4 if long else 13)), q=1.1)
        _cache[key] = edges(x * np.exp(-t * (2.2 if long else 8.5))[:, None], 0.003, 0.03)
    return _cache[key]


def bass(m, steps=1.7):
    key = ('bass', m, steps)
    if key not in _cache:
        dur = steps * STEP
        t = tt(dur)
        f = hz(m)
        sub = np.sin(2 * np.pi * f * t)
        mid = (2 * ((2 * f * t) % 1) - 1) * 0.6 + np.sign(np.sin(2 * np.pi * 2 * f * t)) * 0.4
        mid = sweep(mid, 240 + 2600 * np.exp(-t * 11), q=1.6)
        x = filt(np.tanh(mid * 3.2) * 0.7, 'low', 3200) + sub * 0.95
        _cache[key] = edges(x, 0.003, 0.018)
    return _cache[key]


def pluck(m):
    key = ('pluck', m)
    if key not in _cache:
        t = tt(0.26)
        f = hz(m)
        x = (2 * ((f * t) % 1) - 1) * 0.6 + (2 * ((f * 1.006 * t + 0.3) % 1) - 1) * 0.4
        x = sweep(x, 500 + 6500 * np.exp(-t * 26), q=1.4)
        _cache[key] = edges(x * np.exp(-t * 15), 0.002, 0.02)
    return _cache[key]


def lead(m, dur):
    key = ('lead', m, round(dur, 3))
    if key not in _cache:
        x = saws([hz(m), hz(m + 12) * 1.0], dur, detune=0.007, voices=5, spread=0.7)
        t = tt(dur)[:len(x)]
        x = sweep(x, 1800 + 6000 * np.exp(-t * 7), q=1.2)
        _cache[key] = edges(x * (0.55 + 0.45 * np.exp(-t * 5))[:, None], 0.004, 0.03)
    return _cache[key]


def pad(ci, dur):
    x = saws([hz(m - 12) for m in CHORDS[ci][1]], dur, detune=0.006, voices=5)
    return edges(x, 0.25, 0.25)


# ------------------------------------------------------------------ arrangement
drums, low, music, fx, wet = buf(), buf(), buf(), buf(), buf()
kicks = []
K, C, H, OH, CR, BOOM = kick(), clap(), hat(), hat(True), crash(), boom()


def bar_t(b, step=0.0):
    return b * BAR + step * STEP


def drum_bar(b, level=1.0, fill=False, extra=False):
    for s in (0, 4, 8, 12):
        place(drums, K, bar_t(b, s), 0.72 * level)
        kicks.append(bar_t(b, s))
    if fill:
        for s, g in ((13, 0.7), (14, 0.85), (15, 0.95)):
            place(drums, K, bar_t(b, s), g * level)
            kicks.append(bar_t(b, s))
    for s in (4, 12):
        place(drums, C, bar_t(b, s), 0.85 * level)
        place(wet, stereo(C), bar_t(b, s), 0.22 * level)
    for s in range(16):
        if s % 4 == 2:
            place(drums, OH, bar_t(b, s), 0.85 * level, pan=0.15)
        else:
            place(drums, H, bar_t(b, s), (0.95, 0.4, 0.7, 0.45)[s % 4] * level, pan=(-0.25, 0.25)[s % 2])
    if extra:   # drop 2: toms that answer the snare
        for s, f0, p in ((7, 150, -0.4), (10, 120, 0.3), (15, 95, 0.0)):
            place(drums, tom(f0), bar_t(b, s), 0.5 * level, pan=p)


def tonal_bar(b, with_lead=False, bright=1.0):
    ci = b % 4
    root = CHORDS[ci][0]
    for s in HITS:
        m = root + (12 if s in (6, 14) else 0)
        place(low, bass(m, 2.6 if s in (6, 12) else 1.7), bar_t(b, s), 0.95)
        place(music, stab(ci, bright), bar_t(b, s), 0.62)
        place(wet, stab(ci, bright), bar_t(b, s), 0.16)
    notes = CHORDS[ci][1]
    for s in range(16):   # sixteenth-note arp running up and down the chord
        m = notes[(0, 2, 1, 3, 2, 3, 1, 2)[s % 8]] + (12 if s % 8 >= 4 else 0) + 12
        p = pluck(m)
        place(music, p, bar_t(b, s), 0.2, pan=(-0.6, 0.6)[s % 2])
        place(wet, stereo(p, (-0.6, 0.6)[s % 2]), bar_t(b, s), 0.07)
    if with_lead:
        for i, m in enumerate(LEAD[ci]):
            x = lead(m, BEAT / 2 * 0.92)
            place(music, x, bar_t(b, i * 2), 0.4)
            place(wet, x, bar_t(b, i * 2), 0.2)


# intro: the arp opening up, a pad underneath, a kick creeping in
intro = buf()
for b in (0, 1):
    ci = b % 4
    place(intro, pad(ci, BAR), bar_t(b), 0.3)
    for s in range(16):
        m = CHORDS[ci][1][(0, 2, 1, 3, 2, 3, 1, 2)[s % 8]] + (12 if s % 8 >= 4 else 0) + 12
        place(intro, pluck(m), bar_t(b, s), 0.5, pan=(-0.6, 0.6)[s % 2])
n_intro = int(2 * BAR * SR)
k = np.arange(n_intro) / n_intro
intro[:n_intro] = sweep(intro[:n_intro], 520 * 16 ** k, q=1.3) * 0.95
music += intro
wet += intro * 0.4
for s in (0, 4, 8, 12):
    place(drums, filt(K, 'low', 400) * 0.6, bar_t(1, s))
place(fx, riser(2 * BAR - STEP), 0.0, 0.5)

# drop 1
for b in range(2, 10):
    drum_bar(b, fill=b in (5, 9))
    tonal_bar(b)
# break: chords held, snare roll speeding up, everything rising
def break_bars(b0, arp=False):
    for b in (b0, b0 + 1):
        ci = b % 4
        x = pad(ci, BAR)
        kk = (np.arange(len(x)) / len(x) + (b - b0)) / 2
        place(music, sweep(x, 350 * 22 ** kk, q=1.5), bar_t(b), 0.5)
        place(wet, stereo(stab(ci, 0.7, long=True)), bar_t(b), 0.25)
        place(music, stab(ci, 0.7, long=True), bar_t(b), 0.5)
        if arp:   # the second break keeps the arp ticking quietly, an octave up, so it reads as a new chapter
            for s in range(16):
                m = CHORDS[ci][1][(0, 2, 1, 3, 2, 3, 1, 2)[s % 8]] + (12 if s % 8 >= 4 else 0) + 24
                pl = pluck(m)
                place(music, pl, bar_t(b, s), 0.13, pan=(-0.6, 0.6)[s % 2])
                place(wet, stereo(pl, (-0.6, 0.6)[s % 2]), bar_t(b, s), 0.09)
    roll = [(b0, s) for s in range(0, 16, 2)] + [(b0 + 1, s) for s in range(0, 8)] + [(b0 + 1, s / 2) for s in range(16, 30)]
    for i, (b, s) in enumerate(roll):
        g = 0.25 + 0.6 * i / len(roll)
        place(drums, C, bar_t(b, s), g * 0.75)
    place(fx, riser(2 * BAR - STEP), bar_t(b0), 0.62)


break_bars(10)
# drop 2
for b in range(12, 20):
    drum_bar(b, fill=b in (15, 19), extra=True)
    tonal_bar(b, with_lead=True, bright=1.15)
# break 2: the same lift, into the Learn section
break_bars(20, arp=True)
# drop 3
for b in range(22, 32):
    drum_bar(b, fill=b in (25, 29, 31), extra=True)
    tonal_bar(b, with_lead=True, bright=1.2)
# finale: one more bar at full tilt, then three hits and a held breath
F = BARS - 2
drum_bar(F, extra=True)
tonal_bar(F, with_lead=True, bright=1.15)
for s in (0, 3, 6):
    place(drums, K, bar_t(F + 1, s)); kicks.append(bar_t(F + 1, s))
    place(low, bass(CHORDS[3][0], 2.4), bar_t(F + 1, s), 0.95)
    place(music, stab(3, 1.2), bar_t(F + 1, s), 0.7)
    place(wet, stab(3, 1.2), bar_t(F + 1, s), 0.25)
for i, s in enumerate(np.arange(8, 15.5, 0.5)):
    place(drums, C, bar_t(F + 1, s), (0.3 + 0.045 * i) * 0.8)
place(fx, riser(8 * STEP - 0.03, 12000), bar_t(F + 1, 8), 0.6)
# the last hit
end = bar_t(BARS)
place(drums, K, end); kicks.append(end)
place(fx, BOOM, end, 0.95)
place(fx, crash(3.0), end, 0.9)
fin = saws([hz(m) for m in (41, 53, 56, 60, 65, 72)], 2.8, detune=0.009)
tf = tt(2.8)[:len(fin)]
fin = edges(sweep(fin, 900 + 9000 * np.exp(-tf * 1.6), q=1.0) * np.exp(-tf * 1.1)[:, None], 0.003, 0.5)
place(music, fin, end, 0.75)
place(wet, fin, end, 0.45)

# accents on the cuts: a whoosh into every second bar, crashes and booms at the drops
W = whoosh()
for b in range(2, BARS, 2):
    place(fx, W, bar_t(b) - len(W) / SR, 0.32)
    place(fx, CR, bar_t(b), 0.5 if b in (2, 12, 22) else 0.24)
for b in (2, 12, 22):
    place(fx, BOOM, bar_t(b), 0.85)
    rev = crash(1.6)[::-1]
    place(fx, rev, bar_t(b) - len(rev) / SR, 0.45)

# ------------------------------------------------------------------ mix
duck = np.ones(N)
for t0 in kicks:
    i = int(round(t0 * SR))
    n = min(N - i, int(0.42 * SR))
    if n > 0:
        duck[i:i + n] = np.minimum(duck[i:i + n], 1 - 0.82 * np.exp(-np.arange(n) / SR / 0.1))
duck = duck[:, None]

music_bus = (music + delay(music, 0.75 * BEAT) * 0.22) * (0.35 + 0.65 * duck)
wet_bus = reverb(wet) * 0.9 * (0.5 + 0.5 * duck)
low_bus = filt(low, 'high', 30) * duck
low_bus[:] = low_bus.mean(1, keepdims=True)                 # bass stays in the middle
mix = drums * 0.8 + low_bus * 0.27 + filt(music_bus, 'high', 160) * 2.3 + filt(wet_bus, 'high', 250) * 2.0 + filt(fx, 'high', 28) * 0.8
mix = filt(mix, 'high', 26)
mix += filt(mix, 'high', 5000) * 0.5                       # a little air

# master: bring the loud passages up to the ceiling and let a soft clipper shave only the peaks
fade = np.ones(N)
n_out = int(1.2 * SR)
fade[-n_out:] = np.linspace(1, 0, n_out) ** 2
mix *= fade[:, None]
DRIVE = float(sys.argv[2]) if len(sys.argv) > 2 else 1.15
mix *= DRIVE / np.percentile(np.abs(mix), 99.7)
over = float((np.abs(mix) > 1).mean())
mix = np.where(np.abs(mix) < 0.6, mix, np.sign(mix) * (0.6 + 0.4 * np.tanh((np.abs(mix) - 0.6) / 0.4)))
mix *= 0.94 / np.abs(mix).max()
print(f'share of samples the clipper had to round off hard: {over:.2%}')

out = sys.argv[1] if len(sys.argv) > 1 else 'out/music.wav'
with wave.open(out, 'wb') as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((mix * 32767).astype('<i2').tobytes())
print(f'{out}: {TOTAL:.2f}s, bar {BAR:.3f}s, last hit at {end:.2f}s')
