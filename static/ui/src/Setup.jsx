import React, { useCallback, useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';

// "Get started" checklist with LIVE status. Four steps; nothing here is ever an error screen:
// a missing project or an empty project is just step 1 or step 2 not being done yet.
// `onChanged` tells the page to reload its network after the project or the data changed.
export default function Setup({ onChanged, forceOpen, onClose, refreshKey = 0 }) {
  const [setup, setSetup] = useState(null);
  const [busy, setBusy] = useState(null); // 'project' | 'sample' | 'teams' | 'nudge'
  const [pick, setPick] = useState('');
  const [note, setNote] = useState(null);
  const [nudge, setNudge] = useState(null);

  const load = useCallback(async (what = null) => {
    setBusy(what);
    try {
      const r = await invoke('get-setup', {});
      setSetup(r);
      setPick(r.project || '');
    } catch (e) { setNote(`Could not read the setup status: ${String(e?.message || e)}`); }
    setBusy(null);
  }, []);
  // Re-read the live status on mount and whenever the page reloads its data (project switched, sample loaded, Reload).
  useEffect(() => { load(); }, [load, refreshKey]);

  const usePick = async () => {
    setBusy('project'); setNote(null);
    try {
      const r = await invoke('set-project', { key: pick });
      if (r.status !== 'OK') setNote(r.message);
      else { await load('project'); onChanged?.(); }
    } catch (e) { setNote(String(e?.message || e)); }
    setBusy(null);
  };
  const loadSample = async () => {
    setBusy('sample'); setNote(null);
    try {
      const r = await invoke('load-sample', {});
      setNote(r.status === 'OK' ? `Sample network ready: ${r.created} issue(s) created, ${r.skippedExisting} already existed. SAMPLE DATA: fictional hospitals, no patient data.` : r.message);
      await load('sample'); onChanged?.();
    } catch (e) { setNote(String(e?.message || e)); }
    setBusy(null);
  };
  const runNudge = async () => {
    setBusy('nudge'); setNudge(null);
    try { setNudge(await invoke('run-nudge', {})); } catch (e) { setNudge({ status: 'ERROR', message: String(e?.message || e) }); }
    setBusy(null);
  };

  if (!setup) return <section className="glass setup" aria-busy="true"><h2>Get started</h2><div className="skel" style={{ width: '60%' }} /></section>;
  const [sProject, sData, sTeams, sAgent] = setup.steps;
  const allDone = sProject.done && sData.done;
  // Collapsed once the essentials are done, unless the user opened it from the header.
  if (allDone && !forceOpen) return null;

  const mark = (s) => (s.manual ? 'try' : s.done ? 'done' : s.optional ? 'opt' : 'todo');
  const glyph = { done: '✓', todo: '○', opt: '◌', try: '▶' };
  return (
    <section className="glass setup" aria-label="Get started">
      <div className="setup-head">
        <h2>Get started <small>{allDone ? 'You are set up' : '30 seconds, four steps'}</small></h2>
        {forceOpen && <button className="btn ghost sm" onClick={onClose}>Hide</button>}
      </div>
      <ol className="steps">
        <li className={`step-${mark(sProject)}`}>
          <span className="glyph" aria-hidden="true">{glyph[mark(sProject)]}</span>
          <div>
            <b>1. Pick the Jira project that holds your data</b>
            <p>{sProject.detail}</p>
            <div className="row">
              {setup.projects.length > 0 ? (
                <>
                  <label className="sr" htmlFor="proj">Project</label>
                  <select id="proj" value={pick} onChange={(e) => setPick(e.target.value)}>
                    {!setup.projects.some((p) => p.key === pick) && <option value={pick}>{pick}</option>}
                    {setup.projects.map((p) => <option key={p.key} value={p.key}>{p.name} ({p.key})</option>)}
                  </select>
                  <button className="btn primary sm" disabled={busy === 'project' || !pick || pick === setup.project} onClick={usePick}>{busy === 'project' ? 'Saving…' : 'Use this project'}</button>
                </>
              ) : <p className="note">No projects found that you can browse. Create a Jira project first (MediMesh never creates projects), then reload.</p>}
            </div>
          </div>
        </li>
        <li className={`step-${mark(sData)}`}>
          <span className="glyph" aria-hidden="true">{glyph[mark(sData)]}</span>
          <div>
            <b>2. Load the sample network</b>
            <p>{sData.detail}</p>
            <div className="row"><button className="btn primary sm" disabled={busy === 'sample' || !sProject.done} onClick={loadSample}>{busy === 'sample' ? 'Loading…' : 'Load sample network'}</button><small>Creates fictional SAMPLE DATA issues in {setup.project}. Safe to repeat.</small></div>
          </div>
        </li>
        <li className={`step-${mark(sTeams)}`}>
          <span className="glyph" aria-hidden="true">{glyph[mark(sTeams)]}</span>
          <div>
            <b>3. Map hospitals to Teams <em>(optional)</em></b>
            <p>{sTeams.detail}</p>
            <div className="row">
              {sTeams.graph === 'unavailable' && <span className="chip chip-warn">Teamwork Graph temporarily unavailable</span>}
              <button className="btn ghost sm" disabled={busy === 'teams'} onClick={() => load('teams')}>{busy === 'teams' ? 'Checking…' : sTeams.graph === 'unavailable' ? 'Retry' : 'Re-check'}</button>
            </div>
          </div>
        </li>
        <li className="step-try">
          <span className="glyph" aria-hidden="true">{glyph.try}</span>
          <div><b>4. Try the Rovo agent “MediMesh Coordinator”</b><p>{sAgent.detail}</p></div>
        </li>
      </ol>
      {note && <div className="msg" role="status">{note}</div>}
      {setup.projectsError && <div className="msg">Could not list projects: {setup.projectsError}</div>}
      <div className="setup-foot">
        <span>A daily “stuck nudge” comments once on exchange tasks that stay To Do (never changes a status).</span>
        <button className="btn ghost sm" disabled={busy === 'nudge'} onClick={runNudge}>{busy === 'nudge' ? 'Running…' : 'Run it once now'}</button>
        {nudge && <span role="status" className="note">{nudge.status === 'OK' ? `Checked ${nudge.checked}, stuck ${nudge.stuck}, commented on ${nudge.nudged.length}, already nudged ${nudge.alreadyNudged}.` : nudge.message}</span>}
      </div>
    </section>
  );
}
