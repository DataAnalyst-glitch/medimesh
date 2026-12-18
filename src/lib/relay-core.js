// ============================================================
// MediMesh core: pure functions, no Jira, no Forge, no clock.
//
// Input  : "records" = open Jira issues turned into plain records (see issueToRecord).
// Output : { directMatches[], relayChains[], excluded[] }, deterministic.
//
// Rules (all enforced here, never by a prompt):
//   - Only OFFERS are screened. An offer that is recalled, expired or not
//     certified is never matched; it is listed in `excluded` with the reason.
//   - Direct match : a need and an eligible offer for the same item at ANOTHER
//     hospital, with offer quantity >= need quantity.
//   - Relay chain  : A needs X; B offers X but itself needs Y; C offers Y.
//     Found by breadth-first search over "offers what the next one needs",
//     at most MAX_HOSPITALS (3) hospitals, so at most 2 transfers.
//     A hospital appears once per chain.
//   - Ranking      : fewer hops, then earliest expiry first (use it before it
//     expires; no expiry sorts last), then total distance (placeholder table),
//     then issue keys, so the same input always gives the same output.
// ============================================================
import { distanceKm, hospitalName } from './hospitals.js';

export const MAX_HOSPITALS = 3;
const NO_EXPIRY = '9999-12-31';

const labelValue = (labels, prefix) => {
  const hit = labels.find((l) => l.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : null;
};

// Converts a Jira issue (REST shape) into a plain record, or null if it is not a valid MediMesh issue.
export function issueToRecord(issue) {
  const labels = issue?.fields?.labels || [];
  const type = labels.includes('mesh-offer') ? 'offer' : labels.includes('mesh-need') ? 'need' : null;
  const hospital = labelValue(labels, 'hospital-');
  const item = labelValue(labels, 'item-');
  if (!type || !hospital || !item) return null;
  const summary = String(issue.fields.summary || '');
  const qty = /\bx\s*(\d+)\s*$/i.exec(summary);
  const expiry = labelValue(labels, 'expiry-');
  return {
    key: issue.key,
    type,
    hospital,
    item,
    itemName: summary.replace(/\s*\bx\s*\d+\s*$/i, '').trim() || item,
    quantity: qty ? Number(qty[1]) : 1,
    priority: issue.fields.priority?.name || null,
    expiry: /^\d{4}-\d{2}-\d{2}$/.test(expiry || '') ? expiry : null,
    certified: labels.includes('certified'),
    recalled: labels.includes('recalled'),
    sample: labels.includes('mesh-sample'),
    summary
  };
}

// Why an offer cannot be used, or null if it is eligible. Precedence: recalled, expired, uncertified.
// `today` is an ISO date (YYYY-MM-DD); an offer is expired when its expiry date is before today.
export function ineligibleReason(offer, today) {
  if (offer.recalled) return 'recalled';
  if (offer.expiry && offer.expiry < today) return 'expired';
  if (!offer.certified) return 'uncertified';
  return null;
}

// "MESH-10" sorts after "MESH-9".
const byKey = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true });

// One transfer: the offer's hospital sends the item to the need's hospital.
function stepOf(need, offer) {
  return {
    needKey: need.key,
    offerKey: offer.key,
    from: offer.hospital,
    fromName: hospitalName(offer.hospital),
    to: need.hospital,
    toName: hospitalName(need.hospital),
    item: offer.itemName,
    quantity: need.quantity,
    needPriority: need.priority,
    expiry: offer.expiry,
    distanceKm: distanceKm(offer.hospital, need.hospital)
  };
}

// Builds a match from root-first steps (step 0 serves the original need).
function toMatch(rootNeed, steps) {
  const expiries = steps.map((s) => s.expiry).filter(Boolean).sort();
  const dists = steps.map((s) => s.distanceKm);
  const total = dists.every((d) => d !== null) ? Math.round(dists.reduce((a, b) => a + b, 0) * 10) / 10 : null;
  return {
    needKey: rootNeed.key,
    needPriority: rootNeed.priority,
    hops: steps.length,
    // Passed to create-exchange-request exactly as given.
    offerKeys: steps.map((s) => s.offerKey).join(','),
    earliestExpiry: expiries[0] || null,
    totalDistanceKm: total,
    // Execution order: the far end of the chain moves first.
    steps: [...steps].reverse().map((s, i) => ({ order: i + 1, ...s }))
  };
}

const rankKey = (m) => [m.hops, m.earliestExpiry || NO_EXPIRY, m.totalDistanceKm ?? Infinity, m.offerKeys, m.needKey];
function compareMatches(a, b) {
  const ka = rankKey(a);
  const kb = rankKey(b);
  for (let i = 0; i < ka.length; i++) {
    if (ka[i] === kb[i]) continue;
    if (typeof ka[i] === 'number') return ka[i] - kb[i];
    return byKey(ka[i], kb[i]);
  }
  return 0;
}

// Main entry. `records` may mix offers and needs. Options: today (required ISO date),
// needKey / item (optional filters on which NEEDS are searched).
export function findMatches(records, { today, needKey = null, item = null } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today || '')) throw new Error('findMatches needs today as YYYY-MM-DD');
  const offers = records.filter((r) => r.type === 'offer');
  const needs = records.filter((r) => r.type === 'need');

  const excluded = [];
  const usable = [];
  for (const offer of offers) {
    const reason = ineligibleReason(offer, today);
    if (reason) {
      excluded.push({ key: offer.key, hospital: offer.hospital, item: offer.itemName, reason });
    } else {
      usable.push(offer);
    }
  }
  excluded.sort((a, b) => byKey(a.key, b.key));

  const needsOf = (hospital) => needs.filter((n) => n.hospital === hospital).sort((a, b) => byKey(a.key, b.key));
  // Eligible offers that can serve `need` from a hospital not already in the path.
  const offersFor = (need, path) =>
    usable
      .filter((o) => o.item === need.item && o.quantity >= need.quantity && !path.includes(o.hospital))
      .sort((a, b) => byKey(a.key, b.key));

  const rootNeeds = needs.filter((n) => (!needKey || n.key === needKey) && (!item || n.item === item));
  const directMatches = [];
  const relayChains = [];

  for (const root of rootNeeds) {
    // Breadth-first: each queue entry is a path that still has one unserved need.
    const queue = [{ hospitals: [root.hospital], steps: [], pending: root }];
    while (queue.length) {
      const cur = queue.shift();
      for (const offer of offersFor(cur.pending, cur.hospitals)) {
        const steps = [...cur.steps, stepOf(cur.pending, offer)];
        const hospitals = [...cur.hospitals, offer.hospital];
        (steps.length === 1 ? directMatches : relayChains).push(toMatch(root, steps));
        if (hospitals.length < MAX_HOSPITALS) {
          for (const next of needsOf(offer.hospital)) queue.push({ hospitals, steps, pending: next });
        }
      }
    }
  }
  directMatches.sort(compareMatches);
  relayChains.sort(compareMatches);
  return { directMatches, relayChains, excluded };
}
