// One-time helper: opens a dedicated Chrome profile so the PRESENTER can sign in to the two Jira sites by hand.
// This script never types or stores a password. It only watches until both sites answer "who am I" and then exits.
// The profile folder (tools/video/.profile) is git-ignored.
import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SITES = ['YOUR-PROD-SITE.atlassian.net', 'YOUR-DEV-SITE.atlassian.net'];

const context = await chromium.launchPersistentContext(path.join(here, '.profile'), {
  channel: 'chrome',                       // the real Chrome install (more compatible with Google sign-in than bundled Chromium)
  headless: false,
  viewport: null,
  ignoreDefaultArgs: ['--enable-automation'],
  args: ['--disable-blink-features=AutomationControlled', '--window-size=1400,900']
});

// One tab per site, so the person can sign in to each.
const pages = [];
for (const site of SITES) {
  const page = context.pages()[pages.length] || await context.newPage();
  await page.goto(`https://${site}/jira/projects`).catch(() => {});
  pages.push(page);
}

// Poll "who am I" on each site (a read-only call) until both are signed in, up to 15 minutes.
const deadline = Date.now() + 15 * 60 * 1000;
const done = new Set();
while (done.size < SITES.length && Date.now() < deadline) {
  for (let i = 0; i < SITES.length; i++) {
    if (done.has(SITES[i])) continue;
    try {
      const ok = await pages[i].evaluate(async (site) => {
        if (location.hostname !== site) return false;
        const r = await fetch('/rest/api/3/myself', { headers: { Accept: 'application/json' } });
        return r.ok;
      }, SITES[i]);
      if (ok) { done.add(SITES[i]); console.log('signed in:', SITES[i]); }
    } catch { /* the page is mid-navigation (login redirects); try again */ }
  }
  await new Promise((r) => setTimeout(r, 2000));
}
console.log(done.size === SITES.length ? 'LOGIN_OK' : 'LOGIN_TIMEOUT');
await context.close();
process.exit(done.size === SITES.length ? 0 : 1);
