// Recording library: a persistent signed-in Chrome profile, one video per scene, and "beats" that tie the
// on-screen action to the narration. Nothing here types a password; the profile is signed in by hand once (login.mjs).
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const here = path.dirname(fileURLToPath(import.meta.url));
export const WORK = path.join(here, 'work');
export const SITES = {
  prod: { host: 'YOUR-PROD-SITE.atlassian.net', app: '/jira/apps/YOUR-APP-ID/YOUR-ENVIRONMENT-ID' },
  dev: { host: 'YOUR-DEV-SITE.atlassian.net', app: '/jira/apps/YOUR-APP-ID/YOUR-ENVIRONMENT-ID' }
};
export const appUrl = (site) => `https://${SITES[site].host}${SITES[site].app}`;
export const VIEW = { width: 1920, height: 950 };   // the page area; build.py adds a 130 px caption band underneath (1920x1080)
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const overlay = fs.readFileSync(path.join(here, 'overlay.js'), 'utf8');
const durations = fs.existsSync(path.join(WORK, 'durations.json')) ? JSON.parse(fs.readFileSync(path.join(WORK, 'durations.json'), 'utf8')) : {};

// Opens the signed-in profile. `record:false` is used by pre-flight (no video files).
export async function open({ record = true, scale = 1 } = {}) {
  const raw = path.join(WORK, 'raw');
  fs.mkdirSync(raw, { recursive: true });
  const ctx = await chromium.launchPersistentContext(path.join(here, '.profile'), {
    channel: 'chrome', headless: false,
    viewport: { width: Math.round(VIEW.width / scale), height: Math.round(VIEW.height / scale) },
    deviceScaleFactor: scale,
    ignoreDefaultArgs: ['--enable-automation'],
    args: ['--disable-blink-features=AutomationControlled', '--hide-scrollbars', '--disable-infobars'],
    ...(record ? { recordVideo: { dir: raw, size: VIEW } } : {})
  });
  await ctx.addInitScript(overlay);
  return ctx;
}

// The Custom UI of the app lives in a cross-origin iframe. Returns a locator root for it.
export function appFrame(page) {
  return page.frameLocator('iframe[src*="forge"], iframe[src*="atl-paas"], iframe[data-testid*="forge"], iframe[title*="MediMesh"]').first();
}

export class Scene {
  constructor(ctx, page, id, site) { this.ctx = ctx; this.page = page; this.id = id; this.site = site; this.t0 = Date.now(); this.beats = []; this.marks = {}; }
  now() { return (Date.now() - this.t0) / 1000; }

  // A beat = one narration line + the actions that go with it. It lasts at least as long as the voice line (+0.5 s).
  async beat(id, fn) {
    const start = this.now();
    const need = (durations[id] ?? 0) + 0.5;
    this.beats.push({ id, start: +start.toFixed(2) });
    const b = this.beats.at(-1);
    try { await fn?.(); }
    finally {
      const left = start + need - this.now();
      if (left > 0) await sleep(left * 1000);
      b.end = +this.now().toFixed(2);
    }
  }

  // Shows the highlight box + step label around `target` (a Locator or {x,y,w,h}); optionally clicks it.
  async point(target, label, { click = false, hover = false, hold = 900, pause = 650, dblClear = true } = {}) {
    const rect = target.boundingBox ? await target.boundingBox() : target;
    if (!rect) throw new Error('target not visible: ' + label);
    const cx = Math.round(rect.x + Math.min(rect.width, 400) / 2 * (rect.width > 400 ? 0.5 : 1)), cy = Math.round(rect.y + rect.height / 2);
    const r = { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
    await this.page.evaluate(([x, y]) => window.__mm.move(x, y), [cx, cy]);
    await sleep(900);                                              // the cursor glides in
    await this.page.evaluate(([rr, t]) => window.__mm.box(rr, t), [r, label]);
    await this.page.mouse.move(cx, cy);                            // a real hover so hover styles show
    await sleep(pause);                                            // a short pause BEFORE the click so viewers can follow
    if (click) {
      await this.page.evaluate(([x, y]) => window.__mm.ripple(x, y), [cx, cy]);
      await this.page.mouse.click(cx, cy);
    }
    await sleep(hold);
  }
  async clear() { await this.page.evaluate(() => window.__mm.clear()); }

  // Waits until `fn` (evaluated in Node) is truthy; throws after `timeout` ms.
  async until(fn, timeout = 30000, what = 'condition') {
    const end = Date.now() + timeout;
    while (Date.now() < end) { if (await fn().catch(() => false)) return; await sleep(250); }
    throw new Error('timeout waiting for ' + what);
  }

  async close() {
    const video = this.page.video();
    await this.page.close();
    const clips = path.join(WORK, 'clips');
    fs.mkdirSync(clips, { recursive: true });
    const dest = path.join(clips, `scene_${this.id}.webm`);
    await video.saveAs(dest);
    fs.writeFileSync(path.join(clips, `scene_${this.id}.json`), JSON.stringify({ beats: this.beats, marks: this.marks }, null, 1));
    return dest;
  }
}

export async function newScene(ctx, id, site, url) {
  const page = await ctx.newPage();
  const scene = new Scene(ctx, page, id, site);
  await page.goto(url || appUrl(site), { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => window.__mm?.ready());
  return scene;
}
