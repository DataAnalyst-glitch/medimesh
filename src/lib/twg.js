// ============================================================
// Teamwork Graph (TWG) helpers, read-only.
// Pattern copied from a proven Teamwork Graph integration in another Forge app: GraphQL over
// `api.asUser().requestTeamworkGraph(query, variables)`, curated root fields
// atlassianUserInTeams and atlassianTeamMembers. Calls run as the CURRENT USER,
// so results respect that user's permissions.
//
// The API is in PREVIEW: a failure can come back as HTTP 200 with GraphQL
// errors, or as an empty list. Everything here is defensive and never throws.
// Scopes (manifest.yml): read:graph:user:atlassian, read:graph:team:atlassian
// ============================================================
export const TWG_LIVE_LABEL = 'Teamwork Graph (live)';

// Every TWG query needs an operation name shaped `company_operation`; ours start with `medimesh_`.
export const USER_TEAMS_QUERY = `
  query medimesh_userTeams($userId: ID!, $after: String) {
    atlassianUserInTeams(userId: $userId, first: 25, after: $after) {
      edges { node { __typename ... on AtlassianTeam { id displayName } } }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

// `name` and `accountId` only. No email is ever requested.
export const TEAM_MEMBERS_QUERY = `
  query medimesh_teamMembers($teamAri: ID!) {
    atlassianTeamMembers(teamAri: $teamAri, first: 25) {
      edges { node { __typename ... on AtlassianUser { accountId name } } }
      pageInfo { hasNextPage }
    }
  }
`;

// TWG expects an ARI, not a bare accountId.
export const buildUserAri = (accountId) => (typeof accountId === 'string' && accountId ? `ari:cloud:identity::user/${accountId}` : null);

const nodesOf = (data, root) => (Array.isArray(data?.[root]?.edges) ? data[root].edges.map((e) => e && e.node).filter(Boolean) : []);

// One short log line per failure (no user data), so a Preview-API problem can be diagnosed with `forge logs`.
const logTwg = (what) => console.warn(`MediMesh Teamwork Graph unavailable: ${what}`);

// Retry policy: ONE automatic retry after a short pause, because Preview APIs fail transiently.
export const RETRY_DELAY_MS = 400;
// Safety cap for paging: 8 pages of 25 = 200 teams per person.
export const MAX_PAGES = 8;
const realSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Runs ONE query, retrying once on failure. Returns { ok:true, nodes, pageInfo } or { ok:false }.
// `sleep` is injectable so tests do not really wait.
export async function runTwgQuery(requestTwg, query, variables, root, sleep = realSleep) {
  const first = await runTwgQueryOnce(requestTwg, query, variables, root);
  if (first.ok) return first;
  await sleep(RETRY_DELAY_MS);
  return runTwgQueryOnce(requestTwg, query, variables, root);
}

// Follows pageInfo.endCursor until there are no more pages (or MAX_PAGES). A failed page fails the whole lookup,
// so a half-read team list is never mistaken for "no team mapped".
export async function runTwgPaged(requestTwg, query, variables, root, sleep = realSleep) {
  const nodes = [];
  let after = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const r = await runTwgQuery(requestTwg, query, { ...variables, after }, root, sleep);
    if (!r.ok) return { ok: false };
    nodes.push(...r.nodes);
    if (!r.pageInfo?.hasNextPage || !r.pageInfo?.endCursor) break;
    after = r.pageInfo.endCursor;
  }
  return { ok: true, nodes };
}

// One attempt. Never throws, never returns sample data.
// HTTP 200 with a GraphQL `errors` array counts as a failure (Preview behaviour).
async function runTwgQueryOnce(requestTwg, query, variables, root) {
  try {
    const res = await requestTwg(query, variables);
    if (!res || !res.ok) {
      logTwg(`HTTP ${res?.status}`);
      return { ok: false };
    }
    const body = await res.json();
    if (Array.isArray(body?.errors) && body.errors.length > 0) {
      logTwg(`GraphQL errors: ${body.errors.slice(0, 2).map((e) => String(e?.message).slice(0, 200)).join(' | ')}`);
      return { ok: false };
    }
    const nodes = nodesOf(body?.data, root);
    // Diagnostic line: shape only (HTTP status, field names, node count and types). No names, ids or emails.
    console.log(`MediMesh TWG ${root}: HTTP ${res.status}, data keys [${Object.keys(body?.data || {})}], ${nodes.length} node(s) [${[...new Set(nodes.map((n) => n.__typename))]}]`);
    return { ok: true, nodes, pageInfo: body?.data?.[root]?.pageInfo || null };
  } catch (e) {
    logTwg(`exception: ${String(e?.message).slice(0, 200)}`);
    return { ok: false };
  }
}

export const toTeams = (nodes) => nodes.filter((n) => n.__typename === 'AtlassianTeam' && n.id && n.displayName).map((n) => ({ id: n.id, name: String(n.displayName) }));
export const toMembers = (nodes) => nodes.filter((n) => n.__typename === 'AtlassianUser' && n.accountId).map((n) => ({ accountId: n.accountId, name: String(n.name || 'Unknown user') }));
