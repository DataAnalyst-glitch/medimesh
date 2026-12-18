# MediMesh decisions

## Scope (Part 1: backend and agent only)
- Forge app, Jira only. Data = issues in project MESH (labels, priority, summary). No external DB, no egress, no Forge storage, no custom fields. Scopes: `read:jira-work`, `write:jira-work`.
- Core: `src/lib/relay-core.js` (pure). Actions: search-resources, find-matches, create-exchange-request (write), get-exchange-status, plus load-sample-network (setup, write). One Rovo agent, "MediMesh Coordinator".
- No UI yet (Part 2). No patient data anywhere; sample data is fictional and labelled `mesh-sample` / SAMPLE DATA.
- The app never moves anything. `create-exchange-request` only creates Jira tasks asking humans at both hospitals to approve each step.

## Data model
`mesh-offer` | `mesh-need`; `hospital-<slug>`; `item-<slug>`; `expiry-YYYY-MM-DD`, `certified`, `recalled`; priority = Jira priority; quantity = trailing `x<N>` in the summary (default 1).

## Choices worth knowing
- Eligibility lives in code, not the prompt: recalled, expired (expiry before today) or uncertified offers are never matched; they are listed in `excluded` (one reason; precedence recalled > expired > uncertified). An offer with no expiry label does not expire.
- Offer quantity must be >= need quantity. No partial fulfilment.
- A relay chain is found by BFS, max 3 hospitals (2 transfers), each hospital once. Every step of a chain is also a direct match; the chain adds the dependency (B gives X because B receives Y).
- Ranking: fewer hops, earliest expiry first, total distance, then issue keys (deterministic). Distances come from a static table of approximate area centres: a placeholder, not routing.
- `create-exchange-request` re-derives matches from live Jira and accepts only an `offerKeys` string that find-matches currently returns, so an LLM cannot request an invented or ineligible chain. It is skipped if an identical open request exists.
- Tasks are linked with the standard "Relates" link (step to step, step to its offer and need).
- Rovo's confirmation card comes from `actionVerb: CREATE`. `load-sample-network` is attached to the agent as a second write, only on request.
- Project MESH is a team-managed Jira project; priority is accepted on create although it is not in the create metadata.
- Own developer space "MediMesh" was created so the app is separate from the other apps. Node 24 runtime like the sibling app.

## Verified live vs unit-tested
Verified live (dev site YOUR-DEV-SITE.atlassian.net, project MESH): the app deployed to development and installed; each of the five handlers (the same `createActions` code) run against the real Jira REST API with an API token, via `tools/run-live.mjs`: sample load (8 created, rerun created 0), search, find-matches (relay chain MESH-2 <- MESH-3 <- MESH-5 found, recalled MESH-8 excluded), create-exchange-request (2 linked tasks, repeat refused, decoy refused), get-exchange-status.

Not verified live: the handlers inside the deployed Forge runtime as the signed-in user (`asUser`), and the Rovo agent in chat (Rovo may not be available on this dev site; it needs your approval to verify on the production site). No time or money saved is claimed.

Unit-tested only (20 tests, in-memory fake Jira): eligibility rules and precedence, ranking and determinism, 3-hospital limit and no cycles, idempotent sample load, input validation, error reporting, read actions never write.
