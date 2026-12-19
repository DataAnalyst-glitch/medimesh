// ============================================================
// Teamwork Graph (TWG) helpers, read-only.
// Pattern copied from the proven DealHandoff Radar app: GraphQL over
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
  query medimesh_userTeams($userId: ID!) {
    atlassianUserInTeams(userId: $userId, first: 25) {
      edges { node { __typename ... on AtlassianTeam { id displayName } } }
      pageInfo { hasNextPage }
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

// Runs ONE query. Returns { ok:true, nodes } or { ok:false }. Never throws, never returns sample data.
// HTTP 200 with a GraphQL `errors` array counts as a failure (Preview behaviour).
export async function runTwgQuery(requestTwg, query, variables, root) {
  try {
    const res = await requestTwg(query, variables);
    if (!res || !res.ok) return { ok: false };
    const body = await res.json();
    if (Array.isArray(body?.errors) && body.errors.length > 0) return { ok: false };
    return { ok: true, nodes: nodesOf(body?.data, root) };
  } catch (e) {
    return { ok: false };
  }
}

export const toTeams = (nodes) => nodes.filter((n) => n.__typename === 'AtlassianTeam' && n.id && n.displayName).map((n) => ({ id: n.id, name: String(n.displayName) }));
export const toMembers = (nodes) => nodes.filter((n) => n.__typename === 'AtlassianUser' && n.accountId).map((n) => ({ accountId: n.accountId, name: String(n.name || 'Unknown user') }));
