"""Prints loudness per bar and per frequency band of a rendered track (a stand-in for ears)."""
import sys, wave, numpy as np
from scipy import signal
w = wave.open(sys.argv[1]); sr = w.getframerate()
x = np.frombuffer(w.readframes(w.getnframes()), '<i2').reshape(-1, 2) / 32768
bar = 1.92
def band(lo, hi):
    return signal.sosfilt(signal.butter(4, [lo, hi], 'band', fs=sr, output='sos'), x.mean(1))
bands = {'sub 30-90': band(30, 90), 'bass 90-300': band(90, 300), 'mid 300-2k': band(300, 2000), 'hi 2k-8k': band(2000, 8000), 'air 8k-16k': band(8000, 16000)}
db = lambda v: 20 * np.log10(np.sqrt((v ** 2).mean()) + 1e-9)
print('bar  rms dB   ' + '  '.join(k.rjust(12) for k in bands))
for b in [0, 1, 2, 3, 9, 10, 11, 12, 13, 21, 22, 23, 24, 25]:
    i, j = int(b * bar * sr), int((b + 1) * bar * sr)
    if i < len(x): print(f'{b:3d} {db(x[i:j].mean(1)):7.1f}   ' + '  '.join(f'{db(v[i:j]):12.1f}' for v in bands.values()))
print('peak', round(float(np.abs(x).max()), 3), ' L/R corr', np.corrcoef(x[:, 0], x[:, 1])[0, 1].round(2))
