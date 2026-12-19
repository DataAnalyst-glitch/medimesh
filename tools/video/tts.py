#!/usr/bin/env python
"""Step 2 of the video pipeline: one AI-voice mp3 + word timings per beat, from script.json.
Skips beats whose text has not changed. Writes work/audio/<beat>.mp3|.json and work/durations.json.
Needs: pip install edge-tts. Run from anywhere: python tools/video/tts.py"""
import asyncio, hashlib, json, os, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
AUDIO = os.path.join(HERE, 'work', 'audio')
os.makedirs(AUDIO, exist_ok=True)
script = json.load(open(os.path.join(HERE, 'script.json'), encoding='utf-8'))


def seconds(path):
    r = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path], capture_output=True, text=True, check=True)
    return float(r.stdout.strip())


async def main():
    import edge_tts
    durations, total_words = {}, 0
    for sc in script['scenes']:
        for b in sc['beats']:
            mp3, js = (os.path.join(AUDIO, b['id'] + e) for e in ('.mp3', '.json'))
            tag = hashlib.sha1((b['say'] + script['voice'] + script['rate']).encode()).hexdigest()[:10]
            stamp = os.path.join(AUDIO, b['id'] + '.tag')
            if not (os.path.exists(mp3) and os.path.exists(js) and os.path.exists(stamp) and open(stamp).read() == tag):
                words = []
                comm = edge_tts.Communicate(b['say'], script['voice'], rate=script['rate'], boundary='WordBoundary')
                with open(mp3, 'wb') as f:
                    async for ch in comm.stream():
                        if ch['type'] == 'audio':
                            f.write(ch['data'])
                        elif ch['type'] == 'WordBoundary':
                            words.append((ch['text'], ch['offset'] / 1e7, (ch['offset'] + ch['duration']) / 1e7))
                json.dump(words, open(js, 'w', encoding='utf-8'))
                open(stamp, 'w').write(tag)
            durations[b['id']] = round(seconds(mp3), 2)
            total_words += len(b['say'].split())
        print(f"scene {sc['id']:>2} {sc['name']:<28} voice {sum(durations[b['id']] for b in sc['beats']):5.1f}s  budget {sc['budget']}s")
    json.dump(durations, open(os.path.join(HERE, 'work', 'durations.json'), 'w'), indent=1)
    print('total voice', round(sum(durations.values()), 1), 's,', total_words, 'words')

asyncio.run(main())
