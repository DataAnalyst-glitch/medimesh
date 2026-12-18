import React, { useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@forge/bridge';

const W = 1100;
const H = 820;
const PADX = 170;
const PADY = 100;

// Projects lat/lng onto the SVG box (north up), then nudges nodes apart so labels never overlap.
function layout(hospitals) {
  const lats = hospitals.map((h) => h.lat);
  const lngs = hospitals.map((h) => h.lng);
  const [minLat, maxLat, minLng, maxLng] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  const span = (a, b) => (b - a === 0 ? 1 : b - a);
  const nodes = hospitals.map((h) => ({
    slug: h.slug,
    x: PADX + ((h.lng - minLng) / span(minLng, maxLng)) * (W - 2 * PADX),
    y: PADY + (1 - (h.lat - minLat) / span(minLat, maxLat)) * (H - 2 * PADY - 90),
    below: 40 + h.resources.length * 24 + 20
  }));
  // Each node owns a box: 330 wide, 70 above the centre and `below` px under it.
  for (let iter = 0; iter < 300; iter++) {
    let moved = false;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j];
        const ox = 330 - Math.abs(a.x - b.x);
        const upper = a.y <= b.y ? a : b, lower = upper === a ? b : a;
        const oy = (upper.y + upper.below + 10) - (lower.y - 70);
        if (ox > 0 && oy > 0) {
          moved = true;
          if (oy < ox) { upper.y -= oy / 2; lower.y += oy / 2; }
          else { const dir = a.x <= b.x ? 1 : -1; a.x -= (dir * ox) / 2; b.x += (dir * ox) / 2; }
        }
      }
    }
    for (const n of nodes) { n.x = Math.min(W - 170, Math.max(170, n.x)); n.y = Math.min(H - n.below - 10, Math.max(90, n.y)); }
    if (!moved) break;
  }
  return Object.fromEntries(nodes.map((n) => [n.slug, { x: n.x, y: n.y }]));
}

const slugOf = (s) => s; // steps carry hospital slugs in `from` / `to`

function Graph({ hospitals, steps, shown }) {
  const pos = useMemo(() => layout(hospitals), [hospitals]);
  const active = new Set(steps.slice(0, shown).flatMap((s) => [s.from, s.to]));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Hospital network graph">
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0L10 5L0 10z" fill="#4cc2ff" />
        </marker>
      </defs>
      {steps.slice(0, shown).map((s) => {
        const a = pos[slugOf(s.from)];
        const b = pos[slugOf(s.to)];
        if (!a || !b) return null;
        const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
        const x1 = a.x + (dx / len) * 40, y1 = a.y + (dy / len) * 40, x2 = b.x - (dx / len) * 46, y2 = b.y - (dy / len) * 46;
        // Compact one-line label, slid along the edge to a spot clear of every hospital card.
        const text = `${s.order}. ${s.item} x${s.quantity}`;
        const pw = text.length * 11 + 28, ph = 34;
        const hits = (cx, cy) => hospitals.some((h) => {
          const p = pos[h.slug];
          const below = 40 + h.resources.length * 24 + 12;
          return Math.abs(cx - p.x) < pw / 2 + 110 && cy + ph / 2 > p.y - 75 && cy - ph / 2 < p.y + below;
        });
        const ts = Array.from({ length: 15 }, (_, i) => 0.5 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.05);
        const t = ts.find((f) => !hits(x1 + (x2 - x1) * f, y1 + (y2 - y1) * f)) ?? 0.5;
        const mx = x1 + (x2 - x1) * t, my = y1 + (y2 - y1) * t;
        return (
          <g key={`${s.offerKey}-${s.needKey}`}>
            <line className="edge" x1={x1} y1={y1} x2={x2} y2={y2} markerEnd="url(#arrow)" />
            <g className="elabel">
              <rect x={mx - pw / 2} y={my - ph / 2} width={pw} height={ph} rx="17" fill="#0e1621" stroke="#4cc2ff" strokeWidth="2" />
              <text x={mx} y={my + 7} textAnchor="middle" fill="#e8eef6" fontSize="19" fontWeight="700">{text}</text>
            </g>
          </g>
        );
      })}
      {hospitals.map((h) => {
        const p = pos[h.slug];
        return (
          <g key={h.slug}>
            <circle cx={p.x} cy={p.y} r="34" fill="#16212f" stroke={active.has(h.slug) ? '#4cc2ff' : '#2a3a4f'} strokeWidth={active.has(h.slug) ? 6 : 3} />
            <text x={p.x} y={p.y + 8} textAnchor="middle" fontSize="24" fill="#e8eef6">+</text>
            <text x={p.x} y={p.y - 46} textAnchor="middle" fontSize="19" fontWeight="700" fill="#e8eef6">{h.name}</text>
            {h.resources.map((r, i) => {
              const bad = r.type === 'offer' && !r.eligible;
              const color = bad ? '#6b7a8c' : r.type === 'offer' ? '#3ddc97' : '#ffb454';
              return (
                <text key={r.key} x={p.x} y={p.y + 62 + i * 24} textAnchor="middle" fontSize="17" fill={color} textDecoration={bad ? 'line-through' : undefined}>
                  {r.type === 'offer' ? 'OFFER' : 'NEED'} {r.item} x{r.quantity}{bad ? ` (${r.ineligibleReason})` : ''}
                </text>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}

export default function App() {
  const [net, setNet] = useState(null);
  const [netErr, setNetErr] = useState(null);
  const [needKey, setNeedKey] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(null);
  const [opt, setOpt] = useState(0);
  const [shown, setShown] = useState(0);
  const [approval, setApproval] = useState(null);
  const [status, setStatus] = useState(null);
  const timer = useRef(null);

  const loadNetwork = async () => {
    setNetErr(null);
    try {
      const r = await invoke('get-network', {});
      if (r.status !== 'OK') setNetErr(r.message || 'Could not read the network.');
      else setNet(r);
    } catch (e) {
      setNetErr(String(e?.message || e));
    }
  };
  useEffect(() => { loadNetwork(); return () => clearInterval(timer.current); }, []);

  const needs = (net?.hospitals || []).flatMap((h) => h.resources.filter((r) => r.type === 'need').map((r) => ({ ...r, hospitalName: h.name })));
  const options = result ? [...(result.relayChains || []).map((m) => ({ ...m, kind: 'Relay chain' })), ...(result.directMatches || []).map((m) => ({ ...m, kind: 'Direct match' }))] : [];
  const current = options[opt];

  const animate = (count) => {
    clearInterval(timer.current);
    setShown(0);
    let n = 0;
    timer.current = setInterval(() => {
      n += 1;
      setShown(n);
      if (n >= count) clearInterval(timer.current);
    }, 1000);
  };

  const pick = (key) => { setNeedKey(key); setResult(null); setSeconds(null); setApproval(null); setStatus(null); setShown(0); setOpt(0); clearInterval(timer.current); };

  const findRelay = async () => {
    setBusy(true); setResult(null); setApproval(null); setStatus(null); setOpt(0); setShown(0);
    const t0 = performance.now();
    try {
      const r = await invoke('find-relay', { needKey });
      setSeconds(((performance.now() - t0) / 1000).toFixed(2));
      setResult(r);
      const list = [...(r.relayChains || []), ...(r.directMatches || [])];
      if (r.status === 'OK' && list.length) animate(list[0].steps.length);
    } catch (e) {
      setSeconds(((performance.now() - t0) / 1000).toFixed(2));
      setResult({ status: 'ERROR', message: String(e?.message || e) });
    }
    setBusy(false);
  };

  const choose = (i) => { setOpt(i); setApproval(null); setStatus(null); animate(options[i].steps.length); };

  const refreshStatus = async (key = needKey) => {
    const r = await invoke('exchange-status', { needKey: key });
    setStatus(r);
  };

  const approve = async () => {
    setBusy(true);
    const r = await invoke('approve-exchange', { needKey, offerKeys: current.offerKeys });
    setApproval(r);
    if (r.status === 'CREATED' || r.status === 'ALREADY_REQUESTED') await refreshStatus();
    setBusy(false);
  };

  return (
    <div className="app">
      <header>
        <h1>MediMesh Network</h1>
        {net?.sampleData && <span className="tag">SAMPLE DATA - fictional hospitals</span>}
        {net && <span className="tag live">{net.dataLabel}</span>}
        <button className="link" onClick={loadNetwork}>Reload</button>
      </header>

      <section className="panel">
        <h2>Open needs</h2>
        {netErr && <div className="msg err">Could not load: {netErr}</div>}
        {!net && !netErr && <div className="msg">Loading network...</div>}
        {net && needs.length === 0 && <div className="msg">No open needs in project MESH. Ask the MediMesh Coordinator agent to "load the sample network".</div>}
        {needs.map((n) => (
          <button key={n.key} className={`need ${needKey === n.key ? 'sel' : ''}`} onClick={() => pick(n.key)}>
            <b>{n.key}</b> {n.item} x{n.quantity}
            <small>{n.hospitalName} - priority {n.priority}</small>
          </button>
        ))}
        <button className="primary" disabled={!needKey || busy} onClick={findRelay}>{busy && !result ? 'Searching...' : 'Find relay'}</button>
        {net && net.hiddenWithoutCoordinates > 0 && <div className="ex">{net.hiddenWithoutCoordinates} hospital(s) not drawn: no coordinates in the table.</div>}
        <div className="ex">Offers (green) / needs (amber). Grey struck-through offers are excluded and never proposed.</div>
      </section>

      <section className="panel">
        {net && net.hospitals.length > 0 ? (
          <Graph hospitals={net.hospitals} steps={current ? current.steps : []} shown={shown} />
        ) : (
          <div className="msg">{netErr ? 'Network unavailable.' : 'Nothing to draw yet.'}</div>
        )}
      </section>

      <section className="panel">
        <h2>Result</h2>
        {seconds && <div className="timing">Lookup took {seconds} s</div>}
        {result && result.status === 'ERROR' && <div className="msg err">{result.message}</div>}
        {result && result.status === 'OK' && options.length === 0 && <div className="msg">{result.message || 'No eligible direct match or relay chain found.'}</div>}
        {options.map((o, i) => (
          <div key={`${o.offerKeys}`} className={`opt ${i === opt ? 'sel' : ''}`} onClick={() => choose(i)}>
            <b>{o.kind}</b> - {o.hops} transfer{o.hops > 1 ? 's' : ''}{o.totalDistanceKm !== null ? `, ${o.totalDistanceKm} km` : ''}
            {o.steps.map((s) => (
              <div className="step" key={s.order}>{s.order}. {s.fromName} → {s.toName}: {s.item} x{s.quantity}</div>
            ))}
          </div>
        ))}
        {result && result.excluded && result.excluded.length > 0 && (
          <div className="ex">Not proposed: {result.excluded.map((e) => `${e.key} ${e.item} (${e.reason})`).join('; ')}</div>
        )}
        {current && !approval && (
          <button className="primary approve" disabled={busy || shown < current.steps.length} onClick={approve}>Approve exchange</button>
        )}
        {current && !approval && <div className="ex">Creates Jira approval tasks only. Nothing is moved; people at the hospitals approve each step.</div>}
        {approval && (
          <div className={`msg ${approval.status === 'ERROR' || approval.status === 'PARTIAL' ? 'err' : ''}`}>
            {approval.status === 'CREATED' && `Created ${approval.tasks.length} approval task(s): ${approval.tasks.map((t) => t.key).join(', ')}. ${approval.linkErrors?.length ? 'Some links failed.' : ''}`}
            {approval.status === 'ALREADY_REQUESTED' && `Already requested: ${approval.taskKeys.join(', ')}.`}
            {(approval.status === 'ERROR' || approval.status === 'PARTIAL') && approval.message}
          </div>
        )}
        {status && (
          <>
            <h2 style={{ marginTop: 20 }}>Status timeline</h2>
            {status.status === 'ERROR' && <div className="msg err">{status.message}</div>}
            {status.status === 'OK' && status.tasks.length === 0 && <div className="msg">No exchange requests yet.</div>}
            {status.status === 'OK' && status.tasks.map((t) => (
              <div className="step" key={t.key}><span className={`dot ${t.done ? 'done' : t.status !== 'To Do' ? 'prog' : ''}`} />{t.key}: {t.status}</div>
            ))}
            <button className="link" onClick={() => refreshStatus()}>Refresh status</button>
          </>
        )}
      </section>
    </div>
  );
}
