import React, { useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';

// Jira dashboard gadget: live counts for the chosen MediMesh project. Read-only. Clinical Glass look (same CSS).
const TILES = [
  ['Open needs', 'openNeeds', 'need'],
  ['Open offers', 'openOffers', 'offer'],
  ['Needs with a match', 'needsWithMatch', 'path'],
  ['Unsafe offers excluded', 'unsafeExcluded', 'bad'],
  ['Stuck exchanges', 'stuckExchanges', 'crit']
];

export default function Gadget({ theme }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const load = async () => {
    setErr(null);
    try { setD(await invoke('dashboard', {})); } catch (e) { setErr(String(e?.message || e)); }
  };
  useEffect(() => { load(); }, []);

  return (
    <div className="app gadget" data-theme={theme}>
      <div className="mesh-bg" aria-hidden="true" />
      <header className="gadget-head">
        <b><span className="logo">◈</span> MediMesh{d?.project ? ` · ${d.project}` : ''}</b>
        <span className="badges">
          {d?.sampleData && <span className="badge amber">SAMPLE DATA</span>}
          <button className="btn ghost sm" onClick={load}>Refresh</button>
        </span>
      </header>
      {err && <div className="msg err" role="alert">Could not load: {err} <button className="btn ghost sm" onClick={load}>Retry</button></div>}
      {!d && !err && <div aria-busy="true"><div className="skel" style={{ width: '80%' }} /><div className="skel" style={{ width: '60%' }} /></div>}
      {d && d.status !== 'OK' && <div className="msg" role="status">{d.message}</div>}
      {d?.status === 'OK' && d.empty && <div className="msg" role="status">No MediMesh data in project {d.project} yet. Open Apps &gt; MediMesh Network and use “Get started”.</div>}
      {d?.status === 'OK' && !d.empty && (
        <section className="gadget-grid" aria-label="Live counts">
          {TILES.map(([label, field, tone]) => (
            <div key={field} className={`stat glass c-${tone}`}>
              <b>{d[field] ?? '–'}</b><span>{label}{field === 'stuckExchanges' ? ` (To Do ≥ ${d.stuckDays} d)` : ''}</span>
            </div>
          ))}
        </section>
      )}
      <small className="note">Live from Jira. Offers that are recalled, expired or uncertified are never matched. FHIR-ready (unit-tested).</small>
    </div>
  );
}
