// ============================================================
// Pure helpers for the "MediMesh relay" issue panel (no Jira, no Forge, no clock).
// The panel is read-only: it only explains what already exists in Jira.
// ============================================================

// Exchange task summaries are written by MediMesh itself (create-exchange-request):
//   "[MediMesh] Approve transfer 1/2: Pulse oximeter x10, Secunderabad Sample Hospital to Gachibowli Sample Medical Centre"
const STEP_SUMMARY = /Approve transfer (\d+)\/(\d+): (.+) x(\d+), (.+) to (.+)$/;

// Returns { order, total, item, quantity, from, to } or null when the summary is not in MediMesh's own format.
export function parseStepSummary(summary) {
  const m = STEP_SUMMARY.exec(String(summary ?? ''));
  return m ? { order: Number(m[1]), total: Number(m[2]), item: m[3], quantity: Number(m[4]), from: m[5], to: m[6] } : null;
}

// Offer keys of a chain, in transfer order, from the label "mesh-chain-MESH-2_MESH-4". Returns [] if absent.
export function offerKeysFromChainLabel(labels) {
  const label = (labels || []).find((l) => l.startsWith('mesh-chain-'));
  return label ? [...label.slice('mesh-chain-'.length).matchAll(/[A-Z][A-Z0-9_]{1,9}-\d+/g)].map((m) => m[0]) : [];
}

// "A -> B -> C" hospital names from ordered steps [{from,to}] (each step starts where the last ended).
export function chainNames(steps) {
  if (!steps.length) return [];
  return [steps[0].from, ...steps.map((s) => s.to)];
}

// Flattens an Atlassian Document Format node to plain text (comments are ADF).
export function adfText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text || '';
  if (node.type === 'mention') return node.attrs?.text || '@user';
  const inner = Array.isArray(node.content) ? node.content.map(adfText).join(node.type === 'doc' ? '\n' : '') : '';
  return inner;
}

const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

// Builds a status timeline from REAL data only: the issue's created time, its status changes (changelog)
// and its comments. Oldest first, at most `limit` entries (the most recent ones).
export function buildTimeline({ created, histories = [], comments = [] }, limit = 8) {
  const events = [];
  if (created) events.push({ at: created, kind: 'created', text: 'Task created' });
  for (const h of histories) {
    for (const item of h.items || []) {
      if (item.field === 'status') events.push({ at: h.created, kind: 'status', text: `Status: ${item.fromString || '?'} → ${item.toString || '?'}` });
    }
  }
  for (const c of comments) {
    const first = adfText(c.body).split('\n').find((l) => l.trim()) || '';
    events.push({ at: c.created, kind: 'comment', text: clip(first.trim(), 140) });
  }
  return events
    .filter((e) => Number.isFinite(Date.parse(e.at)))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .slice(-limit);
}
