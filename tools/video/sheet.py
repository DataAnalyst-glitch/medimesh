"""Contact sheet of a recorded scene: one frame ~1.8 s after each highlight starts (beat starts + steps). usage: python sheet.py <scene> [t1 t2 ...] (seconds into the beat clock)"""
import json, subprocess, sys, os
sid = sys.argv[1]
W = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'work')
m = json.load(open(f'{W}/clips/scene_{sid}.json')); st = m['captureStartMs']
marks = {n: (t - st) / 1000 for n, t in m['marks']}
times = [float(x) for x in sys.argv[2:]] or [v + 2.2 for k, v in marks.items() if k.endswith(':s') and k.startswith('b:')]
files = []
for i, t in enumerate(times):
    f = f'{W}/sheet_{sid}_{i}.png'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{t:.2f}', '-i', f'{W}/clips/scene_{sid}.mkv', '-frames:v', '1', '-vf', 'crop=1908:938:6:6,scale=960:475', f], check=True)
    files.append(f)
if len(files) == 1:
    files.append(files[0])
cols = 2
rows = (len(files) + 1) // 2
subprocess.run(['ffmpeg', '-v', 'error', '-y', *sum([['-i', f] for f in files], []), '-filter_complex', f"xstack=inputs={len(files)}:layout=" + '|'.join(f"{(i % cols) * 960}_{(i // cols) * 475}" for i in range(len(files))), f'{W}/sheet_{sid}.png'], check=True)
print('times', [round(t, 1) for t in times], '->', f'{W}/sheet_{sid}.png')
