"""Writes the narration marks of the Judge Tour scene from the moments each tour stage appears in the capture.
The tour's own timing is fixed by the app (each stage holds for a set time), so the stage start times are read from the
video: the caption bar at the bottom changes. usage: python stages.py 4 b=13.5 c=15.9 c2=21.0 d=26.5 e=30.7 f=37.4 g=41.6
(times in seconds of the capture; find them with: python stages.py 4 --scan)"""
import json, os, subprocess, sys
import numpy as np
sid = sys.argv[1]
W = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'work')
meta = json.load(open(f'{W}/clips/scene_{sid}.json'))
if sys.argv[2] == '--scan':
    marks = {n: (t - meta['captureStartMs']) / 1000 for n, t in meta['marks']}
    lo, hi = marks['b:tour:s'] - 8, marks['b:tour:e'] + 1
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-ss', f'{lo:.1f}', '-t', f'{hi - lo:.1f}', '-i', f'{W}/clips/scene_{sid}.mkv', '-vf', 'fps=10,crop=1908:938:6:6,crop=780:70:1120:840,format=gray', '-f', 'rawvideo', '-'], capture_output=True).stdout
    fr = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 70, 780).astype(int)
    for i in range(1, len(fr)):
        v = np.abs(fr[i] - fr[i - 1]).mean()
        if v > 8: print(round(lo + i / 10, 1), round(v, 1))
    sys.exit(0)
durations = json.load(open(f'{W}/durations.json'))
st = meta['captureStartMs']
for arg in sys.argv[2:]:
    beat, t = arg.split('=')
    bid = '4' + beat
    s = float(t) + 0.15
    meta['marks'] = [m for m in meta['marks'] if not m[0].startswith(f'b:{bid}:')]
    meta['marks'] += [[f'b:{bid}:s', st + s * 1000], [f'b:{bid}:e', st + (s + durations[bid] + 0.4) * 1000]]
json.dump(meta, open(f'{W}/clips/scene_{sid}.json', 'w'), indent=1)
print('stage marks written')
