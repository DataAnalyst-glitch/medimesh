// ============================================================
// MediMesh Rovo action handlers (framework-free).
// A Forge Rovo action is called as handler(payload, context); payload holds the
// action inputs by name. `requestJira` is injected (as the current user in Forge).
//
//   READ  : search-resources, find-matches, get-exchange-status
//   WRITE : create-exchange-request, update-exchange-status (Rovo shows a confirmation card first)
//   SETUP : load-sample-network (creates fictional SAMPLE DATA issues; idempotent)
//
// The app NEVER moves anything. It only creates Jira tasks that ask humans to approve.
// ============================================================
import { issueToRecord, ineligibleReason, findMatches, resolveNeeds, analyze, simulateWithdraw, NEED_KEY } from './relay-core.js';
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
  linkIssues,
  getIssue,
  addComment,
  getTransitions,
  doTransition
} from './jira.js';
import { resolveApprovers, annotateOption, approverSummary } from './approvers.js';
import { normaliseTarget, planTransition, pickTransition, STEP, ageHours, isStuck, DEFAULT_STUCK_DAYS } from './lifecycle.js';

const slug = (v) => String(v ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const fail = (message) => ({ status: 'ERROR', dataLabel: ERROR_LABEL, message });

// requestTwg is optional: without it (or when Teamwork Graph fails) approvers are simply not suggested.
export function createActions(requestJira, now = () => new Date(), requestTwg = null) {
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
  // Also returns, per hospital, the accountIds of reporters/assignees of its issues (used only to find its Team).
  async function loadRecords() {
    const r = await loadResourceIssues(requestJira);
    if (!r.ok) return { error: fail(r.message) };
    const records = [];
    const people = {};
    for (const issue of r.issues) {
      const rec = issueToRecord(issue);
      if (!rec) continue;
      records.push(rec);
      const ids = [issue.fields?.reporter?.accountId, issue.fields?.assignee?.accountId].filter(Boolean);
      people[rec.hospital] = [...new Set([...(people[rec.hospital] || []), ...ids])];
    }
    return { records, people };
  }

  // Suggested approvers for these hospitals. Never throws; any failure means "no team mapped".
  const approversFor = (hospitals, people, context) =>
    resolveApprovers(requestTwg, hospitals, [context?.principal?.accountId, ...hospitals.flatMap((h) => people?.[h] || [])]);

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

  // READ: direct matches, relay chains, ranked plans with explanations, rejected offers and impact.
  // Inputs are forgiving: needKey may be MESH-1, a hospital name or an item name; item and hospital are
  // matched case-insensitively by words; quantity may be a string or a number.
  async function findMatchesAction(payload = {}, context = null) {
    const { records, error, people } = await loadRecords();
    if (error) return error;
    const sel = resolveNeeds(records, payload);
    if (sel.needs.length === 0) {
      const open = records.filter((r) => r.type === 'need').map((n) => `${n.key} ${n.itemName} x${n.quantity} (${hospitalName(n.hospital)})`);
      return {
        status: 'OK', dataLabel: DATA_LABEL, checkedOn: today(), directMatches: [], relayChains: [], excluded: [], plans: [], rejected: [], impact: analyze(records, { today: today() }).impact,
        message: `No open need matches that request. Open needs: ${open.length ? open.join('; ') : 'none'}.`
      };
    }
    const result = analyze(records, { today: today(), needKeys: sel.needs.map((n) => n.key) });
    const nothing = result.directMatches.length === 0 && result.relayChains.length === 0;
    // Optional Teamwork Graph enrichment: suggested approvers per hospital (never required, never throws).
    const hospitals = [...new Set([...result.directMatches, ...result.relayChains].flatMap((m) => m.steps.flatMap((s) => [s.from, s.to])))];
    const approvers = nothing ? { source: null, byHospital: {} } : await approversFor(hospitals, people, context);
    const withApprover = (m) => (m ? annotateOption(m, approvers.byHospital) : m);
    const enriched = {
      ...result,
      directMatches: result.directMatches.map(withApprover),
      relayChains: result.relayChains.map(withApprover),
      plans: result.plans.map((p) => ({ ...p, recommended: withApprover(p.recommended), alternatives: p.alternatives.map(withApprover) })),
      recommended: withApprover(result.recommended),
      alternatives: result.alternatives.map(withApprover)
    };
    return {
      status: 'OK',
      dataLabel: DATA_LABEL,
      checkedOn: today(),
      needsSearched: sel.needs.map((n) => n.key),
      ...(sel.notes.length ? { notes: sel.notes } : {}),
      ...enriched,
      ...(nothing
        ? {}
        : {
            suggestedApprovers: approvers.source
              ? { source: approvers.source, hospitals: approverSummary(approvers.byHospital), unmapped: hospitals.filter((h) => !approvers.byHospital[h]).map(hospitalName) }
              : { source: null, hospitals: [], note: 'No team mapped' }
          }),
      ...(nothing ? { message: 'No eligible direct match or relay chain was found. See rejected for the reason each same-item offer was not used.' } : {})
    };
  }

  // READ-ONLY (UI what-if, not a Rovo action): re-run matching without one offer or one hospital's offers.
  async function whatIf(payload = {}) {
    if (!payload.offerKey && !payload.hospital) return fail('Give offerKey or hospital for the what-if.');
    if (payload.offerKey && !NEED_KEY.test(String(payload.offerKey).trim())) return fail(`"${payload.offerKey}" is not a MESH issue key.`);
    const { records, error } = await loadRecords();
    if (error) return error;
    const sel = payload.needKey ? resolveNeeds(records, { needKey: payload.needKey }) : null;
    const r = simulateWithdraw(records, { offerKey: payload.offerKey, hospital: payload.hospital }, { today: today(), needKeys: sel ? sel.needs.map((n) => n.key) : null });
    return { status: 'OK', dataLabel: DATA_LABEL, checkedOn: today(), simulation: true, ...r };
  }

  // WRITE: creates one linked Jira task per transfer step, after Rovo's confirmation card.
  // The chain is re-derived from live data, so only a currently eligible match can be requested.
  async function createExchangeRequest(payload = {}, context = null) {
    const needKey = normaliseKey(payload.needKey);
    const offerKeys = String(payload.offerKeys || '').split(',').map(normaliseKey);
    if (!needKey || offerKeys.length === 0 || offerKeys.some((k) => !k)) {
      return fail('needKey and offerKeys must be MESH issue keys, exactly as returned by find-matches. Nothing was changed.');
    }
    const { records, error, people } = await loadRecords();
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

    // Approvers are looked up again here (live), so the assignment never relies on stale input.
    const approvers = await approversFor([...new Set(match.steps.flatMap((s) => [s.from, s.to]))], people, context);
    const byKey = new Map(records.map((r) => [r.key, r]));
    const created = [];
    for (const step of match.steps) {
      const offer = byKey.get(step.offerKey);
      const approver = approvers.byHospital[step.from]?.members[0] || null;
      const lines = [
        'APPROVAL REQUIRED. Nothing has been moved. MediMesh only proposes this transfer.',
        `Step ${step.order} of ${match.steps.length}: ${step.item} x${step.quantity} from ${step.fromName} to ${step.toName}.`,
        `Offer ${step.offerKey}; need ${step.needKey}${match.hops > 1 ? `; this chain serves ${needKey}` : ''}.`,
        `Eligibility checked ${today()}: certified, not recalled, expiry ${step.expiry || 'none recorded'}.`,
        'Before anything moves, a named coordinator at BOTH hospitals must approve this task and confirm the item, quantity, certification and handover.',
        ...(match.steps.length > 1 ? ['This step is part of a relay chain: do not start a later step until the earlier one is approved and done.'] : []),
        ...(approver ? [`Suggested approver: ${approver.name}, Team ${approvers.byHospital[step.from].team} (from Teamwork Graph). A suggestion only; a human decides.`] : []),
        ...(offer?.sample ? [SAMPLE_DESCRIPTION] : [])
      ];
      const fields = {
        summary: `[MediMesh] Approve transfer ${step.order}/${match.steps.length}: ${step.item} x${step.quantity}, ${step.fromName} to ${step.toName}`,
        description: lines.join('\n'),
        priority: step.needPriority,
        labels: ['mesh-exchange', `mesh-need-${needKey}`, chainLabel, `mesh-step-${step.order}`, ...(offer?.sample ? ['mesh-sample'] : [])]
      };
      // Assign to the suggested approver only when resolved; if Jira refuses the assignee, create it unassigned.
      let assigned = null;
      let task = approver ? await createIssue(requestJira, { ...fields, assigneeAccountId: approver.accountId }) : null;
      if (task?.ok) assigned = approver;
      else task = await createIssue(requestJira, fields);
      if (!task.ok) {
        return { status: 'PARTIAL', dataLabel: ERROR_LABEL, createdTaskKeys: created.map((c) => c.key), message: `Stopped at step ${step.order}: ${task.message}`, nothingMoved: true };
      }
      created.push({ key: task.key, step, assigned, team: assigned ? approvers.byHospital[step.from].team : null });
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
      tasks: created.map((c) => ({ key: c.key, step: c.step.order, transfer: `${c.step.item} x${c.step.quantity}: ${c.step.fromName} to ${c.step.toName}`, ...(c.assigned ? { assignedTo: c.assigned.name, team: c.team } : {}) })),
      linkErrors,
      message: 'Approval tasks created. Nothing was moved; humans at the hospitals must approve each step.'
    };
  }

  // READ: status of exchange tasks, for one need or all.
  // Optional view "stuck": only tasks still To Do for at least `stuckDays` (default 2) days, measured from
  // Jira's real created time. The threshold is a configurable default, never a measured fact.
  async function getExchangeStatus(payload = {}) {
    const needKey = payload.needKey ? normaliseKey(payload.needKey) : null;
    if (payload.needKey && !needKey) return fail(`"${payload.needKey}" is not a MESH issue key.`);
    const stuckView = slug(payload.view) === 'stuck';
    const days = Number(payload.stuckDays);
    const stuckDays = Number.isFinite(days) && days > 0 ? days : DEFAULT_STUCK_DAYS;
    const jql = `project = ${PROJECT_KEY} AND labels = "mesh-exchange"${needKey ? ` AND labels = "mesh-need-${needKey}"` : ''} ORDER BY key ASC`;
    const r = await searchIssues(requestJira, jql, ['summary', 'labels', 'status', 'created']);
    if (!r.ok) return fail(r.message);
    const nowDate = now();
    const tasks = r.issues.map((i) => {
      const hours = ageHours(i.fields.created, nowDate);
      return {
        key: i.key,
        summary: i.fields.summary,
        status: i.fields.status?.name,
        done: i.fields.status?.statusCategory?.key === 'done',
        forNeed: (i.fields.labels || []).find((l) => l.startsWith('mesh-need-'))?.slice('mesh-need-'.length) || null,
        created: i.fields.created || null,
        ageDays: hours === null ? null : Math.round((hours / 24) * 10) / 10,
        stuck: isStuck({ categoryKey: i.fields.status?.statusCategory?.key, created: i.fields.created }, nowDate, stuckDays)
      };
    });
    const shown = stuckView ? tasks.filter((t) => t.stuck) : tasks;
    return {
      status: 'OK',
      dataLabel: DATA_LABEL,
      count: shown.length,
      allApprovedAndDone: tasks.length > 0 && tasks.every((t) => t.done),
      tasks: shown,
      ...(stuckView ? { view: 'stuck', stuckThresholdDays: stuckDays, thresholdNote: 'Threshold is a configurable default (stuckDays), not a measurement. Age is computed from each task\'s real Jira created time.' } : {}),
      ...(shown.length === 0 ? { message: stuckView ? `No exchange task has been To Do for ${stuckDays} day(s) or more.` : 'No exchange requests found.' } : {})
    };
  }

  // WRITE: moves a MediMesh-created exchange task To Do -> In Progress -> Done and comments on it.
  // Runs as the user; Jira refuses transitions the user is not allowed to make. Rovo shows a confirmation first.
  async function updateExchangeStatus(payload = {}) {
    const taskKey = normaliseKey(payload.taskKey);
    const target = normaliseTarget(payload.status);
    if (!taskKey) return fail('taskKey must be a MESH issue key. Nothing was changed.');
    if (!target) return fail('status must be "In Progress" or "Done". Nothing was changed.');
    const issue = await getIssue(requestJira, taskKey, ['summary', 'labels', 'status']);
    if (!issue.ok) return fail(`${issue.message} Nothing was changed.`);
    // Only tasks created by create-exchange-request carry this label; everything else is refused.
    if (!(issue.body?.fields?.labels || []).includes('mesh-exchange')) {
      return fail(`${taskKey} is not a MediMesh exchange task, so MediMesh will not change it. Nothing was changed.`);
    }
    const from = issue.body.fields.status;
    const plan = planTransition(from?.statusCategory?.key, target);
    if (plan.action === 'reject') return fail(`${plan.reason} ${taskKey} is currently "${from?.name}". Nothing was changed.`);
    if (plan.action === 'noop') return { status: 'NO_CHANGE', dataLabel: DATA_LABEL, taskKey, currentStatus: from?.name, message: `${plan.reason} Nothing was changed.` };

    const options = await getTransitions(requestJira, taskKey);
    if (!options.ok) return fail(`${options.message} Nothing was changed.`);
    const transition = pickTransition(options.body?.transitions, target);
    if (!transition) return fail(`No workflow transition to ${STEP[target].label} is available for ${taskKey}. Nothing was changed.`);
    const moved = await doTransition(requestJira, taskKey, transition.id);
    if (!moved.ok) return fail(`${moved.message} Nothing was changed.`);

    const note = String(payload.comment || '').trim().slice(0, 1000);
    const text = `[MediMesh] Status changed from ${from?.name} to ${transition.to?.name || STEP[target].label} after confirmation by a human.${note ? `\n${note}` : ''}\nMediMesh moves nothing; humans at the hospitals carry out and approve each transfer.`;
    const commented = await addComment(requestJira, taskKey, text);
    return {
      status: 'UPDATED',
      dataLabel: DATA_LABEL,
      taskKey,
      from: from?.name,
      to: transition.to?.name || STEP[target].label,
      commentAdded: commented.ok,
      message: commented.ok ? `${taskKey} moved to ${transition.to?.name || STEP[target].label} and a comment was added.` : `${taskKey} was moved, but the comment could not be added: ${commented.message}`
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

  return { whatIf, getNetwork, searchResources, findMatches: findMatchesAction, createExchangeRequest, getExchangeStatus, updateExchangeStatus, loadSampleNetwork };
}
