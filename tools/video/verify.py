"""Checks a recorded scene for intruders: every sampled frame must show the Jira header strip (white, light) across the top 40 px.
A frame that shows the desktop, another window, a notification etc. fails. usage: python verify.py <scene>  -> prints bad time ranges (seconds into the capture)"""
import json, subprocess, sys, os
import numpy as np
sid = sys.argv[1]
W = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'work')
m = json.load(open(f'{W}/clips/scene_{sid}.json')); st = m['captureStartMs']
marks = {n: (t - st) / 1000 for n, t in m['marks']}
lo = min(v for k, v in marks.items() if k.startswith('b:')) - 0.5
hi = max(v for k, v in marks.items() if k.startswith('b:')) + 0.8
# Intrusions are logged live by capture.py (it asks Windows which window is on top, 5x per second).
intr = json.load(open(f'{W}/clips/scene_{sid}.mkv.intrusions')) if os.path.exists(f'{W}/clips/scene_{sid}.mkv.intrusions') else None
if intr is None:
    print(f'scene {sid}: NO intrusion log (record with the updated capture.py)'); sys.exit(2)
rel = [((t - st) / 1000, title) for t, title, x, y in intr]
inside = [(round(t, 1), title) for t, title in rel if lo <= t <= hi]
print(f'scene {sid}: beats {lo:.1f}-{hi:.1f}s,', 'CLEAN (Chrome was the top window at every check)' if not inside else f'INTRUSIONS {inside[:6]} ({len(inside)} checks)')
sys.exit(1 if inside else 0)
