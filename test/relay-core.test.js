import { test } from 'node:test';
import assert from 'node:assert/strict';
import { issueToRecord, ineligibleReason, findMatches } from '../src/lib/relay-core.js';
import { distanceKm } from '../src/lib/hospitals.js';
import { sampleAsJira, jiraIssue } from './support.js';

const TODAY = '2026-12-19';
const rec = (key, type, hospital, item, o = {}) => ({
  key, type, hospital, item, itemName: item, quantity: 1, priority: 'Medium', expiry: null, certified: true, recalled: false, sample: false, summary: item, ...o
});
const sampleRecords = () => sampleAsJira().map(issueToRecord);

test('issueToRecord parses labels, quantity and priority', () => {
  const r = issueToRecord(jiraIssue('MESH-2', 'Portable ventilator x1', ['mesh-offer', 'hospital-sample-gachibowli', 'item-ventilator', 'expiry-2027-06-30', 'certified'], 'High'));
  assert.deepEqual([r.type, r.hospital, r.item, r.itemName, r.quantity, r.priority, r.expiry, r.certified, r.recalled], ['offer', 'sample-gachibowli', 'ventilator', 'Portable ventilator', 1, 'High', '2027-06-30', true, false]);
  assert.equal(issueToRecord(jiraIssue('MESH-9', 'x', ['random'])), null);
  assert.equal(issueToRecord(jiraIssue('MESH-9', 'Pulse oximeter x10', ['mesh-need', 'hospital-h', 'item-pulse-oximeter'])).quantity, 10);
});

test('eligibility: recalled, expired, uncertified are excluded; precedence recalled > expired > uncertified', () => {
  assert.equal(ineligibleReason(rec('o', 'offer', 'h', 'x', { recalled: true, expiry: '2020-01-01', certified: false }), TODAY), 'recalled');
  assert.equal(ineligibleReason(rec('o', 'offer', 'h', 'x', { expiry: '2026-12-18' }), TODAY), 'expired');
  assert.equal(ineligibleReason(rec('o', 'offer', 'h', 'x', { certified: false }), TODAY), 'uncertified');
  assert.equal(ineligibleReason(rec('o', 'offer', 'h', 'x', { expiry: TODAY }), TODAY), null, 'expiring today is still usable');
  assert.equal(ineligibleReason(rec('o', 'offer', 'h', 'x'), TODAY), null, 'no expiry label means no expiry');
});

test('direct match found; ineligible offers never matched but reported in excluded', () => {
  const records = [
    rec('N1', 'need', 'a', 'vent'),
    rec('O1', 'offer', 'b', 'vent', { recalled: true }),
    rec('O2', 'offer', 'c', 'vent', { expiry: '2020-01-01' }),
    rec('O3', 'offer', 'd', 'vent', { certified: false }),
    rec('O4', 'offer', 'e', 'vent')
  ];
  const r = findMatches(records, { today: TODAY });
  assert.deepEqual(r.directMatches.map((m) => m.offerKeys), ['O4']);
  assert.deepEqual(r.excluded.map((e) => [e.key, e.reason]), [['O1', 'recalled'], ['O2', 'expired'], ['O3', 'uncertified']]);
  assert.equal(r.relayChains.length, 0);
});

test('nothing eligible -> empty results, never a recommendation', () => {
  const r = findMatches([rec('N1', 'need', 'a', 'vent'), rec('O1', 'offer', 'b', 'vent', { recalled: true })], { today: TODAY });
  assert.deepEqual([r.directMatches, r.relayChains], [[], []]);
  assert.equal(r.excluded.length, 1);
});

test('a hospital never matches itself; insufficient quantity does not match', () => {
  const r = findMatches([rec('N1', 'need', 'a', 'vent', { quantity: 2 }), rec('O1', 'offer', 'a', 'vent', { quantity: 5 }), rec('O2', 'offer', 'b', 'vent', { quantity: 1 })], { today: TODAY });
  assert.equal(r.directMatches.length, 0);
});

test('relay chain A needs X; B offers X needs Y; C offers Y', () => {
  const r = findMatches([rec('N1', 'need', 'a', 'x'), rec('O1', 'offer', 'b', 'x'), rec('N2', 'need', 'b', 'y'), rec('O2', 'offer', 'c', 'y')], { today: TODAY, needKey: 'N1' });
  assert.equal(r.relayChains.length, 1);
  const chain = r.relayChains[0];
  assert.equal(chain.hops, 2);
  assert.equal(chain.offerKeys, 'O1,O2');
  // execution order: C sends Y to B first, then B sends X to A
  assert.deepEqual(chain.steps.map((s) => [s.order, s.from, s.to, s.item]), [[1, 'c', 'b', 'y'], [2, 'b', 'a', 'x']]);
});

test('relay chain is limited to 3 hospitals and never revisits a hospital', () => {
  const four = [rec('N1', 'need', 'a', 'x'), rec('O1', 'offer', 'b', 'x'), rec('N2', 'need', 'b', 'y'), rec('O2', 'offer', 'c', 'y'), rec('N3', 'need', 'c', 'z'), rec('O3', 'offer', 'd', 'z')];
  const r = findMatches(four, { today: TODAY, needKey: 'N1' });
  assert.deepEqual(r.relayChains.map((c) => c.offerKeys), ['O1,O2'], 'no 4-hospital chain');
  const loop = [rec('N1', 'need', 'a', 'x'), rec('O1', 'offer', 'b', 'x'), rec('N2', 'need', 'b', 'y'), rec('O2', 'offer', 'a', 'y')];
  assert.equal(findMatches(loop, { today: TODAY, needKey: 'N1' }).relayChains.length, 0, 'A cannot be both start and supplier');
});

test('relay never uses an ineligible link', () => {
  const r = findMatches([rec('N1', 'need', 'a', 'x'), rec('O1', 'offer', 'b', 'x'), rec('N2', 'need', 'b', 'y'), rec('O2', 'offer', 'c', 'y', { recalled: true })], { today: TODAY });
  assert.equal(r.relayChains.length, 0);
});

test('ranking: fewer hops, then earlier expiry, then nearer distance', () => {
  const records = [
    rec('N1', 'need', 'sample-kukatpally', 'x'),
    rec('O-late', 'offer', 'sample-madhapur', 'x', { expiry: '2028-01-01' }),
    rec('O-soon', 'offer', 'sample-lb-nagar', 'x', { expiry: '2027-01-01' }),
    rec('O-none-near', 'offer', 'sample-gachibowli', 'x'),
    rec('O-none-far', 'offer', 'sample-secunderabad', 'x')
  ];
  const order = findMatches(records, { today: TODAY }).directMatches.map((m) => m.offerKeys);
  assert.deepEqual(order, ['O-soon', 'O-late', 'O-none-near', 'O-none-far']);
  // hops dominate expiry: a direct match with no expiry beats a relay chain with early expiry
  const mixed = [rec('N1', 'need', 'a', 'x'), rec('O1', 'offer', 'b', 'x', { expiry: '2027-01-01' }), rec('N2', 'need', 'b', 'y'), rec('O2', 'offer', 'c', 'y', { expiry: '2026-12-25' }), rec('O3', 'offer', 'd', 'x')];
  const r = findMatches(mixed, { today: TODAY, needKey: 'N1' });
  assert.equal(r.directMatches.length, 2);
  assert.equal(r.relayChains[0].earliestExpiry, '2026-12-25');
});

test('output is deterministic regardless of input order', () => {
  const a = sampleRecords();
  const b = [...a].reverse();
  assert.deepEqual(findMatches(a, { today: TODAY }), findMatches(b, { today: TODAY }));
});

test('sample network: guaranteed relay, a direct match, decoy excluded, no-match need', () => {
  const r = findMatches(sampleRecords(), { today: TODAY });
  assert.equal(r.relayChains.length, 1);
  assert.deepEqual(r.relayChains[0].steps.map((s) => [s.fromName, s.toName, s.item]), [
    ['Secunderabad Sample Hospital', 'Gachibowli Sample Medical Centre', 'Pulse oximeter'],
    ['Gachibowli Sample Medical Centre', 'Kukatpally Sample Hospital', 'Portable ventilator']
  ]);
  assert.ok(r.directMatches.some((m) => m.needKey === 'MESH-6' && m.offerKeys === 'MESH-5'), 'ultrasound direct match');
  assert.deepEqual(r.excluded.map((e) => [e.key, e.reason]), [['MESH-7', 'recalled']]);
  assert.ok(!JSON.stringify([r.directMatches, r.relayChains]).includes('MESH-7'), 'recalled decoy never recommended');
  assert.ok(!r.directMatches.some((m) => m.needKey === 'MESH-8'), 'defibrillator need has no match');
});

test('distance placeholder is symmetric and null for unknown hospitals', () => {
  assert.equal(distanceKm('sample-kukatpally', 'sample-madhapur'), distanceKm('sample-madhapur', 'sample-kukatpally'));
  assert.equal(distanceKm('nope', 'sample-madhapur'), null);
  assert.throws(() => findMatches([], {}), /today/);
});
