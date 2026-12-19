import { test } from 'node:test';
import assert from 'node:assert/strict';
import { teamMatchesHospital, resolveApprovers } from '../src/lib/approvers.js';
import { createActions } from '../src/lib/actions-core.js';
import { USER_TEAMS_QUERY, TEAM_MEMBERS_QUERY } from '../src/lib/twg.js';
import { fakeJira, sampleAsJira } from './support.js';

const NOW = () => new Date('2026-12-19T10:00:00Z');
const twgOk = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
const teamNode = (id, displayName) => ({ node: { __typename: 'AtlassianTeam', id, displayName } });
const userNode = (accountId, name) => ({ node: { __typename: 'AtlassianUser', accountId, name } });

// Fake Teamwork Graph. `teams` are the teams every user belongs to; `members` maps team id -> member nodes.
function fakeTwg({ teams = [], members = {}, mode = 'ok' } = {}) {
  const calls = [];
  const fn = async (query, variables) => {
    calls.push({ query, variables });
    if (mode === 'throw') throw new Error('network down');
    if (mode === 'http500') return { ok: false, status: 500, json: async () => ({}) };
    if (mode === 'errors200') return { ok: true, status: 200, json: async () => ({ errors: [{ message: 'Preview API not enabled' }], data: null }) };
    if (mode === 'empty200') return twgOk({ atlassianUserInTeams: { edges: [] }, atlassianTeamMembers: { edges: [] } });
    if (query.includes('atlassianUserInTeams')) return twgOk({ atlassianUserInTeams: { edges: teams.map((t) => teamNode(t.id, t.name)), pageInfo: { hasNextPage: false } } });
    return twgOk({ atlassianTeamMembers: { edges: (members[variables.teamAri] || []).map((m) => userNode(m.accountId, m.name)), pageInfo: { hasNextPage: false } } });
  };
  fn.calls = calls;
  return fn;
}

const KUK = { id: 'ari:cloud:identity::team/kuk', name: 'Kukatpally Hospital Approvers' };
const GACH = { id: 'ari:cloud:identity::team/gac', name: 'Gachibowli Sample Medical Centre' };
const WORLD = { teams: [KUK, GACH, { id: 'ari:cloud:identity::team/x', name: 'Marketing' }], members: {
  [KUK.id]: [{ accountId: 'acc-asha', name: 'Asha Rao' }, { accountId: 'acc-bob', name: 'Bob' }],
  [GACH.id]: [{ accountId: 'acc-gita', name: 'Gita Shah' }]
} };

test('team names match hospitals case- and word-insensitively, ignoring "Sample"', () => {
  assert.ok(teamMatchesHospital('kukatpally', 'sample-kukatpally'));
  assert.ok(teamMatchesHospital('KUKATPALLY SAMPLE HOSPITAL', 'sample-kukatpally'));
  assert.ok(teamMatchesHospital('Hospital: Kukatpally Approvers', 'sample-kukatpally'));
  assert.ok(teamMatchesHospital('Nagar LB', 'sample-lb-nagar'));
  assert.ok(!teamMatchesHospital('Marketing', 'sample-kukatpally'));
  assert.ok(!teamMatchesHospital('Sample Hospital', 'sample-kukatpally'), 'generic words alone never match');
  assert.ok(!teamMatchesHospital('Nagar', 'sample-lb-nagar'), 'all distinguishing words are needed');
});

test('resolveApprovers: match returns team and members (name + accountId only), labelled live', async () => {
  const twg = fakeTwg(WORLD);
  const r = await resolveApprovers(twg, ['sample-kukatpally', 'sample-gachibowli', 'sample-madhapur'], ['acc-me']);
  assert.equal(r.source, 'Teamwork Graph (live)');
  assert.deepEqual(r.byHospital['sample-kukatpally'].members, [{ accountId: 'acc-asha', name: 'Asha Rao' }, { accountId: 'acc-bob', name: 'Bob' }]);
  assert.equal(r.byHospital['sample-kukatpally'].team, KUK.name);
  assert.equal(r.byHospital['sample-gachibowli'].members[0].name, 'Gita Shah');
  assert.equal(r.byHospital['sample-madhapur'], null, 'unmapped hospital stays null');
  assert.ok(!twg.calls.some((c) => /email/i.test(c.query)), 'email is never requested');
  assert.ok(twg.calls.every((c) => /query medimesh_/.test(c.query)));
});

test('resolveApprovers: no matching team, empty 200 and no people all give "no team mapped"', async () => {
  for (const world of [{ teams: [{ id: 't', name: 'Marketing' }] }, { mode: 'empty200' }]) {
    const r = await resolveApprovers(fakeTwg(world), ['sample-kukatpally'], ['acc-me']);
    assert.equal(r.source, null);
    assert.equal(r.byHospital['sample-kukatpally'], null);
  }
  const noPeople = await resolveApprovers(fakeTwg(WORLD), ['sample-kukatpally'], []);
  assert.equal(noPeople.source, null);
  const emptyTeam = await resolveApprovers(fakeTwg({ teams: [KUK], members: { [KUK.id]: [] } }), ['sample-kukatpally'], ['acc-me']);
  assert.equal(emptyTeam.source, null, 'a team with no members is not a mapping');
});

test('resolveApprovers: errors, HTTP 200 with GraphQL errors, thrown errors and a missing client never throw', async () => {
  for (const mode of ['http500', 'errors200', 'throw']) {
    const r = await resolveApprovers(fakeTwg({ ...WORLD, mode }), ['sample-kukatpally'], ['acc-me']);
    assert.equal(r.source, null, mode);
    assert.equal(r.byHospital['sample-kukatpally'], null, mode);
  }
  assert.equal((await resolveApprovers(undefined, ['sample-kukatpally'], ['acc-me'])).source, null);
});

const ctx = { principal: { accountId: 'acc-me' } };
const seeded = (twg) => {
  const jira = fakeJira(sampleAsJira());
  return { jira, actions: createActions(jira.request, NOW, twg, { sleep: async () => {} }) };
};

test('find-matches adds suggested approvers and the live source only when the graph answered', async () => {
  const { actions } = seeded(fakeTwg(WORLD));
  const r = await actions.findMatches({ needKey: 'MESH-1' }, ctx);
  assert.equal(r.suggestedApprovers.source, 'Teamwork Graph (live)');
  assert.deepEqual(r.suggestedApprovers.hospitals.map((h) => h.hospital).sort(), ['Gachibowli Sample Medical Centre', 'Kukatpally Sample Hospital']);
  const step = r.recommended.steps[0];
  assert.deepEqual([step.from, step.approver], ['sample-gachibowli', { name: 'Gita Shah', accountId: 'acc-gita', team: GACH.name }]);
  assert.ok(r.suggestedApprovers.unmapped.includes('Secunderabad Sample Hospital'));
  assert.ok(r.suggestedApprovers.hospitals.every((h) => h.approvers.every((a) => Object.keys(a).sort().join() === 'accountId,name')));
});

test('find-matches stays fully usable: "unavailable" when the graph fails, "No team mapped" when it is empty', async () => {
  for (const mode of ['http500', 'errors200', 'throw', 'empty200']) {
    const { actions } = seeded(fakeTwg({ ...WORLD, mode }));
    const r = await actions.findMatches({ needKey: 'MESH-1' }, ctx);
    assert.equal(r.status, 'OK', mode);
    assert.equal(r.relayChains.length, 1, mode);
    assert.equal(r.suggestedApprovers.source, null, mode);
    // A graph that FAILED is reported as unavailable (with Retry in the UI); a graph that answered with nothing is "No team mapped".
    if (mode === 'empty200') assert.equal(r.suggestedApprovers.note, 'No team mapped');
    else {
      assert.equal(r.suggestedApprovers.status, 'unavailable', mode);
      assert.match(r.suggestedApprovers.note, /temporarily unavailable - retry/);
    }
    assert.ok(r.recommended.steps.every((s) => s.approver === null));
  }
  const noClient = await seeded(null).actions.findMatches({ needKey: 'MESH-1' }, ctx);
  assert.equal(noClient.suggestedApprovers.note, 'No team mapped');
});

test('create-exchange-request assigns each task to the first member of the sending hospital team', async () => {
  const { jira, actions } = seeded(fakeTwg(WORLD));
  const r = await actions.createExchangeRequest({ needKey: 'MESH-1', offerKeys: 'MESH-2,MESH-4' }, ctx);
  assert.equal(r.status, 'CREATED');
  const [t1, t2] = jira.issues.slice(8);
  // Step 1 sends from Secunderabad (no team mapped): unassigned. Step 2 sends from Gachibowli: Gita.
  assert.equal(t1.fields.assignee, null);
  assert.equal(t2.fields.assignee.accountId, 'acc-gita');
  assert.match(JSON.stringify(t2.description), /Suggested approver: Gita Shah, Team Gachibowli Sample Medical Centre/);
  assert.deepEqual(r.tasks.map((t) => t.assignedTo ?? null), [null, 'Gita Shah']);
});

test('create-exchange-request creates unassigned tasks when no team resolves, and retries without an assignee Jira refuses', async () => {
  const plain = seeded(fakeTwg({ mode: 'errors200' }));
  const a = await plain.actions.createExchangeRequest({ needKey: 'MESH-1', offerKeys: 'MESH-2,MESH-4' }, ctx);
  assert.equal(a.status, 'CREATED');
  assert.ok(plain.jira.issues.slice(8).every((i) => i.fields.assignee === null));

  const bad = seeded(fakeTwg({ teams: [GACH], members: { [GACH.id]: [{ accountId: 'acc-bad', name: 'Not Assignable' }] } }));
  const b = await bad.actions.createExchangeRequest({ needKey: 'MESH-1', offerKeys: 'MESH-2,MESH-4' }, ctx);
  assert.equal(b.status, 'CREATED', 'a refused assignee never blocks the task');
  assert.equal(bad.jira.issues.length, 10);
  assert.ok(bad.jira.issues.slice(8).every((i) => i.fields.assignee === null));
  assert.ok(b.tasks.every((t) => !t.assignedTo));
});
