// LOCAL PREVIEW ONLY (never bundled into the Forge build): same core code, in-memory fake Jira.
import { createActions } from '../../../src/lib/actions-core.js';
import { fakeJira, sampleAsJira } from '../../../test/support.js';

const jira = fakeJira(sampleAsJira());
const actions = createActions(jira.request);
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
export async function invoke(name, payload = {}) {
  await delay(250);
  switch (name) {
    case 'get-network': return actions.getNetwork();
    case 'find-relay': return { ...(await actions.findMatches({ needKey: payload.needKey })), serverMs: 1 };
    case 'what-if': return actions.whatIf(payload);
    case 'approve-exchange': return actions.createExchangeRequest(payload);
    case 'exchange-status': return actions.getExchangeStatus(payload);
    default: throw new Error(`unknown resolver ${name}`);
  }
}
export const router = { open: () => {} };
