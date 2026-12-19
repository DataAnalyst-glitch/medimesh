import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createActions } from '../src/lib/actions-core.js';
import { handleNeedCreated, isMeshEvent } from '../src/lib/trigger-core.js';
import { fakeJira, sampleAsJira, jiraIssue, bad } from './support.js';

const NOW = () => new Date('2026-12-19T10:00:00Z');
// Jira's created-issue event has no labels (verified live), so test events carry only the project.
const needEvent = (key = 'MESH-1', extra = {}) => ({ issue: { key, fields: { project: { key: 'MESH' } } }, ...extra });
const commentsOf = (jira, key) => jira.issues.find((i) => i.key === key).comments;
const commentWrites = (jira) => jira.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/comment'));
const allWrites = (jira) => jira.calls.filter((c) => c.method === 'POST' && c.path !== '/rest/api/3/search/jql');

// ---------- Trigger filter ----------
test('manifest trigger filter only ignores self-generated events; the project comes from the event', () => {
  const manifest = readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8');
  assert.match(manifest, /ignoreSelf: true/);
  assert.match(manifest, /avi:jira:created:issue/);
  assert.ok(!/expression:/.test(manifest), 'no hard-coded project in the manifest');
  const ev = (project) => ({ issue: { fields: { project: { key: project } } } });
  assert.equal(isMeshEvent(ev('MESH')), true);
  assert.equal(isMeshEvent(ev('OTHER')), true, 'any project is handled; the need label decides');
  assert.equal(isMeshEvent({ issue: { fields: {} } }), false);
});

// ---------- Trigger handler ----------
test('trigger adds exactly one SAMPLE DATA proposal comment with recommended, excluded and impact', async () => {
  const jira = fakeJira(sampleAsJira());
  const r = await handleNeedCreated(needEvent('MESH-1'), jira.request, NOW);
  assert.equal(r.status, 'PROPOSED');
  assert.equal(commentWrites(jira).length, 1);
  const text = JSON.stringify(commentsOf(jira, 'MESH-1')[0].body);
  assert.match(text, /MediMesh proposal \(SAMPLE DATA\) for MESH-1/);
  assert.match(text, /Recommended option/);
  assert.match(text, /MESH-7 not used for MESH-1: the offer is recalled/);
  assert.match(text, /Impact:/);
  assert.match(text, /A human must approve; nothing was created\./);
  assert.equal(allWrites(jira).length, 1, 'the comment is the only write: no tasks, links or transitions');
  assert.equal(jira.issues.length, 8);
});

test('trigger is idempotent: a second event for the same need writes nothing', async () => {
  const jira = fakeJira(sampleAsJira());
  await handleNeedCreated(needEvent('MESH-1'), jira.request, NOW);
  const again = await handleNeedCreated(needEvent('MESH-1'), jira.request, NOW);
  assert.equal(again.status, 'SKIPPED');
  assert.match(again.reason, /already present/);
  assert.equal(commentWrites(jira).length, 1);
});

test('trigger ignores self-generated events, non-need issues and other projects', async () => {
  const jira = fakeJira(sampleAsJira());
  assert.equal((await handleNeedCreated(needEvent('MESH-1', { selfGenerated: true }), jira.request, NOW)).status, 'SKIPPED');
  assert.equal((await handleNeedCreated({}, jira.request, NOW)).status, 'SKIPPED');
  assert.equal(jira.calls.length, 0, 'no Jira call is made for ignored events');
  // An unrelated issue in ANY other project is read once and then skipped: no comment, no write.
  const other = fakeJira([jiraIssue('OPS-1', 'Fix printer', ['ops'])], { projects: [{ key: 'OPS', name: 'Ops' }] });
  const opsEvent = { issue: { key: 'OPS-1', fields: { project: { key: 'OPS' } } } };
  assert.equal((await handleNeedCreated(opsEvent, other.request, NOW)).status, 'SKIPPED');
  assert.equal(allWrites(other).length, 0);
  jira.calls.length = 0;
  // An offer, and an approval task created by MediMesh itself, are read once and then ignored.
  assert.equal((await handleNeedCreated(needEvent('MESH-2'), jira.request, NOW)).reason, 'not a MESH need');
  const made = await createActions(jira.request, NOW).createExchangeRequest({ needKey: 'MESH-1', offerKeys: 'MESH-2,MESH-4' });
  const before = allWrites(jira).length;
  assert.equal((await handleNeedCreated(needEvent(made.tasks[0].key), jira.request, NOW)).status, 'SKIPPED');
  assert.equal(allWrites(jira).length, before, 'no comment on offers or approval tasks');
  assert.equal(commentWrites(jira).length, 0);
});

test('trigger handles a need missing from the search index and a need with no match', async () => {
  const jira = fakeJira(sampleAsJira());
  const r = await handleNeedCreated(needEvent('MESH-8'), jira.request, NOW);
  assert.equal(r.status, 'PROPOSED');
  assert.match(JSON.stringify(commentsOf(jira, 'MESH-8')[0].body), /No eligible direct match or relay chain/);
});

test('trigger swallows errors quietly and writes nothing on failure', async () => {
  const logs = [];
  const failing = async () => { throw new Error('boom'); };
  const r = await handleNeedCreated(needEvent('MESH-1'), failing, NOW, (m) => logs.push(m));
  assert.equal(r.status, 'FAILED');
  const refused = await handleNeedCreated(needEvent('MESH-1'), async () => bad(500), NOW);
  assert.equal(refused.status, 'FAILED');
  assert.ok(logs.length <= 1);
});

// ---------- update-exchange-status ----------
async function withTask() {
  const jira = fakeJira(sampleAsJira());
  const actions = createActions(jira.request, NOW);
  const made = await actions.createExchangeRequest({ needKey: 'MESH-1', offerKeys: 'MESH-2,MESH-4' });
  return { jira, actions, taskKey: made.tasks[0].key };
}

test('update-exchange-status moves To Do -> In Progress -> Done, commenting each time', async () => {
  const { jira, actions, taskKey } = await withTask();
  const a = await actions.updateExchangeStatus({ taskKey, status: 'in progress', comment: 'Coordinator approved' });
  assert.deepEqual([a.status, a.from, a.to, a.commentAdded], ['UPDATED', 'To Do', 'In Progress', true]);
  const b = await actions.updateExchangeStatus({ taskKey, status: 'Done' });
  assert.deepEqual([b.status, b.from, b.to], ['UPDATED', 'In Progress', 'Done']);
  const comments = commentsOf(jira, taskKey);
  assert.equal(comments.length, 2);
  assert.match(JSON.stringify(comments[0].body), /Coordinator approved/);
  const again = await actions.updateExchangeStatus({ taskKey, status: 'Done' });
  assert.equal(again.status, 'NO_CHANGE');
});

test('update-exchange-status refuses skipping a step', async () => {
  const { jira, actions, taskKey } = await withTask();
  const r = await actions.updateExchangeStatus({ taskKey, status: 'Done' });
  assert.equal(r.status, 'ERROR');
  assert.match(r.message, /Nothing was changed/);
  assert.equal(commentsOf(jira, taskKey).length, 0);
});

test('update-exchange-status rejects non-MediMesh issues, bad keys and bad statuses with no writes', async () => {
  const jira = fakeJira([...sampleAsJira(), jiraIssue('MESH-9', 'Unrelated work', ['other'])]);
  const actions = createActions(jira.request, NOW);
  for (const payload of [
    { taskKey: 'MESH-9', status: 'In Progress' },   // not created by MediMesh
    { taskKey: 'MESH-1', status: 'In Progress' },   // a need, not an exchange task
    { taskKey: 'MESH-99', status: 'In Progress' },  // does not exist
    { taskKey: 'PROJ-1', status: 'In Progress' },
    { taskKey: 'MESH-9', status: 'Closed' }
  ]) {
    assert.equal((await actions.updateExchangeStatus(payload)).status, 'ERROR', JSON.stringify(payload));
  }
  assert.match((await actions.updateExchangeStatus({ taskKey: 'MESH-9', status: 'Done' })).message, /not a MediMesh exchange task/);
  assert.equal(allWrites(jira).length, 0);
});

// ---------- stuck view ----------
test('get-exchange-status computes age from created time and lists only old To Do tasks as stuck', async () => {
  const exchange = (key, created, cat) => jiraIssue(key, `[MediMesh] task ${key}`, ['mesh-exchange', 'mesh-need-MESH-1'], 'Medium', cat, created);
  const jira = fakeJira([
    exchange('MESH-20', '2026-12-15T10:00:00.000+0000', 'new'),          // 4 days old, To Do: stuck
    exchange('MESH-21', '2026-12-19T08:00:00.000+0000', 'new'),          // 2 hours old: not stuck
    exchange('MESH-22', '2026-12-10T10:00:00.000+0000', 'indeterminate') // old but In Progress: not stuck
  ]);
  const actions = createActions(jira.request, NOW);
  const stuck = await actions.getExchangeStatus({ view: 'stuck' });
  assert.deepEqual(stuck.tasks.map((t) => [t.key, t.ageDays]), [['MESH-20', 4]]);
  assert.equal(stuck.stuckThresholdDays, 2);
  assert.match(stuck.thresholdNote, /default/);
  const strict = await actions.getExchangeStatus({ view: 'stuck', stuckDays: '30' });
  assert.equal(strict.count, 0);
  assert.match(strict.message, /30 day/);
  // Default view stays compatible with the UI timeline: same task fields plus the new ones.
  const all = await actions.getExchangeStatus({});
  assert.equal(all.tasks.length, 3);
  assert.ok(['key', 'summary', 'status', 'done', 'forNeed'].every((f) => f in all.tasks[0]));
});
