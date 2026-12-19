// ============================================================
// Suggested approvers from Teamwork Graph (Phase 2, optional and graceful).
//
// Idea: each hospital may have an Atlassian Team named after it (for example
// "Kukatpally Sample Hospital" or "Kukatpally"). The first members of that Team
// are the SUGGESTED approvers. This only suggests: humans still approve everything.
//
// The graph has no "find team by name" call in the proven pattern, so we look at
// the teams of a few relevant people (the current user plus the reporters and
// assignees of the hospital's MESH issues) and match team names to hospitals.
//
// Failure rule: the main flow never breaks. A lookup that fails twice (one automatic retry) is reported as
// graph: 'unavailable' so the UI can say so and offer Retry, instead of a misleading "No team mapped".
// graph: 'none' means the graph answered but no team matched a hospital.
// Only real graph data ever carries the label "Teamwork Graph (live)".
// ============================================================
import { tokens } from './relay-core.js';
import { hospitalName } from './hospitals.js';
import { TWG_LIVE_LABEL, USER_TEAMS_QUERY, TEAM_MEMBERS_QUERY, buildUserAri, runTwgQuery, runTwgPaged, toTeams, toMembers } from './twg.js';

// Safety caps: a few people, a few approvers, so one request never fans out widely.
export const MAX_PEOPLE = 8;
export const MAX_APPROVERS = 3;

// "Sample", "Hospital", "Medical", "Centre" are dropped by tokens(); the rest must all appear in the team name.
export function teamMatchesHospital(teamName, hospitalSlug) {
  const wanted = tokens(`${hospitalSlug} ${hospitalName(hospitalSlug)}`);
  const have = new Set(tokens(teamName));
  const distinct = [...new Set(wanted)];
  return distinct.length > 0 && distinct.every((t) => have.has(t));
}

// requestTwg: (query, variables) => Response. hospitals: slugs. accountIds: people whose teams to inspect.
// Returns { source, byHospital } where byHospital[slug] = { team, teamId, members:[{accountId,name}] } or null.
// source is TWG_LIVE_LABEL only when at least one hospital was mapped from real graph data, otherwise null.
// Returns { source, byHospital, graph } where graph is 'live' | 'none' | 'unavailable' | 'off'.
export async function resolveApprovers(requestTwg, hospitals, accountIds, sleep) {
  const none = { source: null, graph: 'off', byHospital: Object.fromEntries(hospitals.map((h) => [h, null])) };
  let failures = 0;
  try {
    if (typeof requestTwg !== 'function' || hospitals.length === 0) return none;
    const people = [...new Set((accountIds || []).filter(Boolean))].slice(0, MAX_PEOPLE);
    const teamLists = await Promise.all(
      people.map(async (id) => {
        const ari = buildUserAri(id);
        if (!ari) return [];
        // Paged: people can be in more than 25 teams.
        const r = await runTwgPaged(requestTwg, USER_TEAMS_QUERY, { userId: ari }, 'atlassianUserInTeams', sleep);
        if (!r.ok) failures++;
        return r.ok ? toTeams(r.nodes) : [];
      })
    );
    const teams = new Map();
    teamLists.flat().forEach((t) => teams.set(t.id, t));

    const byHospital = {};
    const membersCache = new Map();
    for (const slug of hospitals) {
      byHospital[slug] = null;
      // Sorted by name so the choice is deterministic when several teams match.
      const team = [...teams.values()].sort((a, b) => a.name.localeCompare(b.name)).find((t) => teamMatchesHospital(t.name, slug));
      if (!team) continue;
      if (!membersCache.has(team.id)) {
        const r = await runTwgQuery(requestTwg, TEAM_MEMBERS_QUERY, { teamAri: team.id }, 'atlassianTeamMembers', sleep);
        if (!r.ok) failures++;
        membersCache.set(team.id, r.ok ? toMembers(r.nodes).slice(0, MAX_APPROVERS) : []);
      }
      const members = membersCache.get(team.id);
      if (members.length > 0) byHospital[slug] = { team: team.name, teamId: team.id, members };
    }
    const mapped = Object.values(byHospital).some(Boolean);
    const allMapped = hospitals.every((h) => byHospital[h]);
    // Unavailable only matters if it could have changed the answer: some hospital is unmapped AND a call failed.
    const graph = mapped && allMapped ? 'live' : failures > 0 ? 'unavailable' : mapped ? 'live' : 'none';
    return { source: mapped ? TWG_LIVE_LABEL : null, byHospital, graph };
  } catch (e) {
    return { ...none, graph: 'unavailable' };
  }
}

// Adds `approver` ({ name, accountId, team } or null) to each step: the first member of the SENDING hospital's team.
export function annotateOption(option, byHospital) {
  const pick = (slug) => {
    const hit = byHospital[slug];
    return hit ? { name: hit.members[0].name, accountId: hit.members[0].accountId, team: hit.team } : null;
  };
  return { ...option, steps: option.steps.map((s) => ({ ...s, approver: pick(s.from) })) };
}

// Compact list for the agent: one entry per hospital that has a mapped team.
export function approverSummary(byHospital) {
  return Object.entries(byHospital)
    .filter(([, v]) => v)
    .map(([slug, v]) => ({ hospital: hospitalName(slug), team: v.team, approvers: v.members.map((m) => ({ name: m.name, accountId: m.accountId })) }));
}
