# MediMesh decisions

## Scope
- Forge app, Jira only. Data = issues in project MESH (labels, priority, summary). No external DB, no egress, no Forge storage, no custom fields. Scopes: `read:jira-work`, `write:jira-work`.
- Core: `src/lib/relay-core.js` (pure). Actions: search-resources, find-matches, create-exchange-request (write), get-exchange-status, plus load-sample-network (setup, write). One Rovo agent, "MediMesh Coordinator".
- Part 2 added a Jira global page "MediMesh Network" (Custom UI, React + plain SVG, no map libraries, no external calls) and a unit-tested FHIR adapter. No patient data anywhere; sample data is fictional and labelled `mesh-sample` / SAMPLE DATA.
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

## Part 2 choices
- UI resolver (`src/ui.js`) reuses `createActions`, so the page and the Rovo agent run identical code as the signed-in user. Same scopes; nothing new declared.
- Graph nodes come from the lat/lng placeholder table, then are nudged apart so labels never overlap; edge labels slide along the edge to a clear spot. Madhapur's placeholder coordinates were moved so the demo edges do not cross its card (they are placeholders, not locations).
- The UI default-selects the relay chain when one exists; direct matches are listed below it and can be chosen. Approve is disabled until the chain has finished drawing.
- The lookup time is the browser round trip (resolver plus Jira calls), measured with performance.now().
- FHIR adapter (`src/lib/fhir-adapter.js`): Device + Organization name to offer shape; patient references ignored; certified/recalled only from explicit notes, never assumed; entered-in-error devices skipped. Tested on a hand-written fictional bundle. Not connected to any FHIR server.
- Live Directory (OpenStreetMap/Overpass) was NOT built. It needs an egress declaration, which makes a major version that requires re-consent on both installed sites, and a plain probe of overpass-api.de returned HTTP 406 (not investigated). The task was optional, so it was skipped. Egress stays: none.

## Verified live vs unit-tested
Verified live, in the deployed Forge runtime as the signed-in user:
- Dev site (YOUR-DEV-SITE.atlassian.net): the MediMesh Network page loads the network, finds the relay chain (lookup 0.6 to 2.8 s in repeated runs), draws it, the Approve path returns the status timeline (the request already existed, so it reported "already requested" and listed the two tasks).
- Production site (YOUR-PROD-SITE.atlassian.net, project MESH, sample data loaded): the page loads and Find relay returns the same chain (1.63 s). Read-only; Approve was not clicked there.
- Part 1: all five handlers run against the dev site with an API token (not the Forge runtime).

Not verified: the Rovo agent in chat (including confirmation cards) on either site; Approve creating tasks from the UI on production.

Unit-tested only (23 tests, in-memory fake Jira): eligibility rules, ranking and determinism, 3-hospital limit, idempotent sample load, validation, error reporting, FHIR mapping. No time or money saved is claimed.

## Agent-input fix and engine depth (Part 3)
- Root cause: find-matches compared the item slug exactly (`item-ventilator`), but the Rovo agent sent free text ("portable ventilator", a hospital name, string quantity). The filter matched no need, so the result was empty while the UI (which passes a need key) worked. Fixed by word-based, case-insensitive resolution (`resolveNeeds`); a request that matches no need now lists the open needs instead of returning an empty result.
- New pure functions in `relay-core.js`: `explain`, `rejectedFor` (recalled, expired, uncertified, same_hospital, quantity_short), `analyze` (recommended + alternatives per need), `simulateWithdraw` (what-if), `impactSummary` (counts from real current data only). They appear in the find-matches result; `what-if` is a read-only UI resolver, not a Rovo action. No manifest permission change.
- Recommended = fewest transfers, then earliest expiry, then distance. A relay is listed as an alternative with a note when it also serves another hospital's open need.
- Verified on dev through `tools/run-live.mjs` (handler code with an API token); the `what-if` resolver is unit-tested and handler-tested, not yet clicked in the deployed UI.

## Part 4: UI redesign
- Page rebuilt (React + SVG + CSS only; no CDN, no web fonts, no new libraries, no manifest change). Glass panels, CSS-3D stage with parallax, SVG orbs, SMIL particles and travelling icons, camera ease to the chain, hop-by-hop reveal, explain/why-not/impact from the real find-matches result, read-only what-if, confirm sheet, status timeline (polls every 15 s while the tab is visible), Judge Tour.
- Judge Tour only calls read resolvers (find-relay, what-if). Its step 5 opens the confirm sheet in PREVIEW mode with the confirm button disabled; `approve-exchange` is only reachable from the separate Approve flow.
- When a relay chain exists, the UI plays the relay first (it contains the direct hop and serves another hospital's need) while the Recommended badge stays on the option the engine ranks first; this is stated on screen.
- prefers-reduced-motion: no tilt, no camera ease, no particles; chain shown at once. SVG animations pause when the tab is hidden.
- `MOCK=1 npx vite build` in `static/ui` builds a local preview (`preview/`, git-ignored) with the real core code on an in-memory fake Jira; it was used for screenshots and layout checks (no label overlaps, no horizontal overflow at 1920 and 420 px, no console errors).
