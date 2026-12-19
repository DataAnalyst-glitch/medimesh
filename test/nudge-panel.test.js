import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createActions } from '../src/lib/actions-core.js';
import { runStuckNudge, configuredStuckDays, MAX_NUDGES_PER_RUN, NUDGE_MARKER } from '../src/lib/nudge-core.js';
import { parseStepSummary, offerKeysFromChainLabel, buildTimeline, adfText } from '../src/lib/panel-core.js';
import { fakeJira, sampleAsJira, jiraIssue } from './support.js';

const NOW = () => new Date('2026-12-19T10:00:00Z');
const noSleep = async () => {};
const exchange = (key, { created = '2026-12-10T10:00:00.000+0000', cat = 'new', changed, labels = ['mesh-exchange', 'mesh-need-MESH-1'] } = {}) => {
  const i = jiraIssue(key, `[MediMesh] task ${key}`, labels, 'Medium', cat, created, changed);
  return i;
};
const writes = (jira) => jira.calls.filter((c) => c.method !== 'GET' && c.path !== '/rest/api/3/search/jql');
const nudgeComments = (issue) => issue.comments.filter((c) => JSON.stringify(c.body).includes(NUDGE_MARKER));
const run = (jira, extra = {}) => runStuckNudge({ requestJira: jira.request, now: NOW, sleep: noSleep, ...extra });

// ---------- Stuck nudge ----------
test('nudge: one comment on a stuck task, none on fresh, In Progress or Done tasks, and never a status change', async () => {
  const jira = fakeJira([
    exchange('MESH-20'),                                              // 9 days To Do: stuck
    exchange('MESH-21', { created: '2026-12-19T08:00:00.000+0000' }), // 2 hours old
    exchange('MESH-22', { cat: 'indeterminate' }),                    // In Progress
    exchange('MESH-23', { cat: 'done' })                              // Done
  ]);
  const r = await run(jira);
  assert.deepEqual(r.nudged, ['MESH-20']);
  assert.equal(r.checked, 2, 'only To Do exchange tasks are even read');
  assert.equal(nudgeComments(jira.issues[0]).length, 1);
  assert.ok(writes(jira).every((c) => c.path.endsWith('/comment') && c.method === 'POST'), 'only comments are written');
  assert.ok(!jira.calls.some((c) => c.path.includes('/transitions')), 'no transition is ever read or made');
  assert.ok(jira.issues.every((i, n) => i.fields.status.statusCategory.key === ['new', 'new', 'indeterminate', 'done'][n]));
});

test('nudge: never repeats for the same stuck period (second run, third run, even after other comments)', async () => {
  const jira = fakeJira([exchange('MESH-20')]);
  assert.equal((await run(jira)).nudged.length, 1);
  jira.issues[0].comments.push({ body: { type: 'doc', content: [] }, created: '2026-12-19T10:30:00.000+0000' });
  for (let n = 0; n < 2; n++) {
    const again = await run(jira);
    assert.deepEqual([again.nudged.length, again.alreadyNudged], [0, 1]);
  }
  assert.equal(nudgeComments(jira.issues[0]).length, 1);
});

test('nudge: a NEW stuck period (task moved, then back to To Do) gets one new nudge', async () => {
  const jira = fakeJira([exchange('MESH-20', { changed: '2026-12-10T10:00:00.000+0000' })]);
  await run(jira);
  jira.issues[0].fields.statuscategorychangedate = '2026-12-14T10:00:00.000+0000'; // went back to To Do on the 14th
  const later = await run(jira);
  assert.equal(later.nudged.length, 1);
  assert.equal(nudgeComments(jira.issues[0]).length, 2);
  assert.equal((await run(jira)).nudged.length, 0);
});

test('nudge: movement resets the clock (recently moved back to To Do is not stuck) and the threshold is configurable', async () => {
  const jira = fakeJira([exchange('MESH-20', { changed: '2026-12-18T10:00:00.000+0000' })]); // To Do for 1 day
  assert.equal((await run(jira)).stuck, 0);
  assert.equal((await run(jira, { stuckDays: 1 })).nudged.length, 1);
  assert.equal(configuredStuckDays('5'), 5);
  for (const bad of [undefined, '', 'abc', '0', '-3', '9999']) assert.equal(configuredStuckDays(bad), 2, String(bad));
});

test('nudge: mentions the assignee as suggested approver, else the Teamwork Graph team, else says none is available', async () => {
  const withAssignee = fakeJira([exchange('MESH-20')]);
  withAssignee.issues[0].fields.assignee = { accountId: 'acc-gita', displayName: 'Gita Shah' };
  await run(withAssignee);
  const text = JSON.stringify(withAssignee.issues[0].comments[0].body);
  assert.match(text, /"type":"mention","attrs":\{"id":"acc-gita","text":"@Gita Shah"\}/);
  assert.match(text, /changed nothing/);

  const none = fakeJira([exchange('MESH-20')]);
  await run(none);
  assert.match(JSON.stringify(none.issues[0].comments[0].body), /No suggested approver is available/);

  // Unassigned task from a real chain: the sending hospital's Team is looked up in the graph.
  const jira = fakeJira(sampleAsJira());
  const twg = async (query) => query.includes('atlassianUserInTeams')
    ? { ok: true, status: 200, json: async () => ({ data: { atlassianUserInTeams: { edges: [{ node: { __typename: 'AtlassianTeam', id: 't1', displayName: 'Gachibowli Sample Medical Centre' } }], pageInfo: { hasNextPage: false } } } }) }
    : { ok: true, status: 200, json: async () => ({ data: { atlassianTeamMembers: { edges: [{ node: { __typename: 'AtlassianUser', accountId: 'acc-gita', name: 'Gita Shah' } }], pageInfo: { hasNextPage: false } } } }) };
  await createActions(jira.request, () => new Date('2026-12-10T10:00:00Z'), null, { sleep: noSleep }).createExchangeRequest({ needKey: 'MESH-1', offerKeys: 'MESH-2,MESH-4' });
  jira.issues[1].fields.reporter = { accountId: 'acc-reporter' }; // MESH-2, a Gachibowli offer: its reporter's Teams are inspected
  const t2 = jira.issues.find((i) => i.fields.labels.includes('mesh-step-2'));
  t2.fields.created = '2026-12-10T10:00:00.000+0000';
  jira.issues.filter((i) => i.fields.labels.includes('mesh-step-1')).forEach((i) => { i.fields.status = { name: 'Done', statusCategory: { key: 'done' } }; });
  const r = await run(jira, { requestTwg: twg });
  assert.deepEqual(r.nudged, [t2.key]);
  assert.match(JSON.stringify(t2.comments[0].body), /"id":"acc-gita"[^]*Team Gachibowli Sample Medical Centre/);
});

test('nudge: cap per run, search failure and comment failure are counted, never thrown, logs are counts only', async () => {
  const many = Array.from({ length: MAX_NUDGES_PER_RUN + 5 }, (_, i) => exchange(`MESH-${100 + i}`));
  const jira = fakeJira(many);
  assert.equal((await run(jira)).nudged.length, MAX_NUDGES_PER_RUN);
  const logs = [];
  const broken = await run(fakeJira([]), { requestJira: async () => { throw new Error('boom'); }, log: (m) => logs.push(m) });
  assert.ok(broken.failed >= 1);
  assert.ok(logs.every((l) => !/MESH-|acc-/.test(l)), 'no keys or ids in logs');
  const refusing = fakeJira([exchange('MESH-20')]);
  const failing = await run(refusing, { requestJira: async (p, o) => (p.endsWith('/comment') && o?.method === 'POST' ? { ok: false, status: 403, json: async () => ({}) } : refusing.request(p, o)) });
  assert.deepEqual([failing.nudged.length, failing.failed], [0, 1]);
});

test('nudge scoped to one project ignores other projects; unscoped (scheduled) covers all', async () => {
  const jira = fakeJira([exchange('MESH-20'), exchange('OPS-5', { labels: ['mesh-exchange', 'mesh-need-OPS-1'] })], { projects: [{ key: 'MESH' }, { key: 'OPS' }] });
  assert.deepEqual((await run(jira, { project: 'OPS' })).nudged, ['OPS-5']);
  assert.deepEqual((await run(jira)).nudged, ['MESH-20']);
});

test('nudge on demand through the actions uses the chosen project and writes only comments', async () => {
  const jira = fakeJira([exchange('MESH-20')]);
  const r = await createActions(jira.request, NOW, null, { sleep: noSleep }).runNudgeNow();
  assert.deepEqual([r.status, r.nudged], ['OK', ['MESH-20']]);
});

// ---------- Panel ----------
test('panel helpers: step summary, chain label, ADF text, real-data timeline', () => {
  assert.deepEqual(parseStepSummary('[MediMesh] Approve transfer 1/2: Pulse oximeter x10, Secunderabad Sample Hospital to Gachibowli Sample Medical Centre'),
    { order: 1, total: 2, item: 'Pulse oximeter', quantity: 10, from: 'Secunderabad Sample Hospital', to: 'Gachibowli Sample Medical Centre' });
  assert.equal(parseStepSummary('random'), null);
  assert.deepEqual(offerKeysFromChainLabel(['x', 'mesh-chain-MESH-2_MESH-4']), ['MESH-2', 'MESH-4']);
  assert.deepEqual(offerKeysFromChainLabel(['MY_PRJ' && 'mesh-chain-MY_PRJ-2_MY_PRJ-14']), ['MY_PRJ-2', 'MY_PRJ-14']);
  assert.equal(adfText({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi ' }, { type: 'mention', attrs: { text: '@Ann' } }] }] }), 'Hi @Ann');
  const tl = buildTimeline({
    created: '2026-12-10T10:00:00.000+0000',
    histories: [{ created: '2026-12-11T10:00:00.000+0000', items: [{ field: 'status', fromString: 'To Do', toString: 'In Progress' }, { field: 'assignee' }] }],
    comments: [{ created: '2026-12-12T10:00:00.000+0000', body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Looks fine' }] }] } }, { created: 'garbage', body: null }]
  });
  assert.deepEqual(tl.map((e) => e.text), ['Task created', 'Status: To Do → In Progress', 'Looks fine']);
});

const withChain = async () => {
  const jira = fakeJira(sampleAsJira());
  const actions = createActions(jira.request, NOW, null, { sleep: noSleep });
  const made = await actions.createExchangeRequest({ needKey: 'MESH-1', offerKeys: 'MESH-2,MESH-4' });
  return { jira, actions, made };
};

test('panel on a real exchange task: chain, steps, why, status; read-only', async () => {
  const { jira, actions, made } = await withChain();
  const second = made.tasks[1].key;
  jira.issues.find((i) => i.key === second).changelog = { histories: [{ created: '2026-12-19T09:30:00.000+0000', items: [{ field: 'status', fromString: 'To Do', toString: 'In Progress' }] }] };
  jira.calls.length = 0;
  const p = await actions.getIssuePanel({ issueKey: second });
  assert.equal(p.relevant, true);
  assert.equal(p.kind, 'exchange');
  assert.deepEqual(p.chain, ['Secunderabad Sample Hospital', 'Gachibowli Sample Medical Centre', 'Kukatpally Sample Hospital']);
  assert.deepEqual(p.steps.map((s) => [s.order, s.taskKey, s.current]), [[1, made.tasks[0].key, false], [2, second, true]]);
  assert.match(p.why, /2 transfers/);
  assert.ok(p.whyNot.some((w) => /MESH-7/.test(w)), 'the recalled offer is explained');
  assert.equal(p.sampleData, true);
  assert.ok(p.timeline.some((e) => e.text === 'Status: To Do → In Progress'));
  assert.deepEqual(jira.calls.filter((c) => c.method !== 'GET' && c.path !== '/rest/api/3/search/jql'), [], 'the panel never writes');
});

test('panel shows approver, team and graph status; says unavailable when the graph fails', async () => {
  const { jira } = await withChain();
  const key = jira.issues.at(-1).key;
  const world = (fail) => async (query) => {
    if (fail) return { ok: false, status: 500, json: async () => ({}) };
    return query.includes('atlassianUserInTeams')
      ? { ok: true, status: 200, json: async () => ({ data: { atlassianUserInTeams: { edges: [{ node: { __typename: 'AtlassianTeam', id: 't1', displayName: 'Gachibowli Sample Medical Centre' } }], pageInfo: { hasNextPage: false } } } }) }
      : { ok: true, status: 200, json: async () => ({ data: { atlassianTeamMembers: { edges: [{ node: { __typename: 'AtlassianUser', accountId: 'acc-gita', name: 'Gita Shah' } }], pageInfo: { hasNextPage: false } } } }) };
  };
  const quiet = async (fn) => { const w = console.warn, l = console.log; console.warn = console.log = () => {}; try { return await fn(); } finally { console.warn = w; console.log = l; } };
  const ctx = { principal: { accountId: 'acc-me' } };
  const live = await createActions(jira.request, NOW, world(false), { sleep: noSleep }).getIssuePanel({ issueKey: key }, ctx);
  assert.deepEqual([live.graph, live.approver], ['live', { name: 'Gita Shah', team: 'Gachibowli Sample Medical Centre' }]);
  const down = await quiet(() => createActions(jira.request, NOW, world(true), { sleep: noSleep }).getIssuePanel({ issueKey: key }, ctx));
  assert.deepEqual([down.graph, down.approver], ['unavailable', null]);
});

test('panel on a need: recommended option, the A to B to C relay as an alternative, why, why-not, no tasks yet', async () => {
  const jira = fakeJira(sampleAsJira());
  const p = await createActions(jira.request, NOW, null, { sleep: noSleep }).getIssuePanel({ issueKey: 'MESH-1' });
  assert.equal(p.kind, 'need');
  assert.deepEqual(p.chain, ['Gachibowli Sample Medical Centre', 'Kukatpally Sample Hospital'], 'the engine recommends the direct transfer');
  assert.deepEqual(p.alternatives[0].chain, ['Secunderabad Sample Hospital', 'Gachibowli Sample Medical Centre', 'Kukatpally Sample Hospital']);
  assert.ok(p.steps.every((s) => s.taskKey === null));
  assert.ok(p.why && p.whyNot.length > 0);
  const noMatch = await createActions(jira.request, NOW, null, { sleep: noSleep }).getIssuePanel({ issueKey: 'MESH-8' });
  assert.equal(noMatch.noMatch, true);
});

test('panel shows nothing on unrelated issues, offers, bad keys and unreadable issues', async () => {
  const jira = fakeJira([...sampleAsJira(), jiraIssue('MESH-9', 'Unrelated', ['other'])]);
  const actions = createActions(jira.request, NOW, null, { sleep: noSleep });
  for (const key of ['MESH-9', 'MESH-2', 'MESH-999', 'nonsense', '', undefined]) {
    assert.deepEqual(await actions.getIssuePanel({ issueKey: key }), { status: 'OK', relevant: false }, String(key));
  }
});

test('nudge: unassigned task and the graph fails twice: a clear comment WITHOUT a mention, no crash, no error', async () => {
  const jira = fakeJira(sampleAsJira());
  await createActions(jira.request, () => new Date('2026-12-10T10:00:00Z'), null, { sleep: noSleep }).createExchangeRequest({ needKey: 'MESH-1', offerKeys: 'MESH-2,MESH-4' });
  const task = jira.issues.find((i) => i.fields.labels.includes('mesh-step-2'));
  task.fields.created = '2026-12-10T10:00:00.000+0000';
  jira.issues[1].fields.reporter = { accountId: 'acc-reporter' };
  const quiet = async (fn) => { const w = console.warn, l = console.log; console.warn = console.log = () => {}; try { return await fn(); } finally { console.warn = w; console.log = l; } };
  for (const failing of [async () => ({ ok: false, status: 500, json: async () => ({}) }), async () => { throw new Error('asApp not allowed'); }, undefined]) {
    task.comments.length = 0;
    const r = await quiet(() => run(jira, { requestTwg: failing }));
    assert.equal(r.failed, 0);
    assert.deepEqual(r.nudged, [task.key]);
    const text = JSON.stringify(task.comments[0].body);
    assert.ok(!text.includes('"type":"mention"'));
    assert.match(text, /No suggested approver is available/);
  }
});

// ---------- The "MediMesh settings" marker issue must never count as data ----------
test('marker issue: not an offer, need or exchange task anywhere (counts, search, find-matches, panel, nudge)', async () => {
  const marker = jiraIssue('MESH-50', 'MediMesh settings (active project marker, please do not delete)', ['mesh-config']);
  const jira = fakeJira([...sampleAsJira(), marker]);
  const actions = createActions(jira.request, NOW, null, { sleep: noSleep });
  const d = await actions.getDashboard();
  assert.deepEqual([d.openNeeds, d.openOffers, d.needsWithMatch, d.unsafeExcluded, d.stuckExchanges], [4, 4, 3, 1, 0]);
  const all = await actions.searchResources({});
  assert.equal(all.count, 8);
  assert.ok(!JSON.stringify(all).includes('MESH-50'));
  assert.ok(!JSON.stringify(await actions.findMatches({})).includes('MESH-50'));
  assert.equal((await actions.getNetwork()).hospitals.flatMap((h) => h.resources).some((r) => r.key === 'MESH-50'), false);
  assert.equal((await actions.getExchangeStatus({})).count, 0);
  assert.deepEqual(await actions.getIssuePanel({ issueKey: 'MESH-50' }), { status: 'OK', relevant: false });
  assert.equal((await run(jira)).checked, 0, 'the nudge never looks at it');
  assert.match(marker.fields.summary, /please do not delete/);
});
