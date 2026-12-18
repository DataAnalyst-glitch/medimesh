import { test } from 'node:test';
import assert from 'node:assert/strict';
import { issueToRecord, findMatches, resolveNeeds, explain, rejectedFor, impactSummary, analyze, simulateWithdraw } from '../src/lib/relay-core.js';
import { createActions } from '../src/lib/actions-core.js';
import { fakeJira, sampleAsJira } from './support.js';

const TODAY = '2026-12-19';
const records = () => sampleAsJira().map(issueToRecord);
const rec = (key, type, hospital, item, o = {}) => ({ key, type, hospital, item, itemName: item, quantity: 1, priority: 'Medium', expiry: null, certified: true, recalled: false, sample: false, summary: item, ...o });

// ---- Regression: the Rovo agent sends free text, not slugs ----
test('REGRESSION: agent inputs ("portable ventilator", hospital name, string quantity) find the relay', async () => {
  const actions = createActions(fakeJira(sampleAsJira()).request, () => new Date(`${TODAY}T10:00:00Z`));
  const asAgentSendsIt = [
    { item: 'portable ventilator', hospital: 'Kukatpally Sample Hospital', quantity: '1' }, // the failing production prompt
    { item: 'Ventilators', hospital: 'kukatpally' },
    { needKey: 'Kukatpally Sample Hospital' },
    { needKey: 'mesh-1' },
    { item: 'PORTABLE VENTILATOR', quantity: 1 },
    { hospital: 'Kukatpally', item: 'ventilator', quantity: 1 }
  ];
  for (const payload of asAgentSendsIt) {
    const r = await actions.findMatches(payload);
    assert.equal(r.status, 'OK', JSON.stringify(payload));
    assert.deepEqual(r.needsSearched, ['MESH-1'], JSON.stringify(payload));
    assert.equal(r.relayChains.length, 1, JSON.stringify(payload));
    assert.ok(r.rejected.some((x) => x.offerKey === 'MESH-7' && x.code === 'recalled'));
    assert.ok(r.excluded.some((x) => x.key === 'MESH-7'));
  }
});

test('a request that matches no need says so and lists the open needs (never a silent empty result)', async () => {
  const actions = createActions(fakeJira(sampleAsJira()).request, () => new Date(`${TODAY}T10:00:00Z`));
  const r = await actions.findMatches({ item: 'MRI scanner' });
  assert.match(r.message, /No open need matches that request. Open needs: MESH-1 /);
  assert.deepEqual(r.relayChains, []);
});

test('resolveNeeds: key, hospital, item, plurals, quantity string/number; no filter = all needs', () => {
  const rs = records();
  assert.deepEqual(resolveNeeds(rs, {}).needs.map((n) => n.key), ['MESH-1', 'MESH-3', 'MESH-6', 'MESH-8']);
  assert.deepEqual(resolveNeeds(rs, { item: 'pulse oximeters' }).needs.map((n) => n.key), ['MESH-3']);
  assert.deepEqual(resolveNeeds(rs, { hospital: 'Banjara Hills' }).needs.map((n) => n.key), ['MESH-8']);
  assert.deepEqual(resolveNeeds(rs, { item: 'pulse oximeter', quantity: '10' }).needs.map((n) => n.key), ['MESH-3']);
  assert.deepEqual(resolveNeeds(rs, { hospital: 'nowhere' }).needs, []);
  const q = resolveNeeds([rec('N1', 'need', 'a', 'valve', { quantity: 1 }), rec('N2', 'need', 'a', 'valve', { quantity: 5 })], { item: 'valve', quantity: 5 });
  assert.deepEqual(q.needs.map((n) => n.key), ['N2']);
  const ignored = resolveNeeds([rec('N1', 'need', 'a', 'valve'), rec('N2', 'need', 'b', 'valve')], { item: 'valve', quantity: 7 });
  assert.equal(ignored.needs.length, 2);
  assert.match(ignored.notes[0], /quantity was ignored/);
});

// ---- a) explain ----
test('explain gives score breakdown and a plain-English reason', () => {
  const r = findMatches(records(), { today: TODAY, needKeys: ['MESH-1'] });
  const direct = explain(r.directMatches[0], TODAY);
  assert.deepEqual(direct.score, { hops: 1, expiryMarginDays: 193, totalDistanceKm: 8.1 });
  assert.match(direct.why, /single transfer, 8\.1 km .*earliest expiry in 193 days/);
  const relay = explain(r.relayChains[0], TODAY);
  assert.equal(relay.score.hops, 2);
  assert.match(relay.why, /2 transfers/);
  assert.match(relay.why, /Also serves Gachibowli Sample Medical Centre's own open need MESH-3/);
  assert.equal(explain({ ...r.directMatches[0], earliestExpiry: null, totalDistanceKm: null }, TODAY).score.expiryMarginDays, null);
});

// ---- b) rejected ----
test('rejectedFor covers recalled, expired, uncertified, same_hospital, quantity_short', () => {
  const rs = [
    rec('N1', 'need', 'a', 'v', { quantity: 2 }),
    rec('O1', 'offer', 'b', 'v', { recalled: true }),
    rec('O2', 'offer', 'c', 'v', { expiry: '2020-01-01' }),
    rec('O3', 'offer', 'd', 'v', { certified: false }),
    rec('O4', 'offer', 'a', 'v', { quantity: 5 }),
    rec('O5', 'offer', 'e', 'v', { quantity: 1 }),
    rec('O6', 'offer', 'f', 'v', { quantity: 2 }),
    rec('O7', 'offer', 'g', 'other')
  ];
  const out = rejectedFor(rs, rs.filter((r) => r.type === 'need'), TODAY);
  assert.deepEqual(out.map((x) => [x.offerKey, x.code]), [['O1', 'recalled'], ['O2', 'expired'], ['O3', 'uncertified'], ['O4', 'same_hospital'], ['O5', 'quantity_short']]);
  assert.match(out[0].why, /O1 not used for N1: the offer is recalled/);
});

// ---- d) impact ----
test('impactSummary counts only real data', () => {
  assert.deepEqual(impactSummary(records(), TODAY), { openNeeds: 4, openOffers: 4, matchedNeeds: 3, unmatchedNeeds: 1, excludedUnsafe: 1 });
  assert.deepEqual(impactSummary([], TODAY), { openNeeds: 0, openOffers: 0, matchedNeeds: 0, unmatchedNeeds: 0, excludedUnsafe: 0 });
});

// ---- analyze: plans ----
test('analyze: recommended = fewest transfers, alternatives include the relay, never the recalled offer', () => {
  const r = analyze(records(), { today: TODAY, needKeys: ['MESH-1'] });
  assert.equal(r.recommended.offerKeys, 'MESH-2');
  assert.match(r.recommended.recommendedBecause, /fewest transfers/);
  assert.deepEqual(r.alternatives.map((a) => a.offerKeys), ['MESH-2,MESH-4']);
  assert.ok(r.alternatives.every((a) => a.why && a.score));
  assert.ok(!JSON.stringify([r.recommended, r.alternatives]).includes('MESH-7'));
  const none = analyze(records(), { today: TODAY, needKeys: ['MESH-8'] });
  assert.equal(none.recommended, null);
});

// ---- c) simulateWithdraw ----
test('simulateWithdraw: removing Gachibowli kills the ventilator plan; pure (inputs untouched)', () => {
  const rs = records();
  const snapshot = JSON.stringify(rs);
  const sim = simulateWithdraw(rs, { hospital: 'Gachibowli' }, { today: TODAY });
  assert.equal(JSON.stringify(rs), snapshot);
  assert.deepEqual(sim.withdrawn.map((w) => w.key), ['MESH-2']);
  const vent = sim.changes.find((c) => c.needKey === 'MESH-1');
  assert.deepEqual([vent.status, vent.before, vent.after], ['lost', 'MESH-2', null]);
  assert.equal(sim.impactBefore.matchedNeeds, 3);
  assert.equal(sim.impactAfter.matchedNeeds, 2);
  assert.match(sim.summary, /1 left without any eligible match/);
});

test('simulateWithdraw: reroutes when an alternative exists; reports nothing for unknown offers', () => {
  const rs = [rec('N1', 'need', 'a', 'x'), rec('O1', 'offer', 'b', 'x', { expiry: '2027-01-01' }), rec('O2', 'offer', 'c', 'x', { expiry: '2028-01-01' })];
  const sim = simulateWithdraw(rs, { offerKey: 'o1' }, { today: TODAY });
  const c = sim.changes[0];
  assert.deepEqual([c.status, c.before, c.after, c.newBestPlan.offerKeys], ['rerouted', 'O1', 'O2', 'O2']);
  assert.match(simulateWithdraw(rs, { offerKey: 'NOPE' }, { today: TODAY }).summary, /nothing was simulated/);
});

test('what-if action is read-only and validates input', async () => {
  const jira = fakeJira(sampleAsJira());
  const actions = createActions(jira.request, () => new Date(`${TODAY}T10:00:00Z`));
  const r = await actions.whatIf({ hospital: 'Gachibowli' });
  assert.equal(r.status, 'OK');
  assert.equal(r.simulation, true);
  assert.equal((await actions.whatIf({})).status, 'ERROR');
  assert.equal((await actions.whatIf({ offerKey: 'junk' })).status, 'ERROR');
  assert.equal(jira.calls.filter((c) => c.method === 'POST' && c.path !== '/rest/api/3/search/jql').length, 0);
});
