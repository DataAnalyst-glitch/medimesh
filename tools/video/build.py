#!/usr/bin/env python
"""Step 4 of the video pipeline: assembles the recorded scene clips + card images + AI voice into ONE 1080p mp4,
with burned captions (in a 130 px band under the app screen, so they never cover the UI) and a matching SRT.

Inputs  (all under tools/video/work): clips/scene_N.webm + scene_N.json (beat start times), cards/<beat>.png,
        audio/<beat>.mp3 + .json (voice and word timings), plus script.json.
Outputs: work/out/MediMesh_demo.mp4, docs/demo.srt (same timings), work/timeline.json (per-scene timings).
Run:    python tools/video/build.py          (needs ffmpeg/ffprobe on PATH)
"""
import json, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(HERE, 'work')
SEG = os.path.join(WORK, 'seg')
OUT = os.path.join(WORK, 'out')
SRT_DOCS = os.path.abspath(os.path.join(HERE, '..', '..', 'docs', 'demo.srt'))
for d in (SEG, OUT):
    os.makedirs(d, exist_ok=True)
script = json.load(open(os.path.join(HERE, 'script.json'), encoding='utf-8'))
W, H_PAGE, H = 1920, 950, 1080
FPS = 25
LEAD, TAIL = 0.3, 0.4          # silence around a card's voice line
CLIP_PAD_IN, CLIP_PAD_OUT = 0.3, 0.3
CAPTURE_LAG = float(os.environ.get('CAPTURE_LAG', '0'))   # seconds the screen capture starts later than its .start stamp (calibrated from the proof test: ~0)
BAND = '0xeef0ff'
TRIMS = json.load(open(os.path.join(HERE, 'trims.json'))) if os.path.exists(os.path.join(HERE, 'trims.json')) else {}
CARD_BEATS = {'1a', '1b', '1c', '1e', '10a'}   # beats shown as a text card (all other beats come from a recorded scene clip)


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        print(' '.join(cmd)[:300]); print(r.stderr[-1500:]); sys.exit(1)


def seconds(p):
    r = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', p], capture_output=True, text=True, check=True)
    return float(r.stdout.strip())


def voice(b):
    return os.path.join(WORK, 'audio', b + '.mp3')


def frame_filter():
    # app/card picture is 1920x950; add the caption band below it and a thin gradient-blue divider line
    return f"scale={W}:{H_PAGE},pad={W}:{H}:0:0:color={BAND},drawbox=x=0:y={H_PAGE}:w={W}:h=4:color=0x3460ff:t=fill,format=yuv420p,fps={FPS}"


def audio_graph(placed, dur):
    """placed = [(beat, start_seconds)] -> an ffmpeg filter graph mixing each voice line at its start time."""
    ins, parts = [], []
    for k, (b, st) in enumerate(placed):
        ins += ['-i', voice(b)]
        parts.append(f"[{k + 1}:a]adelay={int(st * 1000)}|{int(st * 1000)}[a{k}]")
    mix = ''.join(f'[a{k}]' for k in range(len(placed)))
    parts.append(f"{mix}amix=inputs={len(placed)}:normalize=0:dropout_transition=0,apad=whole_dur={dur:.3f}[aout]")
    return ins, ';'.join(parts)


segments, timeline, cues = [], [], []   # cues = (beat, absolute start)
t = 0.0
for sc in script['scenes']:
    recorded = [b for b in sc['beats'] if b['id'] not in CARD_BEATS]
    scene_start = t
    i = 0
    beats = sc['beats']
    while i < len(beats):
        b = beats[i]
        if b['id'] in CARD_BEATS:
            dur = seconds(voice(b['id'])) + LEAD + TAIL
            frames = int(dur * FPS)
            out = os.path.join(SEG, f"seg_{len(segments):02d}_{b['id']}.mp4")
            png = os.path.join(WORK, 'cards', b['id'] + '.png')
            ins, graph = audio_graph([(b['id'], LEAD)], dur)
            vf = f"scale={W*2}:{H_PAGE*2},zoompan=z='1+0.035*on/{frames}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s={W}x{H_PAGE}:fps={FPS},{frame_filter()}"
            run(['ffmpeg', '-v', 'error', '-y', '-loop', '1', '-t', f'{dur:.2f}', '-i', png, *ins, '-filter_complex', f"[0:v]{vf}[v];{graph}", '-map', '[v]', '-map', '[aout]', '-t', f'{dur:.2f}', '-r', str(FPS), '-c:v', 'libx264', '-crf', '14', '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', out])
            segments.append(out); cues.append((b['id'], t + LEAD)); t += seconds(out); i += 1
        else:
            # one recorded clip covers the run of consecutive non-card beats of this scene
            # a beat may name its own recording with "clip" (default: the scene id); consecutive beats of the same clip share one segment
            clip = str(b.get('clip', sc['id']))
            run_beats = []
            while i < len(beats) and beats[i]['id'] not in CARD_BEATS and str(beats[i].get('clip', sc['id'])) == clip:
                run_beats.append(beats[i]); i += 1
            meta = json.load(open(os.path.join(WORK, 'clips', f"scene_{clip}.json"), encoding='utf-8'))
            marks = {name: ms for name, ms in meta['marks']}
            rel = lambda name: (marks[name] - meta['captureStartMs']) / 1000 - CAPTURE_LAG   # seconds into the capture
            first_s, last_e = rel(f"b:{run_beats[0]['id']}:s"), rel(f"b:{run_beats[-1]['id']}:e")
            ss = max(first_s - CLIP_PAD_IN, 0)
            dur = last_e + CLIP_PAD_OUT - ss
            placed = [(rb['id'], rel(f"b:{rb['id']}:s") - ss + 0.05) for rb in run_beats]
            # cuts: footage between two times is dropped, and every voice line that starts after a cut moves earlier by the same amount.
            #  1) the time-lapse cut (marks cut:s / cut:e, e.g. while the Rovo agent thinks)
            #  2) idle holds trimmed from trims.json: {"<beat>": [[from, to]]} in seconds after the start of that beat
            cuts = []
            if 'cut:s' in marks and 'cut:e' in marks:
                cuts.append((rel('cut:s') - ss, rel('cut:e') - ss + 0.25))
            for rb in run_beats:
                for a_, b2 in TRIMS.get(rb['id'], []):
                    cuts.append((rel(f"b:{rb['id']}:s") - ss + a_, rel(f"b:{rb['id']}:s") - ss + b2))
            cuts.sort()
            cut_total = sum(ce - cs for cs, ce in cuts)
            placed = [(b_, st - sum(ce - cs for cs, ce in cuts if st > ce)) for b_, st in placed]
            dur -= cut_total
            out = os.path.join(SEG, f"seg_{len(segments):02d}_scene{clip}.mp4")
            ins, graph = audio_graph(placed, dur)
            # the capture is the page viewport; crop the 6 px edge (the extension draws a thin orange frame there) and scale back to 1920x950
            run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{ss:.3f}', '-t', f'{dur + cut_total:.3f}', '-i', os.path.join(WORK, 'clips', f"scene_{clip}.mkv"), *ins, '-filter_complex', f"[0:v]{('select=' + chr(39) + 'not(' + '+'.join('between(t,%.3f,%.3f)' % c for c in cuts) + ')' + chr(39) + ',setpts=N/FRAME_RATE/TB,') if cuts else ''}crop=1908:938:6:6,scale={W}:{H_PAGE},{frame_filter()}[v];{graph}", '-map', '[v]', '-map', '[aout]', '-t', f'{dur:.3f}', '-r', str(FPS), '-c:v', 'libx264', '-crf', '14', '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', out])
            segments.append(out)
            for (bid, st) in placed:
                cues.append((bid, t + st))
            t += seconds(out)
    timeline.append({'scene': sc['id'], 'name': sc['name'], 'start': round(scene_start, 1), 'end': round(t, 1), 'budget': sc['budget']})
    print(f"scene {sc['id']:>2} {sc['name']:<28} {scene_start:6.1f} - {t:6.1f}  ({t - scene_start:4.1f}s, budget {sc['budget']}s)")


# ---- captions: word timings -> cues of at most 2 lines x 46 characters ----
def stamp(x):
    ms = int(round(x * 1000)); return f'{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}'


def wrap(text, width=46):
    lines, line = [], ''
    for w in text.split():
        if line and len(line) + 1 + len(w) > width: lines.append(line); line = w
        else: line = (line + ' ' + w).strip()
    lines.append(line); return lines


def with_punct(words, say):
    toks = say.split(); flat = []
    for text, a, b in words:
        parts = text.split(); step = (b - a) / max(len(parts), 1)
        flat += [(p, a + k * step, a + (k + 1) * step) for k, p in enumerate(parts)]
    return [(tk, w[1], w[2]) for tk, w in zip(toks, flat)] if len(toks) == len(flat) else flat


say_of = {b['id']: b['say'] for sc in script['scenes'] for b in sc['beats']}
srt = []
for bid, start in cues:
    words = with_punct(json.load(open(os.path.join(WORK, 'audio', bid + '.json'), encoding='utf-8')), say_of[bid])
    cur = []
    def flush():
        if cur:
            srt.append([start + cur[0][1], start + cur[-1][2], '\n'.join(wrap(' '.join(w[0] for w in cur)))]); cur.clear()
    for w in words:
        if cur and len(wrap(' '.join(x[0] for x in cur + [w]))) > 2: flush()
        cur.append(w)
        if w[0].endswith(('.', '?', '!')) and len(' '.join(x[0] for x in cur)) > 18: flush()
    flush()
for a, b in zip(srt, srt[1:]):
    a[1] = min(a[1] + 0.2, b[0] - 0.02)
srt_text = ''.join(f'{n}\n{stamp(a)} --> {stamp(b)}\n{x}\n\n' for n, (a, b, x) in enumerate(srt, 1))
open(os.path.join(WORK, 'captions.srt'), 'w', encoding='utf-8', newline='\n').write(srt_text)
open(SRT_DOCS, 'w', encoding='utf-8', newline='\n').write(srt_text)

# ---- the ONE final render: join the segments, burn the captions into the band ----
lst = os.path.join(WORK, 'segments.txt')
open(lst, 'w', encoding='utf-8').write(''.join("file '" + s.replace('\\', '/') + "'\n" for s in segments))
style = "Fontname=Segoe UI,Bold=1,Fontsize=36,PrimaryColour=&H631F1C&,OutlineColour=&HFFFFFF&,Outline=0,Shadow=0,Alignment=2,MarginV=20,MarginL=60,MarginR=60,PlayResX=1920,PlayResY=1080"
final = os.path.join(OUT, 'MediMesh_demo.mp4')
r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', 'segments.txt', '-vf', f"subtitles=captions.srt:force_style='{style}'", '-c:v', 'libx264', '-crf', '18', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', final], cwd=WORK, capture_output=True, text=True)
if r.returncode != 0:
    print(r.stderr[-2000:]); sys.exit(1)
json.dump(timeline, open(os.path.join(WORK, 'timeline.json'), 'w'), indent=1)
total = seconds(final)
print(f'wrote {final}  {total:.1f}s ({int(total // 60)}:{total % 60:04.1f})  cues {len(srt)}')
if total > 265: print('WARNING: over the 4:25 hard cap')
