// Renders the 1280x720 colourful LIGHT YouTube thumbnail -> work/out/thumbnail.png (text only, no app imagery, no personal data).
import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const html = `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}
body{width:1280px;height:720px;overflow:hidden;font-family:"Segoe UI",Arial,sans-serif;color:#1c1f63;position:relative;display:flex;align-items:center;justify-content:center;
background:radial-gradient(circle at 12% 18%,#ffd9e6,transparent 45%),radial-gradient(circle at 88% 20%,#cfe3ff,transparent 45%),radial-gradient(circle at 70% 92%,#d8f7ea,transparent 45%),#fff8f2}
.card{background:rgba(255,255,255,.86);border:5px solid #fff;border-radius:44px;padding:50px 70px;text-align:center;box-shadow:0 26px 70px rgba(60,70,180,.28);width:1120px}
h1{font-size:132px;font-weight:900;letter-spacing:-2px;background:linear-gradient(90deg,#00b8c4,#3460ff 55%,#a33be6);-webkit-background-clip:text;color:transparent;line-height:1.05}
p{font-size:50px;font-weight:700;margin-top:14px;color:#2a2f86}
.pills{display:flex;gap:14px;justify-content:center;margin-top:30px}
.pill{padding:10px 26px;border-radius:999px;color:#fff;font-weight:800;font-size:34px;border:3px solid #fff;box-shadow:0 6px 16px rgba(40,50,160,.3)}
</style><div class="card"><h1>MediMesh</h1><p>The right equipment may be one hospital away.</p>
<div class="pills"><span class="pill" style="background:#ff7a3d">Jira</span><span class="pill" style="background:#ee2e7a">Rovo agent</span><span class="pill" style="background:#12a566">Teamwork Graph</span><span class="pill" style="background:#2f5bff">Forge</span></div></div>`;
const b = await chromium.launch({ channel: 'chrome', headless: true });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.setContent(html);
await p.screenshot({ path: path.join(here, 'work', 'out', 'thumbnail.png') });
await b.close();
