// Injected into every page of the RECORDING browser (top frame only) so viewers can follow each click.
// It draws: a big arrow cursor, a coloured highlight box around the target, a "Step N - ..." label beside it,
// and a ripple at click time. Everything is pointer-events:none, so it never blocks the real page.
// Coordinates are page (viewport) pixels; the recorder gets them from Playwright's boundingBox().
(() => {
  if (window.top !== window || window.__mm) return;
  const LOWEST = 1e9;                                   // z-index above everything in Jira
  const css = `
    #mm-root{position:fixed;inset:0;z-index:${LOWEST};pointer-events:none;font-family:"Segoe UI",Arial,sans-serif}
    .mm-cursor{position:fixed;left:-60px;top:-60px;width:44px;height:44px;transition:left .8s cubic-bezier(.45,.05,.25,1),top .8s cubic-bezier(.45,.05,.25,1);filter:drop-shadow(0 4px 6px rgba(20,20,80,.45));z-index:3}
    .mm-box{position:fixed;border:5px solid #ff3d81;border-radius:14px;box-shadow:0 0 0 4px rgba(255,255,255,.85),0 0 28px 6px rgba(255,61,129,.55);opacity:0;transition:opacity .25s,left .3s,top .3s,width .3s,height .3s;z-index:1}
    .mm-box.on{opacity:1;animation:mm-pulse 1.1s ease-in-out infinite}
    @keyframes mm-pulse{0%,100%{box-shadow:0 0 0 4px rgba(255,255,255,.85),0 0 24px 4px rgba(255,61,129,.45)}50%{box-shadow:0 0 0 4px rgba(255,255,255,.95),0 0 38px 12px rgba(255,61,129,.7)}}
    .mm-label{position:fixed;padding:9px 16px;border-radius:999px;color:#fff;font-weight:700;font-size:21px;letter-spacing:.2px;white-space:nowrap;background:linear-gradient(90deg,#00b8c4,#3460ff 55%,#a33be6);box-shadow:0 8px 22px rgba(40,50,160,.4);border:3px solid #fff;opacity:0;transition:opacity .25s;z-index:2}
    .mm-label.on{opacity:1}
    .mm-ripple{position:fixed;width:20px;height:20px;margin:-10px 0 0 -10px;border-radius:50%;border:5px solid #3460ff;background:rgba(52,96,255,.25);animation:mm-rip .75s ease-out forwards;z-index:3}
    @keyframes mm-rip{from{transform:scale(.4);opacity:1}to{transform:scale(6);opacity:0}}`;
  const mount = () => {
    if (document.getElementById('mm-root') || !document.documentElement) return;
    const st = document.createElement('style'); st.textContent = css;
    const root = document.createElement('div'); root.id = 'mm-root';
    root.innerHTML = `<div class="mm-box"></div><div class="mm-label"></div>
      <svg class="mm-cursor" viewBox="0 0 24 24"><path d="M3 2l17 8.2-7.4 2.1L9.6 20z" fill="#fff" stroke="#1c1f63" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
    document.documentElement.append(st, root);
  };
  const el = (c) => document.querySelector('#mm-root ' + c);
  window.__mm = {
    ready: () => { mount(); return !!document.getElementById('mm-root'); },
    // Moves the fake cursor (CSS transition, ~0.8 s).
    move(x, y) { mount(); const c = el('.mm-cursor'); c.style.left = (x - 6) + 'px'; c.style.top = (y - 3) + 'px'; },
    // Draws the highlight box around {x,y,w,h} and a step label (placed above, else below, kept out of the bottom 10 px and off-screen edges).
    box(r, text) {
      mount(); const pad = 8, b = el('.mm-box'), l = el('.mm-label');
      Object.assign(b.style, { left: r.x - pad + 'px', top: r.y - pad + 'px', width: r.w + 2 * pad + 'px', height: r.h + 2 * pad + 'px' }); b.classList.add('on');
      if (text) {
        l.textContent = text; l.classList.add('on');
        const lw = l.offsetWidth, lh = l.offsetHeight, vw = innerWidth, vh = innerHeight;
        let lx = Math.min(Math.max(r.x - pad, 8), vw - lw - 8);
        let ly = r.y - pad - lh - 12;
        if (ly < 6) ly = r.y + r.h + pad + 12;
        if (ly + lh > vh - 6) ly = Math.max(6, r.y - pad - lh - 12);
        Object.assign(l.style, { left: lx + 'px', top: ly + 'px' });
      } else l.classList.remove('on');
    },
    clear() { mount(); el('.mm-box').classList.remove('on'); el('.mm-label').classList.remove('on'); },
    // Wall-clock marks (Date.now) so the build step can line narration up with the screen capture.
    log: [],
    mark(n) { const t = Date.now(); this.log.push([n, t]); return t; },
    dump() { return JSON.stringify(this.log); },
    reset() { this.log = []; return 'reset'; },
    ripple(x, y) { mount(); const d = document.createElement('div'); d.className = 'mm-ripple'; d.style.left = x + 'px'; d.style.top = y + 'px'; el('.mm-cursor').before(d); setTimeout(() => d.remove(), 900); }
  };
  document.addEventListener('DOMContentLoaded', mount);
  mount();
})();
