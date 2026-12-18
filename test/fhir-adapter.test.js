import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fhirToOffers } from '../src/lib/fhir-adapter.js';

const bundle = JSON.parse(readFileSync(new URL('./fixtures/fhir-sample-bundle.json', import.meta.url), 'utf8'));

test('FHIR Device + Organization map to offer shape (unit-tested sample bundle)', () => {
  const { offers, skipped } = fhirToOffers(bundle);
  assert.equal(offers.length, 2);
  assert.deepEqual(offers[0], {
    type: 'offer', hospital: 'hospital-kondapur-sample-hospital', hospitalName: 'Kondapur Sample Hospital', item: 'portable-ventilator',
    summary: 'Portable ventilator x1', expiry: '2027-05-31', certified: true, recalled: false, needsHumanReview: false, source: 'FHIR Device/dev-1'
  });
  assert.equal(offers[1].item, 'pulse-oximeter');
  assert.equal(offers[1].certified, false, 'certified is never assumed');
  assert.equal(offers[1].needsHumanReview, true);
  assert.deepEqual(skipped.map((s) => [s.id, s.reason]), [['dev-3', 'entered-in-error'], ['dev-4', 'no owner organization name']]);
});

test('patient references and Patient resources never appear in the output', () => {
  const text = JSON.stringify(fhirToOffers(bundle));
  assert.ok(!/patient|fictional|should-be-ignored/i.test(text));
});

test('empty or malformed input yields nothing', () => {
  assert.deepEqual(fhirToOffers(null), { offers: [], skipped: [] });
  assert.deepEqual(fhirToOffers({ entry: [{}] }), { offers: [], skipped: [] });
});
