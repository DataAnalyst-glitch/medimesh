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

// Any Jira issue key (the data project is configurable, default MESH).
export const NEED_KEY = /^[A-Z][A-Z0-9_]{1,9}-\d+$/i;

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
export function findMatches(records, { today, needKey = null, needKeys = null, item = null } = {}) {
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

  const rootNeeds = needs.filter((n) => (!needKey || n.key === needKey) && (!needKeys || needKeys.includes(n.key)) && (!item || n.item === item));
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

// ============================================================
// Forgiving input resolution (the Rovo agent passes free text, not slugs).
// "portable ventilator", "Ventilators", "Kukatpally Sample Hospital", "kukatpally",
// "MESH-1" and quantity "1" or 1 all resolve to the right needs.
// ============================================================
const STOP = new Set(['sample', 'hospital', 'medical', 'centre', 'center', 'the', 'a', 'an', 'of', 'portable', 'need', 'needs', 'urgently', 'for', 'x']);
export const tokens = (text) =>
  String(text ?? '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((t) => (t.length > 3 && t.endsWith('s') ? t.slice(0, -1) : t))
    .filter((t) => !STOP.has(t));

// True when every meaningful word of the query appears in the text. A query with no meaningful word matches nothing.
const containsAll = (query, text) => {
  const q = tokens(query);
  const have = new Set(tokens(text));
  return q.length > 0 && q.every((t) => have.has(t));
};
export const matchesHospital = (rec, query) => containsAll(query, `${rec.hospital} ${hospitalName(rec.hospital)}`);
export const matchesItem = (rec, query) => containsAll(query, `${rec.item} ${rec.itemName}`);

// Picks which open needs a request is about. Returns { needs, notes[] }.
// Nothing given -> every open need. Something given but nothing matches -> needs: [] (never silently "everything").
export function resolveNeeds(records, { needKey, hospital, item, quantity } = {}) {
  const all = records.filter((r) => r.type === 'need');
  const notes = [];
  let pool = all;
  const keyText = String(needKey ?? '').trim();
  let hospitalQ = String(hospital ?? '').trim();
  let itemQ = String(item ?? '').trim();
  let asked = false;

  if (keyText) {
    asked = true;
    if (NEED_KEY.test(keyText)) {
      pool = pool.filter((n) => n.key === keyText.toUpperCase());
    } else if (!hospitalQ && all.some((n) => matchesHospital(n, keyText))) {
      hospitalQ = keyText; // the agent put a hospital name in the key field
    } else if (!itemQ) {
      itemQ = keyText; // ...or an item name
    }
  }
  if (hospitalQ) { asked = true; pool = pool.filter((n) => matchesHospital(n, hospitalQ)); }
  if (itemQ) { asked = true; pool = pool.filter((n) => matchesItem(n, itemQ)); }
  const qty = Number(String(quantity ?? '').replace(/[^0-9.]/g, ''));
  if (qty > 0 && pool.length > 1) {
    const exact = pool.filter((n) => n.quantity === qty);
    if (exact.length > 0) pool = exact;
    else notes.push(`No open need has quantity ${qty}; quantity was ignored.`);
  }
  if (!asked) pool = all;
  return { needs: pool.sort((a, b) => byKey(a.key, b.key)), notes };
}

// ============================================================
// Explanations, rejections, plans, what-if, impact. All pure.
// ============================================================
const DAY = 86400000;
const daysBetween = (fromIso, toIso) => Math.round((Date.parse(toIso) - Date.parse(fromIso)) / DAY);

// a) Score breakdown and a one-line reason for one option (a match from findMatches).
export function explain(option, today) {
  const margin = option.earliestExpiry ? daysBetween(today, option.earliestExpiry) : null;
  const score = { hops: option.hops, expiryMarginDays: margin, totalDistanceKm: option.totalDistanceKm };
  const parts = [option.hops === 1 ? 'a single transfer' : `${option.hops} transfers`];
  parts.push(option.totalDistanceKm === null ? 'distance unknown' : `${option.totalDistanceKm} km (placeholder distances)`);
  parts.push(margin === null ? 'no expiry recorded' : `earliest expiry in ${margin} days`);
  const extra = option.steps.filter((s) => s.needKey !== option.needKey).map((s) => `${s.toName}'s own open need ${s.needKey} (${s.item})`);
  const also = extra.length ? ` Also serves ${extra.join(' and ')}.` : '';
  return { score, why: `${parts.join(', ')}.${also}` };
}

// b) Every same-item offer that cannot serve a need, with a reason code.
// Codes: recalled, expired, uncertified, same_hospital, quantity_short (precedence in that order).
const REJECT_TEXT = {
  recalled: 'the offer is recalled',
  expired: 'the offer is past its expiry date',
  uncertified: 'the offer is not certified',
  same_hospital: 'the offer belongs to the hospital that has the need',
  quantity_short: 'the offered quantity is smaller than the quantity needed'
};
export function rejectedFor(records, needs, today) {
  const offers = records.filter((r) => r.type === 'offer');
  const out = [];
  for (const need of needs) {
    for (const offer of offers.filter((o) => o.item === need.item)) {
      const code = ineligibleReason(offer, today) || (offer.hospital === need.hospital ? 'same_hospital' : offer.quantity < need.quantity ? 'quantity_short' : null);
      if (code) out.push({ needKey: need.key, offerKey: offer.key, hospital: offer.hospital, hospitalName: hospitalName(offer.hospital), item: offer.itemName, code, why: `${offer.key} not used for ${need.key}: ${REJECT_TEXT[code]}.` });
    }
  }
  return out.sort((a, b) => byKey(a.needKey, b.needKey) || byKey(a.offerKey, b.offerKey));
}

// d) Counts from the data in hand only. matchedNeeds = open needs with at least one eligible direct match or relay chain.
export function impactSummary(records, today) {
  const needs = records.filter((r) => r.type === 'need');
  const offers = records.filter((r) => r.type === 'offer');
  const r = findMatches(records, { today });
  const matched = new Set([...r.directMatches, ...r.relayChains].map((m) => m.needKey));
  return {
    openNeeds: needs.length,
    openOffers: offers.length,
    matchedNeeds: needs.filter((n) => matched.has(n.key)).length,
    unmatchedNeeds: needs.filter((n) => !matched.has(n.key)).length,
    excludedUnsafe: r.excluded.length
  };
}

const rankAll = (r) => [...r.directMatches, ...r.relayChains].sort(compareMatches);
const withExplain = (m, today) => ({ ...m, ...explain(m, today) });

// Full analysis for the chosen needs: findMatches plus explanations, plans, rejected and impact.
export function analyze(records, { today, needKeys = null, item = null } = {}) {
  const base = findMatches(records, { today, needKeys, item });
  const directMatches = base.directMatches.map((m) => withExplain(m, today));
  const relayChains = base.relayChains.map((m) => withExplain(m, today));
  const needs = records.filter((r) => r.type === 'need' && (!needKeys || needKeys.includes(r.key))).sort((a, b) => byKey(a.key, b.key));
  const plans = needs.map((n) => {
    const options = [...directMatches, ...relayChains].filter((m) => m.needKey === n.key).sort(compareMatches);
    const [recommended = null, ...alternatives] = options;
    return {
      needKey: n.key,
      need: `${n.itemName} x${n.quantity} at ${hospitalName(n.hospital)}`,
      recommended: recommended && { ...recommended, recommendedBecause: 'fewest transfers, then earliest expiry, then shortest distance' },
      alternatives
    };
  });
  return {
    directMatches,
    relayChains,
    excluded: base.excluded,
    plans,
    recommended: plans.length === 1 ? plans[0].recommended : null,
    alternatives: plans.length === 1 ? plans[0].alternatives : [],
    rejected: rejectedFor(records, needs, today),
    impact: impactSummary(records, today)
  };
}

// c) What-if: remove one offer (offerKey) or all offers of a hospital, re-run matching, report what changed.
export function simulateWithdraw(records, { offerKey = null, hospital = null } = {}, { today, needKeys = null } = {}) {
  const withdrawn = records.filter((r) => r.type === 'offer' && ((offerKey && r.key === String(offerKey).toUpperCase()) || (hospital && matchesHospital(r, hospital))));
  if (withdrawn.length === 0) return { withdrawn: [], changes: [], summary: 'No open offer matches that offer key or hospital, so nothing was simulated.' };
  const gone = new Set(withdrawn.map((o) => o.key));
  const remaining = records.filter((r) => !gone.has(r.key));
  const before = analyze(records, { today, needKeys });
  const after = analyze(remaining, { today, needKeys });
  const changes = before.plans.map((b, i) => {
    const a = after.plans[i];
    const was = b.recommended?.offerKeys || null;
    const now = a.recommended?.offerKeys || null;
    const status = was === now ? 'unchanged' : was && !now ? 'lost' : !was && now ? 'gained' : 'rerouted';
    return { needKey: b.needKey, need: b.need, status, before: was, after: now, newBestPlan: status === 'unchanged' ? null : a.recommended };
  });
  const count = (s) => changes.filter((c) => c.status === s).length;
  return {
    withdrawn: withdrawn.map((o) => ({ key: o.key, hospital: hospitalName(o.hospital), item: o.itemName })),
    changes,
    impactBefore: before.impact,
    impactAfter: after.impact,
    summary: `Withdrawing ${withdrawn.map((o) => o.key).join(', ')}: ${count('rerouted')} need(s) rerouted, ${count('lost')} left without any eligible match, ${count('unchanged')} unchanged.`
  };
}
