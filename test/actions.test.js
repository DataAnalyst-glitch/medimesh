import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createActions } from '../src/lib/actions-core.js';
import { fakeJira, sampleAsJira, bad } from './support.js';

const NOW = () => new Date('2026-12-19T10:00:00Z');
const seeded = () => {
  const jira = fakeJira(sampleAsJira());
  return { jira, actions: createActions(jira.request, NOW) };
};
const writes = (jira) => jira.calls.filter((c) => c.method === 'POST' && c.path !== '/rest/api/3/search/jql');

test('load-sample-network creates 8 sample issues and is idempotent', async () => {
  const jira = fakeJira();
  const actions = createActions(jira.request, NOW);
  const first = await actions.loadSampleNetwork();
  assert.equal(first.created, 8);
  const second = await actions.loadSampleNetwork();
  assert.deepEqual([second.created, second.skippedExisting], [0, 8]);
  assert.equal(jira.issues.length, 8);
  assert.ok(jira.issues.every((i) => i.fields.labels.includes('mesh-sample')));
  assert.match(JSON.stringify(jira.issues[0].description), /SAMPLE DATA/);
});

test('search-resources filters and flags ineligible offers; empty result says so', async () => {
  const { actions } = seeded();
  const r = await actions.searchResources({ type: 'offer', item: 'ventilator' });
  assert.equal(r.count, 2);
  assert.deepEqual(r.results.map((x) => [x.key, x.eligible, x.ineligibleReason]), [['MESH-2', true, null], ['MESH-7', false, 'recalled']]);
  const none = await actions.searchResources({ item: 'mri' });
  assert.equal(none.count, 0);
  assert.match(none.message, /No open/);
});

test('find-matches returns the relay chain, filters by need, rejects bad keys, reports nothing found', async () => {
  const { actions } = seeded();
  const all = await actions.findMatches({});
  assert.equal(all.relayChains.length, 1);
  assert.equal(all.relayChains[0].offerKeys, 'MESH-2,MESH-4');
  assert.equal(all.dataLabel, 'Jira (live)');
  const noMatch = await actions.findMatches({ needKey: 'MESH-8' });
  assert.match(noMatch.message, /No eligible/);
  assert.match((await actions.findMatches({ needKey: 'bogus' })).message, /No open need matches/);
  assert.match((await actions.findMatches({ needKey: 'MESH-2' })).message, /No open need matches/, 'an offer key is not a need');
});

test('create-exchange-request creates one linked task per step, labelled for approval, and is not repeated', async () => {
  const { jira, actions } = seeded();
  const r = await actions.createExchangeRequest({ needKey: 'MESH-1', offerKeys: 'MESH-2,MESH-4' });
  assert.equal(r.status, 'CREATED');
  assert.equal(r.tasks.length, 2);
  assert.deepEqual(r.linkErrors, []);
  const created = jira.issues.slice(8);
  assert.equal(created.length, 2);
  assert.match(JSON.stringify(created[0].description), /APPROVAL REQUIRED/);
  assert.match(created[0].fields.summary, /Approve transfer 1\/2: Pulse oximeter/);
  assert.ok(created[0].fields.labels.includes('mesh-exchange'));
  // 1 step-to-step link + 2 links per step
  assert.equal(jira.calls.filter((c) => c.path === '/rest/api/3/issueLink').length, 5);
  const again = await actions.createExchangeRequest({ needKey: 'MESH-1', offerKeys: 'MESH-2,MESH-4' });
  assert.equal(again.status, 'ALREADY_REQUESTED');
  assert.equal(jira.issues.length, 10, 'no duplicate tasks');
});

test('create-exchange-request refuses ineligible, invented or malformed input and writes nothing', async () => {
  const { jira, actions } = seeded();
  const before = jira.issues.length;
  for (const payload of [
    { needKey: 'MESH-1', offerKeys: 'MESH-7' },        // recalled decoy
    { needKey: 'MESH-1', offerKeys: 'MESH-99' },       // not a match
    { needKey: 'MESH-1', offerKeys: 'MESH-4,MESH-2' }, // wrong order
    { needKey: 'MESH-1', offerKeys: '' },
    { needKey: 'PROJ-1', offerKeys: 'MESH-2' }
  ]) {
    assert.equal((await actions.createExchangeRequest(payload)).status, 'ERROR', JSON.stringify(payload));
  }
  assert.equal(jira.issues.length, before);
  assert.equal(writes(jira).length, 0);
});

test('read actions never write', async () => {
  const { jira, actions } = seeded();
  await actions.searchResources({});
  await actions.findMatches({});
  await actions.getExchangeStatus({});
  assert.equal(writes(jira).length, 0);
});

test('get-exchange-status lists tasks and reports done only when all are done', async () => {
  const { jira, actions } = seeded();
  assert.match((await actions.getExchangeStatus({})).message, /No exchange/);
  await actions.createExchangeRequest({ needKey: 'MESH-1', offerKeys: 'MESH-2,MESH-4' });
  const s = await actions.getExchangeStatus({ needKey: 'MESH-1' });
  assert.equal(s.count, 2);
  assert.equal(s.allApprovedAndDone, false);
  jira.issues.slice(8).forEach((i) => (i.fields.status = { name: 'Done', statusCategory: { key: 'done' } }));
  assert.equal((await actions.getExchangeStatus({ needKey: 'MESH-1' })).allApprovedAndDone, true);
});

test('Jira failures are reported, never thrown or faked', async () => {
  const actions = createActions(async () => bad(403, { errorMessages: ['no permission'] }), NOW);
  for (const r of [await actions.searchResources({}), await actions.findMatches({}), await actions.getExchangeStatus({}), await actions.loadSampleNetwork(), await actions.createExchangeRequest({ needKey: 'MESH-1', offerKeys: 'MESH-2' })]) {
    assert.equal(r.status, 'ERROR');
    assert.match(r.message, /403/);
  }
  const boom = createActions(async () => { throw new Error('network down'); }, NOW);
  assert.match((await boom.findMatches({})).message, /network down/);
});
