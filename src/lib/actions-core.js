// ============================================================
// MediMesh Rovo action handlers (framework-free).
// A Forge Rovo action is called as handler(payload, context); payload holds the
// action inputs by name. `requestJira` is injected (as the current user in Forge).
//
//   READ  : search-resources, find-matches, get-exchange-status
//   WRITE : create-exchange-request (Rovo shows a confirmation card first)
//   SETUP : load-sample-network (creates fictional SAMPLE DATA issues; idempotent)
//
// The app NEVER moves anything. It only creates Jira tasks that ask humans to approve.
// ============================================================
import { issueToRecord, ineligibleReason, findMatches } from './relay-core.js';
import { hospitalName, HOSPITALS } from './hospitals.js';
import { SAMPLE_ISSUES, SAMPLE_DESCRIPTION, labelsFor } from './sample-data.js';
import {
  DATA_LABEL,
  ERROR_LABEL,
  PROJECT_KEY,
  normaliseKey,
  loadResourceIssues,
  searchIssues,
  createIssue,
  linkIssues
} from './jira.js';

const slug = (v) => String(v ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const fail = (message) => ({ status: 'ERROR', dataLabel: ERROR_LABEL, message });

export function createActions(requestJira, now = () => new Date()) {
  const today = () => now().toISOString().slice(0, 10);

  const toView = (r) => ({
    key: r.key,
    type: r.type,
    hospital: hospitalName(r.hospital),
    item: r.itemName,
    quantity: r.quantity,
    priority: r.priority,
    expiry: r.expiry,
    certified: r.certified,
    recalled: r.recalled,
    ...(r.type === 'offer' ? { eligible: !ineligibleReason(r, today()), ineligibleReason: ineligibleReason(r, today()) } : {}),
    sampleData: r.sample
  });

  // READ (UI only, not a Rovo action): hospitals with coordinates and their open offers/needs.
  async function getNetwork() {
    const { records, error } = await loadRecords();
    if (error) return error;
    const slugs = [...new Set(records.map((r) => r.hospital))].sort();
    const hospitals = slugs
      .filter((h) => HOSPITALS[h])
      .map((h) => ({
        slug: h,
        name: hospitalName(h),
        lat: HOSPITALS[h].lat,
        lng: HOSPITALS[h].lng,
        resources: records.filter((r) => r.hospital === h).map(toView)
      }));
    return {
      status: 'OK',
      dataLabel: DATA_LABEL,
      checkedOn: today(),
      hospitals,
      hiddenWithoutCoordinates: slugs.length - hospitals.length,
      sampleData: records.some((r) => r.sample)
    };
  }

  // Loads open offers/needs as records, or an error object.
  async function loadRecords() {
    const r = await loadResourceIssues(requestJira);
    if (!r.ok) return { error: fail(r.message) };
    return { records: r.issues.map(issueToRecord).filter(Boolean) };
  }

  // READ: lists open offers/needs, optionally filtered. Offers show whether they are eligible.
  async function searchResources(payload = {}) {
    const type = slug(payload.type);
    const item = slug(payload.item);
    const hospital = slug(payload.hospital);
    const { records, error } = await loadRecords();
    if (error) return error;
    const results = records
      .filter((r) => (!type || r.type === type) && (!item || r.item.includes(item)) && (!hospital || r.hospital.includes(hospital)))
      .slice(0, 50)
      .map(toView);
    return {
      status: 'OK',
      dataLabel: DATA_LABEL,
      count: results.length,
      results,
      ...(results.length === 0 ? { message: 'No open offers or needs match that filter.' } : {})
    };
  }

  // READ: direct matches + relay chains + excluded offers. Never includes ineligible offers in a match.
  async function findMatchesAction(payload = {}) {
    const needKey = payload.needKey ? normaliseKey(payload.needKey) : null;
    if (payload.needKey && !needKey) return fail(`"${payload.needKey}" is not a MESH issue key (e.g. MESH-3).`);
    const { records, error } = await loadRecords();
    if (error) return error;
    if (needKey && !records.some((r) => r.type === 'need' && r.key === needKey)) {
      return { status: 'OK', dataLabel: DATA_LABEL, directMatches: [], relayChains: [], excluded: [], message: `${needKey} is not an open need.` };
    }
    const result = findMatches(records, { today: today(), needKey, item: slug(payload.item) || null });
    const nothing = result.directMatches.length === 0 && result.relayChains.length === 0;
    return {
      status: 'OK',
      dataLabel: DATA_LABEL,
      checkedOn: today(),
      ...result,
      ...(nothing ? { message: 'No eligible direct match or relay chain was found.' } : {})
    };
  }

  // WRITE: creates one linked Jira task per transfer step, after Rovo's confirmation card.
  // The chain is re-derived from live data, so only a currently eligible match can be requested.
  async function createExchangeRequest(payload = {}) {
    const needKey = normaliseKey(payload.needKey);
    const offerKeys = String(payload.offerKeys || '').split(',').map(normaliseKey);
    if (!needKey || offerKeys.length === 0 || offerKeys.some((k) => !k)) {
      return fail('needKey and offerKeys must be MESH issue keys, exactly as returned by find-matches. Nothing was changed.');
    }
    const { records, error } = await loadRecords();
    if (error) return error;
    const found = findMatches(records, { today: today(), needKey });
    const match = [...found.directMatches, ...found.relayChains].find((m) => m.offerKeys === offerKeys.join(','));
    if (!match) {
      return fail(`${offerKeys.join(',')} is not a currently eligible match for ${needKey}. Run find-matches again. Nothing was changed.`);
    }

    const chainLabel = `mesh-chain-${offerKeys.join('_')}`;
    const existing = await searchIssues(
      requestJira,
      `project = ${PROJECT_KEY} AND labels = "mesh-exchange" AND labels = "mesh-need-${needKey}" AND labels = "${chainLabel}" AND statusCategory != Done`,
      ['summary', 'status']
    );
    if (!existing.ok) return fail(`${existing.message} Nothing was changed.`);
    if (existing.issues.length > 0) {
      return { status: 'ALREADY_REQUESTED', dataLabel: DATA_LABEL, taskKeys: existing.issues.map((i) => i.key), message: 'An open exchange request for this exact match already exists. Nothing was created.' };
    }

    const byKey = new Map(records.map((r) => [r.key, r]));
    const created = [];
    for (const step of match.steps) {
      const offer = byKey.get(step.offerKey);
      const lines = [
        'APPROVAL REQUIRED. Nothing has been moved. MediMesh only proposes this transfer.',
        `Step ${step.order} of ${match.steps.length}: ${step.item} x${step.quantity} from ${step.fromName} to ${step.toName}.`,
        `Offer ${step.offerKey}; need ${step.needKey}${match.hops > 1 ? `; this chain serves ${needKey}` : ''}.`,
        `Eligibility checked ${today()}: certified, not recalled, expiry ${step.expiry || 'none recorded'}.`,
        'Before anything moves, a named coordinator at BOTH hospitals must approve this task and confirm the item, quantity, certification and handover.',
        ...(match.steps.length > 1 ? ['This step is part of a relay chain: do not start a later step until the earlier one is approved and done.'] : []),
        ...(offer?.sample ? [SAMPLE_DESCRIPTION] : [])
      ];
      const task = await createIssue(requestJira, {
        summary: `[MediMesh] Approve transfer ${step.order}/${match.steps.length}: ${step.item} x${step.quantity}, ${step.fromName} to ${step.toName}`,
        description: lines.join('\n'),
        priority: step.needPriority,
        labels: ['mesh-exchange', `mesh-need-${needKey}`, chainLabel, `mesh-step-${step.order}`, ...(offer?.sample ? ['mesh-sample'] : [])]
      });
      if (!task.ok) {
        return { status: 'PARTIAL', dataLabel: ERROR_LABEL, createdTaskKeys: created.map((c) => c.key), message: `Stopped at step ${step.order}: ${task.message}`, nothingMoved: true };
      }
      created.push({ key: task.key, step });
    }

    // Links: consecutive steps, and each step to its offer and need issue. Failures are reported, not hidden.
    const linkErrors = [];
    const pairs = [
      ...created.slice(1).map((c, i) => [created[i].key, c.key]),
      ...created.flatMap((c) => [[c.key, c.step.offerKey], [c.key, c.step.needKey]])
    ];
    for (const [a, b] of pairs) {
      const l = await linkIssues(requestJira, a, b);
      if (!l.ok) linkErrors.push(`${a}-${b}: ${l.message}`);
    }
    return {
      status: 'CREATED',
      dataLabel: DATA_LABEL,
      hops: match.hops,
      tasks: created.map((c) => ({ key: c.key, step: c.step.order, transfer: `${c.step.item} x${c.step.quantity}: ${c.step.fromName} to ${c.step.toName}` })),
      linkErrors,
      message: 'Approval tasks created. Nothing was moved; humans at the hospitals must approve each step.'
    };
  }

  // READ: status of exchange tasks, for one need or all.
  async function getExchangeStatus(payload = {}) {
    const needKey = payload.needKey ? normaliseKey(payload.needKey) : null;
    if (payload.needKey && !needKey) return fail(`"${payload.needKey}" is not a MESH issue key.`);
    const jql = `project = ${PROJECT_KEY} AND labels = "mesh-exchange"${needKey ? ` AND labels = "mesh-need-${needKey}"` : ''} ORDER BY key ASC`;
    const r = await searchIssues(requestJira, jql, ['summary', 'labels', 'status']);
    if (!r.ok) return fail(r.message);
    const tasks = r.issues.map((i) => ({
      key: i.key,
      summary: i.fields.summary,
      status: i.fields.status?.name,
      done: i.fields.status?.statusCategory?.key === 'done',
      forNeed: (i.fields.labels || []).find((l) => l.startsWith('mesh-need-'))?.slice('mesh-need-'.length) || null
    }));
    return {
      status: 'OK',
      dataLabel: DATA_LABEL,
      count: tasks.length,
      allApprovedAndDone: tasks.length > 0 && tasks.every((t) => t.done),
      tasks,
      ...(tasks.length === 0 ? { message: 'No exchange requests found.' } : {})
    };
  }

  // SETUP: creates the fictional sample network once; re-running creates nothing new.
  async function loadSampleNetwork() {
    const existing = await searchIssues(requestJira, `project = ${PROJECT_KEY} AND labels = "mesh-sample" AND labels in ("mesh-offer", "mesh-need")`, ['labels']);
    if (!existing.ok) return fail(existing.message);
    const have = new Set(existing.issues.flatMap((i) => i.fields.labels || []));
    const createdKeys = [];
    let skipped = 0;
    for (const s of SAMPLE_ISSUES) {
      if (have.has(`sample-${s.id}`)) {
        skipped++;
        continue;
      }
      const r = await createIssue(requestJira, { summary: s.summary, description: SAMPLE_DESCRIPTION, labels: labelsFor(s), priority: s.priority });
      if (!r.ok) return { status: 'ERROR', dataLabel: ERROR_LABEL, message: r.message, createdKeys };
      createdKeys.push(r.key);
    }
    return { status: 'OK', dataLabel: DATA_LABEL, created: createdKeys.length, skippedExisting: skipped, createdKeys, note: 'SAMPLE DATA: fictional hospitals, no patient data.' };
  }

  return { getNetwork, searchResources, findMatches: findMatchesAction, createExchangeRequest, getExchangeStatus, loadSampleNetwork };
}
