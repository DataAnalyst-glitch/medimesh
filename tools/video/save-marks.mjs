// Saves the marks printed by the last batch (window.__mm.dump()) next to the capture of that scene.
// Usage: node save-marks.mjs <sceneId> '<json from dump>'   (the capture work/clips/scene_<id>.mkv must exist)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const [id, json] = process.argv.slice(2);
const clips = path.join(here, 'work', 'clips');
const start = Number(fs.readFileSync(path.join(clips, `scene_${id}.mkv.start`), 'utf8').trim());
const marks = JSON.parse(json);
fs.writeFileSync(path.join(clips, `scene_${id}.json`), JSON.stringify({ captureStartMs: start, marks }, null, 1));
console.log('saved', marks.length, 'marks for scene', id);
