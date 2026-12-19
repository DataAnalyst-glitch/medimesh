import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createActions } from '../src/lib/actions-core.js';
import { handleNeedCreated } from '../src/lib/trigger-core.js';
import { resolveProject, saveProject, listBrowsableProjects, CONFIG_LABEL } from '../src/lib/project.js';
import { normaliseKey } from '../src/lib/jira.js';
import { fakeJira, sampleAsJira, jiraIssue } from './support.js';

const NOW = () => new Date('2026-12-19T10:00:00Z');
const OPS = { key: 'OPS', name: 'Operations' };
const MESH = { key: 'MESH', name: 'MediMesh' };
const noSleep = async () => {};
const opts = { sleep: noSleep };
const settings = (key, n, updated) => { const i = jiraIssue(`${key}-${n}`, 'MediMesh settings', [CONFIG_LABEL]); i.fields.updated = updated; return i; };

test('project resolution: default MESH; the most recently updated settings issue wins; failures fall back', async () => {
  assert.deepEqual(await resolveProject(fakeJira([]).request), { key: 'MESH', source: 'default' });
  const two = fakeJira([settings('OPS', 1, '2026-12-01T00:00:00Z'), settings('MESH', 1, '2026-11-01T00:00:00Z')], { projects: [MESH, OPS] });
  assert.deepEqual(await resolveProject(two.request), { key: 'OPS', source: 'saved' });
  assert.equal((await resolveProject(async () => { throw new Error('down'); })).key, 'MESH', 'never throws');
  assert.equal((await resolveProject(async () => ({ ok: false, status: 403, json: async () => ({}) }))).key, 'MESH');
});

test('saving a project: only a browsable project; re-choosing edits the existing settings issue, never duplicates it', async () => {
  const jira = fakeJira([], { projects: [MESH, OPS] });
  assert.equal((await saveProject(jira.request, 'ops', () => new Date('2026-12-02T00:00:00Z'))).key, 'OPS');
  assert.equal((await resolveProject(jira.request)).key, 'OPS');
  assert.deepEqual(jira.issues.map((i) => [i.key, i.fields.labels]), [['OPS-1', [CONFIG_LABEL]]]);
  for (const bad of ['SECRET', '', 'a b', null]) assert.equal((await saveProject(jira.request, bad)).ok, false, String(bad));
  assert.equal(jira.issues.length, 1, 'a refused save writes nothing');
  await saveProject(jira.request, 'MESH');
  assert.equal((await resolveProject(jira.request)).key, 'MESH', 'choosing again moves the choice');
  await saveProject(jira.request, 'OPS');
  assert.equal((await resolveProject(jira.request)).key, 'OPS');
  assert.equal(jira.issues.length, 2, 'one settings issue per project, edited in place');
  assert.deepEqual((await listBrowsableProjects(jira.request)).projects.map((p) => p.key), ['MESH', 'OPS']);
});

test('the settings issue never counts as an offer, a need or an exchange task', async () => {
  const jira = fakeJira(sampleAsJira());
  await saveProject(jira.request, 'MESH');
  const actions = createActions(jira.request, NOW, null, opts);
  assert.equal((await actions.getDashboard()).openNeeds, 4);
  assert.equal((await actions.searchResources({})).count, 8);
  assert.equal((await actions.getExchangeStatus({})).count, 0);
});

test('without permission to create or edit issues the choice is refused kindly and the default stays', async () => {
  const jira = fakeJira([], { projects: [MESH, OPS], noCreate: true });
  const r = await saveProject(jira.request, 'OPS');
  assert.equal(r.ok, false);
  assert.match(r.message, /permission to create and edit issues/);
  assert.equal((await resolveProject(jira.request)).key, 'MESH');
});

test('issue keys are validated against the chosen project', () => {
  assert.equal(normaliseKey('ops-12', 'OPS'), 'OPS-12');
  assert.equal(normaliseKey('MESH-1', 'OPS'), null);
  assert.equal(normaliseKey('MESH-1'), 'MESH-1', 'default project is MESH');
  assert.equal(normaliseKey('OPS-1; DROP', 'OPS'), null);
});

test('from an empty state in a NON-MESH project: setup guides, sample loads, agent actions use the same project', async () => {
  const jira = fakeJira([], { projects: [MESH, OPS] });
  const actions = createActions(jira.request, NOW, null, opts);
  assert.equal((await actions.getSetup()).project, 'MESH', 'default first');
  assert.equal((await actions.setProject({ key: 'OPS' })).project, 'OPS');
  const before = await actions.getSetup();
  assert.equal(before.project, 'OPS');
  assert.deepEqual(before.steps.map((s) => [s.id, s.done]), [['project', true], ['data', false], ['teams', false], ['agent', false]]);
  assert.match(before.steps[1].detail, /Load the sample network/);
  // Empty project: friendly answers, never an error.
  const empty = await actions.findMatches({});
  assert.equal(empty.status, 'OK');
  assert.match(empty.message, /OPS has no MediMesh data yet/);
  assert.match((await actions.searchResources({})).message, /No MediMesh offers or needs exist in project OPS/);

  const loaded = await actions.loadSampleNetwork();
  assert.equal(loaded.status, 'OK');
  assert.ok(loaded.createdKeys.every((k) => k.startsWith('OPS-')), 'issues are created in the chosen project');
  assert.ok(jira.issues.every((i) => i.key.startsWith('OPS-')));
  const [need, , , ] = loaded.createdKeys;
  const [offerA, offerB] = [loaded.createdKeys[1], loaded.createdKeys[3]];
  const after = await actions.getSetup();
  assert.equal(after.steps[1].done, true);
  assert.equal(after.sampleData, true);

  // The agent-style actions find the data and accept OPS keys only.
  const found = await actions.findMatches({ needKey: need });
  assert.equal(found.relayChains.length, 1);
  assert.equal((await actions.createExchangeRequest({ needKey: 'MESH-1', offerKeys: 'MESH-2' })).status, 'ERROR');
  const made = await actions.createExchangeRequest({ needKey: need, offerKeys: `${offerA},${offerB}` });
  assert.equal(made.status, 'CREATED');
  assert.ok(made.tasks.every((t) => t.key.startsWith('OPS-')));
  assert.equal((await actions.getExchangeStatus({})).count, 2);
});

test('a project that does not exist or cannot be browsed gives a friendly NEEDS_SETUP answer, not an error', async () => {
  const jira = fakeJira([], { projects: [MESH] });
  const actions = createActions(jira.request, NOW, null, { ...opts, project: 'GONE' }); // a saved choice that no longer exists
  for (const r of [await actions.getNetwork(), await actions.findMatches({}), await actions.searchResources({}), await actions.loadSampleNetwork(), await actions.getDashboard()]) {
    assert.equal(r.status, 'NEEDS_SETUP');
    assert.match(r.message, /Get started/);
  }
  const setup = await actions.getSetup();
  assert.equal(setup.status, 'OK');
  assert.equal(setup.steps[0].done, false);
  assert.ok(setup.projects.some((p) => p.key === 'MESH'), 'the picker still lists projects');
});

test('setProject through the actions: valid choice is stored and used immediately; invalid is refused', async () => {
  const jira = fakeJira(sampleAsJira(), { projects: [MESH, OPS] });
  const actions = createActions(jira.request, NOW, null, opts);
  assert.equal((await actions.getSetup()).projectSource, 'default');
  assert.equal((await actions.setProject({ key: 'NOPE' })).status, 'ERROR');
  assert.equal((await actions.setProject({ key: 'OPS' })).project, 'OPS');
  const setup = await actions.getSetup();
  assert.equal(setup.project, 'OPS');
  assert.equal(setup.steps[1].done, false, 'OPS has no data, MESH data is not mixed in');
});

test('the trigger works in whichever project the need was created in', async () => {
  const jira = fakeJira(
    [jiraIssue('OPS-1', 'Portable ventilator x1', ['mesh-need', 'hospital-sample-kukatpally', 'item-ventilator', 'mesh-sample'], 'High'),
      jiraIssue('OPS-2', 'Portable ventilator x1', ['mesh-offer', 'hospital-sample-gachibowli', 'item-ventilator', 'certified', 'expiry-2027-06-30', 'mesh-sample'])],
    { projects: [OPS] }
  );
  const r = await handleNeedCreated({ issue: { key: 'OPS-1', fields: { project: { key: 'OPS' } } } }, jira.request, NOW);
  assert.equal(r.status, 'PROPOSED');
  assert.match(JSON.stringify(jira.issues[0].comments[0].body), /MediMesh proposal \(SAMPLE DATA\) for OPS-1/);
});

test('dashboard counts come from live data and flag SAMPLE DATA', async () => {
  const jira = fakeJira(sampleAsJira());
  const actions = createActions(jira.request, NOW, null, opts);
  const d = await actions.getDashboard();
  assert.deepEqual([d.openNeeds, d.openOffers, d.needsWithMatch, d.unsafeExcluded, d.stuckExchanges, d.sampleData, d.empty], [4, 4, 3, 1, 0, true, false]);
  const none = await createActions(fakeJira([]).request, NOW, null, { sleep: noSleep }).getDashboard();
  assert.deepEqual([none.empty, none.openNeeds, none.sampleData], [true, 0, false]);
});
