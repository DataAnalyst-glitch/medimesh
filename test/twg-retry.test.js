import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runTwgQuery, runTwgPaged, RETRY_DELAY_MS, MAX_PAGES, USER_TEAMS_QUERY } from '../src/lib/twg.js';
import { resolveApprovers } from '../src/lib/approvers.js';

const ok = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
const bad500 = { ok: false, status: 500, json: async () => ({}) };
const teams = (from, to, hasNextPage) => ok({ atlassianUserInTeams: {
  edges: Array.from({ length: to - from }, (_, i) => ({ node: { __typename: 'AtlassianTeam', id: `t${from + i}`, displayName: `Team ${from + i}` } })),
  pageInfo: { hasNextPage, endCursor: hasNextPage ? `c${to}` : null }
} });
const silently = async (fn) => { const w = console.warn, l = console.log; console.warn = console.log = () => {}; try { return await fn(); } finally { console.warn = w; console.log = l; } };

test('one automatic retry with a short pause: a transient failure recovers', async () => {
  let n = 0;
  const pauses = [];
  const r = await silently(() => runTwgQuery(async () => (++n === 1 ? bad500 : teams(0, 2, false)), USER_TEAMS_QUERY, {}, 'atlassianUserInTeams', async (ms) => pauses.push(ms)));
  assert.equal(r.ok, true);
  assert.equal(n, 2);
  assert.deepEqual(pauses, [RETRY_DELAY_MS]);
  assert.ok(RETRY_DELAY_MS <= 1000, 'backoff is short');
});

test('two failures in a row stop after exactly one retry (no loop), for HTTP errors, GraphQL errors and exceptions', async () => {
  const kinds = [async () => bad500, async () => ({ ok: true, status: 200, json: async () => ({ errors: [{ message: 'nope' }] }) }), async () => { throw new Error('down'); }];
  for (const fn of kinds) {
    let n = 0;
    const r = await silently(() => runTwgQuery(async (...a) => { n++; return fn(...a); }, USER_TEAMS_QUERY, {}, 'atlassianUserInTeams', async () => {}));
    assert.equal(r.ok, false);
    assert.equal(n, 2);
  }
});

test('paging: follows the cursor past 25 teams and finds a team on page 3', async () => {
  const seen = [];
  const request = async (q, v) => {
    seen.push(v.after);
    return v.after === null ? teams(0, 25, true) : v.after === 'c25' ? teams(25, 50, true) : teams(50, 60, false);
  };
  const r = await silently(() => runTwgPaged(request, USER_TEAMS_QUERY, { userId: 'u' }, 'atlassianUserInTeams', async () => {}));
  assert.equal(r.ok, true);
  assert.equal(r.nodes.length, 60);
  assert.deepEqual(seen, [null, 'c25', 'c50']);
});

test('paging: a failing later page fails the whole lookup, and a runaway cursor is capped', async () => {
  const failLater = await silently(() => runTwgPaged(async (q, v) => (v.after === null ? teams(0, 25, true) : bad500), USER_TEAMS_QUERY, {}, 'atlassianUserInTeams', async () => {}));
  assert.equal(failLater.ok, false);
  let calls = 0;
  const endless = await silently(() => runTwgPaged(async () => { calls++; return teams(0, 25, true); }, USER_TEAMS_QUERY, {}, 'atlassianUserInTeams', async () => {}));
  assert.equal(endless.ok, true);
  assert.equal(calls, MAX_PAGES);
});

test('graph status: live, none (answered but nothing mapped), unavailable (failed twice), recovered after one failure', async () => {
  const world = (fail) => {
    let failures = fail;
    return async (query) => {
      if (query.includes('atlassianUserInTeams')) {
        if (failures > 0) { failures--; return bad500; }
        return ok({ atlassianUserInTeams: { edges: [{ node: { __typename: 'AtlassianTeam', id: 'ari:team/k', displayName: 'Kukatpally' } }], pageInfo: { hasNextPage: false } } });
      }
      return ok({ atlassianTeamMembers: { edges: [{ node: { __typename: 'AtlassianUser', accountId: 'a1', name: 'Asha' } }], pageInfo: { hasNextPage: false } } });
    };
  };
  const run = (req, hospitals = ['sample-kukatpally']) => silently(() => resolveApprovers(req, hospitals, ['acc-me'], async () => {}));
  assert.equal((await run(world(0))).graph, 'live');
  assert.equal((await run(world(1))).graph, 'live', 'one transient failure is retried away');
  const down = await run(world(99));
  assert.equal(down.graph, 'unavailable');
  assert.equal(down.source, null);
  assert.equal((await run(world(0), ['sample-madhapur'])).graph, 'none');
  assert.equal((await run(null)).graph, 'off');
});

test('diagnostic logs are shape-only: no team names, member names, ids or emails', async () => {
  const lines = [];
  const w = console.warn, l = console.log;
  console.warn = console.log = (m) => lines.push(String(m));
  try {
    await resolveApprovers(async (query) => (query.includes('atlassianUserInTeams')
      ? ok({ atlassianUserInTeams: { edges: [{ node: { __typename: 'AtlassianTeam', id: 'ari:team/SECRETID', displayName: 'Kukatpally Secret Team' } }], pageInfo: { hasNextPage: false } } })
      : ok({ atlassianTeamMembers: { edges: [{ node: { __typename: 'AtlassianUser', accountId: 'ACCSECRET', name: 'Asha Private' } }], pageInfo: { hasNextPage: false } } })),
    ['sample-kukatpally'], ['acc-me'], async () => {});
  } finally { console.warn = w; console.log = l; }
  assert.ok(lines.length > 0);
  assert.ok(!/SECRET|Asha|Private|@/.test(lines.join('\n')));
});
