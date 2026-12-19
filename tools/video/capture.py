#!/usr/bin/env python
"""Screen capture of the Chrome PAGE VIEWPORT only (1920x950 at screen offset 108,165), 30 fps, cursor hidden.
Stops cleanly (finalised file) when the file '<out>.stop' appears, or after max seconds.
The wall-clock start (epoch ms) is written to '<out>.start' so page marks (Date.now) can be lined up with video time.
usage: python capture.py <out.mkv> [max_seconds]      stop it with:  touch <out.mkv>.stop"""
import ctypes, ctypes.wintypes as wt, json, os, subprocess, sys, threading, time
out = sys.argv[1]; limit = float(sys.argv[2]) if len(sys.argv) > 2 else 180
# Watchdog: every 0.2 s ask Windows which window is on top at a few points of the capture region. Anything that is not the
# Chrome window (another app, the desktop, a notification) is logged with its time to '<out>.intrusions'.
user32 = ctypes.windll.user32
user32.SetProcessDPIAware()
POINTS = [(300, 400), (1300, 400), (1900, 700), (2000, 250), (1200, 1000), (400, 1050)]
intrusions = []
def title_of(h):
    n = user32.GetWindowTextLengthW(h); b = ctypes.create_unicode_buffer(n + 1); user32.GetWindowTextW(h, b, n + 1); return b.value
def watch(stop):
    while not stop.is_set():
        for (x, y) in POINTS:
            h = user32.WindowFromPoint(wt.POINT(x, y)); root = user32.GetAncestor(h, 2) if h else 0
            t = title_of(root) if root else ''
            if 'Google Chrome' not in t:
                intrusions.append((int(time.time() * 1000), t or '(no title)', x, y)); break
        time.sleep(0.2)
for ext in ('.stop', '.start', '.intrusions'):
    if os.path.exists(out + ext): os.remove(out + ext)
open(out + '.start', 'w').write(str(int(time.time() * 1000)))
p = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'gdigrab', '-use_wallclock_as_timestamps', '1', '-framerate', '30', '-draw_mouse', '0',
                      '-offset_x', '108', '-offset_y', '165', '-video_size', '1920x950', '-i', 'desktop', '-vf', 'format=yuv420p',
                      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '14', '-f', 'matroska', out], stdin=subprocess.PIPE)
stop_evt = threading.Event()
threading.Thread(target=watch, args=(stop_evt,), daemon=True).start()
t0 = time.time()
while p.poll() is None and time.time() - t0 < limit and not os.path.exists(out + '.stop'):
    time.sleep(0.2)
if p.poll() is None:
    p.stdin.write(b'q'); p.stdin.flush(); p.wait(timeout=20)
stop_evt.set()
json.dump(intrusions, open(out + '.intrusions', 'w'))
print('capture finished', round(time.time() - t0, 1), 's')
