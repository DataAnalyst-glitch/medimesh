// Renders the colourful LIGHT text cards (hook, title, closing) as 1920x950 PNGs.
// They are plain text cards: they never imitate the app. Real app screens come from record.mjs.
// Run: node cards.mjs   -> work/cards/<beat>.png  (the bottom caption band is added later by build.py)
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, 'work', 'cards');
fs.mkdirSync(out, { recursive: true });

const page = (bg, inner) => `<!doctype html><meta charset="utf-8"><style>
  *{box-sizing:border-box;margin:0}
  body{width:1920px;height:950px;overflow:hidden;font-family:"Segoe UI",Arial,sans-serif;color:#1c1f63;background:${bg};display:flex;align-items:center;justify-content:center;position:relative}
  .blob{position:absolute;border-radius:50%;filter:blur(8px);opacity:.55}
  .card{position:relative;z-index:2;background:rgba(255,255,255,.82);border:4px solid #fff;border-radius:48px;padding:70px 90px;box-shadow:0 30px 80px rgba(60,70,180,.25);text-align:center;max-width:1560px}
  .big{font-size:104px;font-weight:800;line-height:1.08;letter-spacing:-1px}
  .sub{font-size:52px;font-weight:600;margin-top:30px;color:#3a3f9a;line-height:1.25}
  .icons{font-size:130px;line-height:1.35;margin-bottom:14px}
  .grad{background:linear-gradient(90deg,#00b8c4,#3460ff 55%,#a33be6);-webkit-background-clip:text;color:transparent}
  .pills{display:flex;gap:18px;justify-content:center;margin-top:46px;flex-wrap:wrap}
  .pill{padding:12px 30px;border-radius:999px;color:#fff;font-weight:700;font-size:38px;box-shadow:0 8px 20px rgba(40,50,160,.3);border:3px solid #fff}
  .foot{position:absolute;bottom:34px;left:0;right:0;text-align:center;font-size:30px;color:#4a4f9c;font-weight:600;z-index:2}
</style>
<div class="blob" style="width:620px;height:620px;left:-140px;top:-160px;background:#ffd0e4"></div>
<div class="blob" style="width:700px;height:700px;right:-180px;bottom:-240px;background:#c9f0ff"></div>
<div class="blob" style="width:420px;height:420px;right:220px;top:-120px;background:#e4d4ff"></div>
${inner}`;

const pills = '<div class="pills"><span class="pill" style="background:#ff7043">Jira</span><span class="pill" style="background:#ff4081">Rovo agent</span><span class="pill" style="background:#00b85c">Teamwork Graph</span><span class="pill" style="background:#3460ff">Forge</span></div>';

const CARDS = {
  '1a': page('linear-gradient(135deg,#fff1f5,#ffe3d6)', `<div class="card"><div class="icons">🏥 🫁</div><div class="big">An ICU needs a<br><span class="grad">portable ventilator</span></div><div class="sub">A patient is waiting. Minutes matter.</div></div>`),
  '1b': page('linear-gradient(135deg,#eaf6ff,#f1e8ff)', `<div class="card"><div class="icons">🏥 ➜ 🏥</div><div class="big">Another hospital has one<br><span class="grad">sitting idle</span></div><div class="sub">Nobody knows. Phone calls. Group chats. 📞 💬</div></div>`),
  '1c': page('linear-gradient(135deg,#fff8e1,#ffe9ec)', `<div class="card"><div class="icons">⚠️</div><div class="big">Recalled? Expired?<br><span class="grad">Using it is dangerous.</span></div><div class="sub">Unsafe equipment must never be proposed.</div></div>`),
  '1e': page('linear-gradient(135deg,#e6fbff,#f3e8ff 55%,#ffe8f1)', `<div class="card"><div class="big grad" style="font-size:150px">MediMesh</div><div class="sub" style="font-size:60px">The right equipment may be<br>one hospital away.</div>${pills}</div><div class="foot">Narration is an AI-generated voice. Screens are real captures. Hospitals and items are fictional sample data.</div>`),
  '10a': page('linear-gradient(135deg,#e6fbff,#f3e8ff 55%,#ffe8f1)', `<div class="card"><div class="big"><span class="grad">AI suggests.</span><br>Humans decide.</div>${pills}<div class="sub" style="font-size:40px;margin-top:40px">Sample data is fictional. FHIR-ready is unit-tested only.</div></div><div class="foot">Narration is an AI-generated voice. Screens are real captures from live Jira sites.</div>`)
};

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1920, height: 950 } });
const pg = await ctx.newPage();
for (const [id, html] of Object.entries(CARDS)) {
  await pg.setContent(html);
  await pg.screenshot({ path: path.join(out, id + '.png') });
  console.log('card', id);
}
await browser.close();
