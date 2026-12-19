import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke, router } from '@forge/bridge';
import Stage, { iconFor } from './Stage.jsx';
import Setup from './Setup.jsx';

// ---- Theme: "light" = Clinical Glass (default), "dark" = Command Center. Saved per viewer. ----
// localStorage can throw inside a sandboxed iframe, so every access is wrapped and an in-memory copy is the fallback.
const THEME_KEY = 'medimesh-theme';
let memoryTheme = null;
export const readTheme = () => {
  try { const v = window.localStorage.getItem(THEME_KEY); if (v === 'light' || v === 'dark') return v; } catch (e) { /* storage blocked */ }
  return memoryTheme || 'light';
};
const saveTheme = (t) => { memoryTheme = t; try { window.localStorage.setItem(THEME_KEY, t); } catch (e) { /* kept in memory only */ } };

const EMPTY_VIEW = { steps: [], shown: 0, mode: 'normal' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const statusLabel = (t) => (t.done ? 'Done' : t.status && t.status !== 'To Do' ? 'In Progress' : 'To Do');

// 3D tilt on hover: sets CSS variables directly (no React re-render).
const tilt = (e) => {
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  el.style.setProperty('--rx', `${(-(e.clientY - r.top) / r.height + 0.5) * 6}deg`);
  el.style.setProperty('--ry', `${((e.clientX - r.left) / r.width - 0.5) * 8}deg`);
};
const untilt = (e) => { e.currentTarget.style.setProperty('--rx', '0deg'); e.currentTarget.style.setProperty('--ry', '0deg'); };

const Skeleton = ({ lines = 3 }) => (
  <div aria-busy="true" aria-label="Loading">{Array.from({ length: lines }, (_, i) => <div key={i} className="skel" style={{ width: `${90 - i * 14}%` }} />)}</div>
);

function Chip({ code }) {
  return <span className={`chip chip-${code}`}>{code.replace('_', ' ')}</span>;
}

export default function App() {
  const [net, setNet] = useState(null);
  const [netErr, setNetErr] = useState(null);
  const [setupMsg, setSetupMsg] = useState(null); // friendly guidance when the project is missing (never an error)
  const [showSetup, setShowSetup] = useState(false);
  const [setupTick, setSetupTick] = useState(0); // bumped to make the Get started panel re-read its live status
  const [all, setAll] = useState(null);
  const [needKey, setNeedKey] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(null);
  const [sel, setSel] = useState(0);
  const [view, setView] = useState(EMPTY_VIEW);
  const [complete, setComplete] = useState(false);
  const [sim, setSim] = useState(null);
  const [inspect, setInspect] = useState(null);
  const [sheet, setSheet] = useState(null); // { preview }
  const [approval, setApproval] = useState(null);
  const [status, setStatus] = useState(null);
  const [tour, setTour] = useState(null); // { caption, n }
  const [spot, setSpot] = useState(null);
  const [reduced, setReduced] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [theme, setThemeState] = useState(readTheme);
  const setTheme = (t) => { setThemeState(t); saveTheme(t); };
  useEffect(() => { document.documentElement.setAttribute('data-theme', theme); }, [theme]);
  const timers = useRef([]);
  const tourToken = useRef(0);
  const stageRef = useRef(null);
  const latest = useRef({ opts: [], sel: 0 });

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReduced(mq.matches);
    on(); mq.addEventListener('change', on);
    const vis = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', vis);
    return () => { mq.removeEventListener('change', on); document.removeEventListener('visibilitychange', vis); timers.current.forEach(clearTimeout); };
  }, []);

  const later = (fn, ms) => { const t = setTimeout(fn, ms); timers.current.push(t); return t; };
  const clearTimers = () => { timers.current.forEach(clearTimeout); timers.current = []; };

  // Hop-by-hop reveal. Resolves when the chain is complete.
  const animate = useCallback((steps) => new Promise((resolve) => {
    clearTimers();
    setComplete(false);
    if (reduced || steps.length === 0) {
      setView({ steps, shown: steps.length, mode: 'normal' });
      setComplete(steps.length > 0);
      resolve();
      return;
    }
    setView({ steps, shown: 0, mode: 'normal' });
    steps.forEach((_, i) => later(() => setView((v) => ({ ...v, shown: i + 1 })), 700 + i * 1500));
    later(() => { setComplete(true); resolve(); }, 700 + steps.length * 1500 + 600);
  }), [reduced]);

  const loadAll = async () => {
    setNetErr(null);
    setSetupTick((t) => t + 1);
    try {
      const [n, a] = await Promise.all([invoke('get-network', {}), invoke('find-relay', {})]);
      if (n.status === 'NEEDS_SETUP') { setNet(null); setSetupMsg(n.message); setAll(null); return; }
      setSetupMsg(null);
      if (n.status !== 'OK') setNetErr(n.message || 'Could not read the network.'); else setNet(n);
      if (a.status === 'OK') setAll(a);
    } catch (e) { setNetErr(String(e?.message || e)); }
  };
  useEffect(() => { loadAll(); }, []);

  const needs = useMemo(() => (net?.hospitals || []).flatMap((h) => h.resources.filter((r) => r.type === 'need').map((r) => ({ ...r, slug: h.slug, hospitalName: h.name }))), [net]);
  const plan = result?.plans?.[0] || null;
  const opts = useMemo(() => (plan ? [plan.recommended, ...plan.alternatives].filter(Boolean) : []), [plan]);
  const current = opts[sel];
  latest.current = { opts, sel };
  const needObj = needs.find((n) => n.key === needKey);

  const resetAll = () => { clearTimers(); setResult(null); setSeconds(null); setSel(0); setView(EMPTY_VIEW); setComplete(false); setSim(null); setApproval(null); setStatus(null); setSheet(null); setInspect(null); };
  const pickNeed = (key) => { resetAll(); setNeedKey(key); };

  const findRelay = async (key = needKey) => {
    setBusy(true); setResult(null); setSim(null); setApproval(null); setStatus(null);
    const t0 = performance.now();
    let r;
    try { r = await invoke('find-relay', { needKey: key }); } catch (e) { r = { status: 'ERROR', message: String(e?.message || e) }; }
    setSeconds(((performance.now() - t0) / 1000).toFixed(2));
    setResult(r); setBusy(false);
    const p = r.status === 'OK' ? r.plans?.[0] : null;
    const list = p ? [p.recommended, ...p.alternatives].filter(Boolean) : [];
    // Always play the Recommended option first (index 0); alternatives are played on demand.
    const i = 0;
    setSel(i);
    if (list.length) await animate(list[i].steps);
    return { list, index: i };
  };

  const choose = (i) => { setSel(i); setSim(null); setApproval(null); setStatus(null); animate(opts[i].steps); };

  const runWhatIf = async (slug, key = needKey) => {
    const h = net.hospitals.find((x) => x.slug === slug);
    if (!h || !key) return;
    clearTimers();
    const shownOpt = latest.current.opts[latest.current.sel];
    const r = await invoke('what-if', { hospital: h.name, needKey: key });
    if (r.status !== 'OK') { setSim({ slug, name: h.name, error: r.message }); return; }
    const c = r.changes?.[0];
    const affected = !!shownOpt && shownOpt.steps.some((s) => s.from === slug);
    if (affected) {
      setSim({ slug, name: h.name, phase: 'broken', summary: r.summary, change: c });
      setView({ steps: shownOpt.steps, shown: shownOpt.steps.length, mode: 'broken' });
      setComplete(false);
      await sleep(reduced ? 300 : 1700);
      if (c?.newBestPlan) { setSim({ slug, name: h.name, phase: 'rerouted', summary: r.summary, change: c }); await animate(c.newBestPlan.steps); }
      else { setSim({ slug, name: h.name, phase: 'lost', summary: r.summary, change: c }); setView(EMPTY_VIEW); }
    } else {
      setSim({ slug, name: h.name, phase: 'unaffected', summary: r.summary, change: c });
    }
  };
  const resetSim = () => { setSim(null); const cur = latest.current.opts[latest.current.sel]; if (cur) { clearTimers(); setView({ steps: cur.steps, shown: cur.steps.length, mode: 'normal' }); setComplete(true); } };

  const refreshStatus = useCallback(async (key = needKey) => {
    try { setStatus(await invoke('exchange-status', { needKey: key })); } catch (e) { setStatus({ status: 'ERROR', message: String(e?.message || e) }); }
  }, [needKey]);
  useEffect(() => {
    if (!status || status.status !== 'OK' || status.allApprovedAndDone || hidden) return undefined;
    const id = setInterval(() => refreshStatus(), 15000);
    return () => clearInterval(id);
  }, [status, hidden, refreshStatus]);

  const confirmApprove = async () => {
    setBusy(true);
    let r;
    try { r = await invoke('approve-exchange', { needKey, offerKeys: current.offerKeys }); } catch (e) { r = { status: 'ERROR', message: String(e?.message || e) }; }
    setApproval(r); setBusy(false);
    if (r.status === 'CREATED' || r.status === 'ALREADY_REQUESTED') await refreshStatus();
  };

  // ---- Judge tour: reads only. It can open the approve sheet in PREVIEW mode but never calls approve-exchange. ----
  const stopTour = () => { tourToken.current += 1; setTour(null); setSpot(null); setSheet(null); setSim(null); };
  const startTour = async () => {
    if (!net || needs.length === 0) return;
    const token = ++tourToken.current;
    const live = () => tourToken.current === token;
    const step = async (n, caption, fn, hold) => { if (!live()) return false; setTour({ n, caption }); await fn?.(); if (!live()) return false; await sleep(reduced ? Math.min(hold, 1200) : hold); return live(); };
    resetAll(); setNeedKey(null);
    const urgent = needs.find((x) => x.priority === 'Highest') || needs[0];
    let picked = null;
    if (!(await step(1, `1/5  ${urgent.hospitalName} urgently needs ${urgent.item} x${urgent.quantity}. Every hour counts.`, () => { setNeedKey(urgent.key); }, 2600))) return;
    if (!(await step(2, '2/5  One question, one live read of Jira: the recommended option plays first.', async () => { picked = await findRelay(urgent.key); }, 900))) return;
    const altIndex = picked?.list?.findIndex((o, k) => k > 0 && o.hops > 1) ?? -1;
    if (altIndex > 0) {
      if (!(await step(2, `2/5  Alternative: a relay chain. ${picked.list[altIndex].why}`, async () => { setSel(altIndex); picked.index = altIndex; await animate(picked.list[altIndex].steps); }, 1200))) return;
    }
    if (!(await step(3, '3/5  Explain: why this path, and why not the others. The recalled ventilator is excluded, never proposed.', () => setSpot('why'), 4200))) return;
    setSpot(null);
    const first = picked?.list?.[picked.index]?.steps?.find((s) => s.from !== urgent.slug)?.from || picked?.list?.[0]?.steps?.[0]?.from;
    if (!(await step(4, '4/5  What if that hospital withdraws? Simulation only: nothing is written.', async () => { if (first) { setInspect(first); await runWhatIf(first, urgent.key); } }, 3800))) return;
    resetSim();
    if (!(await step(5, '5/5  Approve PREVIEW: a human still has to confirm. The tour never creates anything.', () => { setSim(null); setSheet({ preview: true }); }, 4200))) return;
    setSheet(null); setTour({ n: 6, caption: 'Tour complete. The real Approve exchange button is a separate, explicit human click.' });
    await sleep(3500); if (live()) setTour(null);
  };

  // Escape closes the sheet.
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && setSheet(null);
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);

  const onStageMove = (e) => {
    if (reduced) return;
    const el = stageRef.current; if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--sry', `${((e.clientX - r.left) / r.width - 0.5) * 5}deg`);
    el.style.setProperty('--srx', `${10 - ((e.clientY - r.top) / r.height - 0.5) * 3}deg`);
  };

  const inspected = net?.hospitals.find((h) => h.slug === inspect);
  const impact = all?.impact;
  const planFor = (k) => all?.plans?.find((p) => p.needKey === k);
  const chipFor = (k) => { const p = planFor(k); if (!all) return null; if (!p || !p.recommended) return ['none', 'No eligible match']; return p.alternatives.some((a) => a.hops > 1) || p.recommended.hops > 1 ? ['relay', 'Direct + relay'] : ['direct', 'Direct match']; };
  const withdrawnSlug = sim && sim.phase ? sim.slug : null;

  return (
    <div className={`app ${reduced ? 'reduced' : ''}`} data-theme={theme}>
      <div className="mesh-bg" aria-hidden="true" />
      <header className="top glass">
        <div>
          <h1><span className="logo">◈</span> MediMesh Network</h1>
          <p className="tag-line">One hospital's idle equipment is another's lifeline.</p>
        </div>
        <div className="badges">
          {net?.sampleData && <span className="badge amber">SAMPLE DATA · fictional hospitals</span>}
          {net && <span className="badge green">{net.dataLabel}</span>}
          <span className="badge muted">FHIR-ready (unit-tested)</span>
          <div className="theme-toggle" role="group" aria-label="Theme">
            <button aria-pressed={theme === 'light'} onClick={() => setTheme('light')}>Clinical Glass</button>
            <button aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')}>Command Center</button>
          </div>
          <button className="btn ghost" onClick={() => setShowSetup((v) => !v)} aria-expanded={showSetup}>Get started</button>
          <button className="btn ghost" onClick={loadAll}>Reload</button>
          {tour ? <button className="btn danger" onClick={stopTour}>Stop tour</button> : <button className="btn primary" disabled={!net || needs.length === 0} onClick={startTour}>▶ Judge Tour</button>}
        </div>
      </header>

      <Setup refreshKey={setupTick} forceOpen={showSetup} onClose={() => setShowSetup(false)} onChanged={() => { resetAll(); setNeedKey(null); setNet(null); loadAll(); }} />

      <section className="impact" aria-label="Live impact from current data">
        {[['Open needs', impact?.openNeeds, 'need'], ['Open offers', impact?.openOffers, 'offer'], ['Needs with a match', impact?.matchedNeeds, 'path'], ['Unsafe offers excluded', impact?.excludedUnsafe, 'bad']].map(([label, v, c]) => (
          <div key={label} className={`stat glass c-${c}`} onPointerMove={tilt} onPointerLeave={untilt}>
            {v === undefined ? <div className="skel" style={{ width: 50, height: 34 }} /> : <b>{v}</b>}<span>{label}</span>
          </div>
        ))}
      </section>

      <main className="grid">
        <aside className="glass col-left" aria-label="Open needs">
          <h2>Open needs</h2>
          {netErr && <div className="msg err" role="alert">Could not load: {netErr} <button className="btn ghost" onClick={loadAll}>Retry</button></div>}
          {setupMsg && <div className="msg" role="status">{setupMsg}</div>}
          {!net && !netErr && !setupMsg && <Skeleton lines={4} />}
          {net && needs.length === 0 && <div className="msg">No open needs in project {net.project} yet. Use “Get started” above to load the sample network.</div>}
          {needs.map((n) => {
            const chip = chipFor(n.key);
            return (
              <button key={n.key} className={`need-card card3d ${needKey === n.key ? 'sel' : ''} ${n.priority === 'Highest' ? 'crit' : ''}`} onClick={() => pickNeed(n.key)} onPointerMove={tilt} onPointerLeave={untilt} aria-pressed={needKey === n.key}>
                <span className="need-top"><b>{iconFor(n.item)} {n.item} x{n.quantity}</b><span className={`prio prio-${n.priority}`}>{n.priority}</span></span>
                <small>{n.key} · {n.hospitalName}</small>
                {chip && <span className={`mini mini-${chip[0]}`}>{chip[1]}</span>}
              </button>
            );
          })}
          <button className="btn primary wide" disabled={!needKey || busy || !!tour} onClick={() => findRelay()}>{busy && !result ? 'Searching…' : 'Find relay'}</button>
          {net?.hiddenWithoutCoordinates > 0 && <p className="note">{net.hiddenWithoutCoordinates} hospital(s) not drawn: no coordinates in the table.</p>}
          <ul className="legend" aria-label="Legend">
            <li><i className="dot offer" /> Offer</li><li><i className="dot need" /> Need</li><li><i className="dot crit" /> Critical</li><li><i className="dot ex" /> Excluded</li>
          </ul>
        </aside>

        <section className="stage-wrap glass" aria-label="Network stage">
          {sim && sim.phase && (
            <div className="sim-banner" role="status">
              <b>SIMULATION</b> nothing is written to Jira. {sim.name} withdraws: {sim.phase === 'rerouted' ? 'chain re-routed.' : sim.phase === 'lost' ? 'no eligible path remains.' : sim.phase === 'unaffected' ? 'this path is unaffected.' : 'path broken…'}
              <button className="btn ghost sm" onClick={resetSim}>Reset</button>
            </div>
          )}
          {complete && !sim && <div className="toast" role="status">Chain complete</div>}
          <p className="pan-hint">Swipe sideways to pan the network.</p>
          <div className="stage-3d" ref={stageRef} onPointerMove={onStageMove}>
            {!net && !netErr && <div className="stage-skel"><Skeleton lines={5} /></div>}
            {net && net.hospitals.length === 0 && <div className="msg">Nothing to draw yet.</div>}
            {net && net.hospitals.length > 0 && (
              <Stage hospitals={net.hospitals} view={view} withdrawn={withdrawnSlug} activeSlug={inspect} needHospital={needObj?.slug} onPick={setInspect} reduced={reduced} complete={complete} hidden={hidden} />
            )}
          </div>
          {seconds && <div className="timing" aria-live="polite">Lookup took <b>{seconds} s</b> <small>(measured, round trip)</small></div>}
        </section>

        <aside className="glass col-right" aria-label="Results">
          <h2>Result</h2>
          {inspected && (
            <div className="inspector card3d" onPointerMove={tilt} onPointerLeave={untilt}>
              <b>{inspected.name}</b>
              {inspected.resources.map((r) => <div key={r.key} className="insp-row"><span className={`dot ${r.type === 'offer' ? (r.eligible ? 'offer' : 'ex') : 'need'}`} /> {r.key} {r.type} · {r.item} x{r.quantity}{r.type === 'offer' && !r.eligible ? <Chip code={r.ineligibleReason} /> : null}</div>)}
              <div className="insp-actions">
                {inspected.resources.some((r) => r.type === 'need') && <button className="btn ghost sm" onClick={() => pickNeed(inspected.resources.find((r) => r.type === 'need').key)}>Select its need</button>}
                {inspected.resources.some((r) => r.type === 'offer' && r.eligible) && (
                  <button className="btn warn sm" disabled={!current || busy} onClick={() => runWhatIf(inspected.slug)} title={current ? '' : 'Find a relay first'}>What if this hospital withdraws?</button>
                )}
              </div>
            </div>
          )}
          {busy && !result && <Skeleton lines={5} />}
          {!result && !busy && <div className="msg">Pick a need, then press Find relay. {!needKey && 'Or press ▶ Judge Tour.'}</div>}
          {result?.status === 'ERROR' && <div className="msg err" role="alert">{result.message}</div>}
          {result?.status === 'OK' && opts.length === 0 && <div className="msg">{result.message || 'No eligible direct match or relay chain found.'}</div>}

          {sim?.phase && (
            <div className={`simcard ${sim.phase}`}>
              <h3>What-if: {sim.name} withdraws</h3>
              <p>{sim.summary}</p>
              {sim.phase === 'rerouted' && sim.change?.newBestPlan && <p className="why"><b>New best plan:</b> {sim.change.newBestPlan.steps.map((s) => `${s.fromName} → ${s.toName}`).join(', then ')}. {sim.change.newBestPlan.why}</p>}
              {sim.phase === 'lost' && <p className="why">No eligible plan remains for this need.</p>}
              {sim.error && <p className="msg err">{sim.error}</p>}
            </div>
          )}

          {/* Teamwork Graph badge: shown as live ONLY when real graph data came back; otherwise a neutral chip. */}
          {result?.suggestedApprovers && (result.suggestedApprovers.source
            ? <div className="twg"><span className="chip chip-live">Teamwork Graph (live)</span> suggested approvers; a human still decides</div>
            : result.suggestedApprovers.status === 'unavailable'
              ? <div className="twg" role="status"><span className="chip chip-warn">Teamwork Graph temporarily unavailable</span> <button className="btn ghost sm" disabled={busy} onClick={() => findRelay()}>Retry</button></div>
              : <div className="twg"><span className="chip">No team mapped</span></div>)}

          {opts.map((o, i) => (
            <div key={o.offerKeys} role="button" tabIndex="0" aria-pressed={i === sel} className={`opt card3d ${i === sel ? 'sel' : ''} ${sim && (sim.phase === 'rerouted' || sim.phase === 'lost') ? 'dim' : ''}`} onClick={() => choose(i)} onKeyDown={(e) => e.key === 'Enter' && choose(i)} onPointerMove={tilt} onPointerLeave={untilt}>
              <div className="opt-head">
                <b>{i > 0 ? 'Alternative · ' : ''}{o.hops > 1 ? `Relay · ${o.hops} hops` : 'Direct match'}</b>
                {o.offerKeys === plan.recommended?.offerKeys && <span className="reco">★ Recommended</span>}
              </div>
              <div className="metrics">
                <span><b>{o.score.hops}</b> hop{o.score.hops > 1 ? 's' : ''}</span>
                <span><b>{o.score.totalDistanceKm ?? '–'}</b> km</span>
                <span><b>{o.score.expiryMarginDays ?? '–'}</b> days to expiry</span>
              </div>
              {o.steps.map((s) => <div className="step" key={s.order}>{iconFor(s.item)} {s.order}. {s.fromName} → {s.toName}{s.approver && <span className="appr">Approver: {s.approver.name} · Team {s.approver.team}</span>}</div>)}
              <p className={`why ${spot === 'why' && i === sel ? 'spot' : ''}`}><b>Why this path:</b> {o.why}{o.offerKeys === plan.recommended?.offerKeys ? ` Ranked first by ${plan.recommended.recommendedBecause}.` : ''}</p>
            </div>
          ))}
          {sel > 0 && opts[sel] && <p className="note">Showing an alternative, not the recommended option. {opts[sel].why}</p>}
          {sel === 0 && opts.length > 1 && <p className="note">Playing the recommended option. Select an alternative card to play it.</p>}

          {result?.rejected?.length > 0 && (
            <div className={`whynot ${spot === 'why' ? 'spot' : ''}`}>
              <h3>Why not</h3>
              {result.rejected.map((x) => (
                <div key={`${x.needKey}-${x.offerKey}`} className="why-card card3d" onPointerMove={tilt} onPointerLeave={untilt}>
                  <Chip code={x.code} /> <b>{x.offerKey}</b> {x.item} · {x.hospitalName}
                  <small>{x.why}</small>
                </div>
              ))}
            </div>
          )}

          {current && !approval && (
            <button className="btn approve wide" disabled={busy || !!tour || !!sim?.phase || !complete} onClick={() => setSheet({ preview: false })}>Approve exchange…</button>
          )}
          {current && !approval && <p className="note">Opens a confirmation. Creates Jira approval tasks only; nothing is moved. People at the hospitals approve each step.</p>}

          {approval && (
            <div className={`msg ${approval.status === 'CREATED' || approval.status === 'ALREADY_REQUESTED' ? 'ok' : 'err'}`} role="status">
              {approval.status === 'CREATED' && <><svg className="check" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24" /><path d="M14 27l8 8 16-17" /></svg> Created {approval.tasks.length} approval task(s).</>}
              {approval.status === 'ALREADY_REQUESTED' && `Already requested: ${approval.taskKeys.join(', ')}.`}
              {(approval.status === 'ERROR' || approval.status === 'PARTIAL') && approval.message}
            </div>
          )}
          {status && (
            <div className="timeline" aria-label="Exchange status">
              <h3>Status timeline</h3>
              {status.status === 'ERROR' && <div className="msg err">{status.message}</div>}
              {status.status === 'OK' && status.tasks.length === 0 && <div className="msg">No exchange requests yet.</div>}
              {status.status === 'OK' && status.tasks.map((t) => (
                <div className="tl-row" key={t.key}>
                  <i className={`tl-dot ${statusLabel(t).replace(' ', '').toLowerCase()}`} />
                  <button className="link" onClick={() => router.open(`/browse/${t.key}`)}>{t.key}</button>
                  <span className="tl-sum">{t.summary.replace('[MediMesh] ', '')}</span>
                  <span className={`state ${statusLabel(t).replace(' ', '').toLowerCase()}`}>{statusLabel(t)}</span>
                </div>
              ))}
              <button className="btn ghost sm" onClick={() => refreshStatus()}>Refresh status</button>
            </div>
          )}
        </aside>
      </main>

      {tour && <div className="caption" role="status" aria-live="polite"><span>{tour.caption}</span>{tour.n <= 5 && <div className="progress"><i style={{ width: `${(tour.n / 5) * 100}%` }} /></div>}</div>}

      {sheet && current && (
        <div className="overlay" onClick={() => !busy && setSheet(null)}>
          <div className="sheet glass" role="dialog" aria-modal="true" aria-label="Confirm exchange request" onClick={(e) => e.stopPropagation()}>
            {sheet.preview && <div className="preview-tag">PREVIEW · nothing is created</div>}
            {!approval && (
              <>
                <h2>Confirm exchange request</h2>
                <p>MediMesh will create {current.steps.length} linked Jira approval task{current.steps.length > 1 ? 's' : ''} in project {net?.project || 'MESH'}. <b>Nothing is moved.</b> A coordinator at each hospital must approve every step.</p>
                {current.steps.map((s) => <div className="sheet-step" key={s.order}><span className="num">{s.order}</span><span>{iconFor(s.item)} <b>{s.item} x{s.quantity}</b><br /><small>{s.fromName} → {s.toName} · {s.distanceKm ?? '–'} km</small>{s.approver && <><span className="appr">Approver: {s.approver.name}, Team {s.approver.team}</span><small>The task will be assigned to them.</small></>}</span></div>)}
                <div className="sheet-actions">
                  <button className="btn ghost" autoFocus onClick={() => setSheet(null)}>{sheet.preview ? 'Close preview' : 'Cancel'}</button>
                  <button className="btn approve" disabled={sheet.preview || busy} onClick={confirmApprove}>{sheet.preview ? 'Confirm (disabled in preview)' : busy ? 'Creating…' : 'Confirm and create approval tasks'}</button>
                </div>
              </>
            )}
            {approval && (
              <>
                {approval.status === 'CREATED' && <svg className="check big" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24" /><path d="M14 27l8 8 16-17" /></svg>}
                <h2>{approval.status === 'CREATED' ? 'Approval tasks created' : approval.status === 'ALREADY_REQUESTED' ? 'Already requested' : 'Could not create'}</h2>
                <p>{approval.status === 'CREATED' ? approval.message : approval.status === 'ALREADY_REQUESTED' ? `Open tasks exist: ${approval.taskKeys.join(', ')}.` : approval.message}</p>
                <div className="sheet-actions"><button className="btn primary" autoFocus onClick={() => setSheet(null)}>Close</button></div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
