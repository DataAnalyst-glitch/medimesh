// Turns a small scene spec into the exact list of browser_batch actions to run while the screen capture records.
// Why: every wait inside ONE batch is exact, so on-screen steps line up with the narration lengths in work/durations.json.
// Coordinates in a spec are CSS pixels of the 1920x950 page (read from stills); clicks are converted to the tool's
// 1568x776 screenshot frame here.   Usage: node plan.mjs specs/scene2.json   -> prints {actions:[...], seconds:N}
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const spec = JSON.parse(fs.readFileSync(path.resolve(process.argv[2]), 'utf8'));
const durations = JSON.parse(fs.readFileSync(path.join(here, 'work', 'durations.json'), 'utf8'));
const TAB = spec.tabId;
const FX = 1568 / 1920, FY = 776 / 950;
const GLIDE = 0.9, PAUSE = 0.65;               // cursor glide time, and the pause with the box showing BEFORE a click

const actions = [];
let t = 0;                                       // planned seconds (excludes tool overhead, which only makes beats longer)
const js = (text) => actions.push({ name: 'javascript_tool', input: { action: 'javascript_exec', tabId: TAB, text } });
const wait = (s) => { let left = s; while (left > 0.001) { const d = Math.min(left, 10); actions.push({ name: 'computer', input: { action: 'wait', duration: +d.toFixed(2), tabId: TAB } }); left -= d; } t += s; };
// The browser extension draws its own small arrow at the last action point and it cannot be hidden from the page.
// Parking it in the bottom-right corner (inside the 6 px edge that build.py crops away) keeps only OUR cursor visible.
const park = () => actions.push({ name: 'computer', input: { action: 'hover', coordinate: [1566, 775], tabId: TAB } });
const cx = (r) => Math.round(r[0] + r[2] / 2), cy = (r) => Math.round(r[1] + r[3] / 2);
const tool = (x, y) => [Math.round(x * FX), Math.round(y * FY)];

if (spec.startJs) js(spec.startJs);              // a continuation batch (same page, marks kept) starts with its own mark instead of a reset
if (!spec.continue) js("window.__mm.reset(); window.__mm.clear(); window.__mm.move(-80,-80); window.__mm.mark('scene:start')");
wait(spec.leadIn ?? 1.2);
for (const beat of spec.beats) {
  const need = (durations[beat.id] ?? 0) + 0.5;
  const t0 = t;
  js(`window.__mm.mark('b:${beat.id}:s')`);
  for (const s of beat.steps || []) {
    if (s.box) {
      const [x, y, w, h] = s.box, px = s.at ? s.at[0] : cx(s.box), py = s.at ? s.at[1] : cy(s.box);
      js(`window.__mm.move(${px},${py}); window.__mm.box({x:${x},y:${y},w:${w},h:${h}}, ${JSON.stringify(s.label || '')}); 1`);
      wait(GLIDE + PAUSE + (s.preHold || 0));
      if (s.click) {
        js(`window.__mm.ripple(${px},${py}); 1`);
        const [tx, ty] = tool(px, py);
        actions.push({ name: 'computer', input: { action: 'left_click', coordinate: [tx, ty], tabId: TAB, action_summary: s.summary || `Clicks ${s.label || 'the highlighted control'}` } });
        park();
      }
      wait(s.hold ?? 1);
      if (s.clearAfter) js('window.__mm.clear(); 1');
    } else if (s.type) {
      actions.push({ name: 'computer', input: { action: 'type', text: s.type, tabId: TAB, action_summary: s.summary || 'Types the question into the chat box' } });
      wait(s.hold ?? 0.5);
    } else if (s.key) {
      actions.push({ name: 'computer', input: { action: 'key', text: s.key, tabId: TAB, action_summary: s.summary || `Presses ${s.key}` } });
      wait(s.hold ?? 0.5);
    } else if (s.js) { js(s.js); wait(s.hold ?? 0.1); }
    else if (s.scroll) {                         // scroll the page: [x, y, direction, ticks] (css px position)
      const [sx, sy, dir, ticks] = s.scroll, [tx, ty] = tool(sx, sy);
      actions.push({ name: 'computer', input: { action: 'scroll', coordinate: [tx, ty], scroll_direction: dir, scroll_amount: ticks, tabId: TAB } });
      park(); wait(s.hold ?? 0.6);
    }
    else if (s.wait) wait(s.wait);
    else if (s.rawClick) {                      // a click with no highlight box (e.g. closing something)
      const [tx, ty] = tool(s.rawClick[0], s.rawClick[1]);
      actions.push({ name: 'computer', input: { action: 'left_click', coordinate: [tx, ty], tabId: TAB, action_summary: s.summary || 'Clicks' } });
      park();
      wait(s.hold ?? 0.5);
    }
  }
  const pad = need - (t - t0);
  if (pad > 0) wait(pad);
  js(`${beat.keepBox ? '' : 'window.__mm.clear(); '}window.__mm.mark('b:${beat.id}:e')`);
  wait(beat.gap ?? 0.3);
}
wait(spec.leadOut ?? 0.8);
js('window.__mm.dump()');
console.log(JSON.stringify({ seconds: +t.toFixed(1), actions }));
