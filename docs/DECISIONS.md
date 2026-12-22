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
- Ranking: fewer hops, earliest expiry first, total distance, then issue keys (deterministic). Distances come from a static table of approximate area centres, so they are approximate and not road routing.
- `create-exchange-request` re-derives matches from live Jira and accepts only an `offerKeys` string that find-matches currently returns, so an LLM cannot request an invented or ineligible chain. It is skipped if an identical open request exists.
- Tasks are linked with the standard "Relates" link (step to step, step to its offer and need).
- Rovo's confirmation card comes from `actionVerb: CREATE`. `load-sample-network` is attached to the agent as a second write, only on request.
- Project MESH is a team-managed Jira project; priority is accepted on create although it is not in the create metadata.
- Own developer space "MediMesh" was created so the app is separate from the other apps. Node 24 runtime like the sibling app.

## Part 2 choices
- UI resolver (`src/ui.js`) reuses `createActions`, so the page and the Rovo agent run identical code as the signed-in user. Same scopes; nothing new declared.
- Graph nodes come from the approximate lat/lng table, then are nudged apart so labels never overlap; edge labels slide along the edge to a clear spot. Madhapur's display coordinates were moved so the demo edges do not cross its card (they are display positions, not exact locations).
- The UI default-selects the relay chain when one exists; direct matches are listed below it and can be chosen. Approve is disabled until the chain has finished drawing.
- The lookup time is the browser round trip (resolver plus Jira calls), measured with performance.now().
- FHIR adapter (`src/lib/fhir-adapter.js`): Device + Organization name to offer shape; patient references ignored; certified/recalled only from explicit notes, never assumed; entered-in-error devices skipped. Tested on a hand-written fictional bundle. Not connected to any FHIR server.
- Live Directory (OpenStreetMap/Overpass) was NOT built. It needs an egress declaration, which makes a major version that requires re-consent on both installed sites, and a plain probe of overpass-api.de returned HTTP 406 (not investigated). The task was optional, so it was skipped. Egress stays: none.

## Verified live vs unit-tested
Verified live, in the deployed Forge runtime as the signed-in user:
- Dev site (a development site): the MediMesh Network page loads the network, finds the relay chain (lookup 0.6 to 2.8 s in repeated runs), draws it, the Approve path returns the status timeline (the request already existed, so it reported "already requested" and listed the two tasks).
- Production site (a production site, project MESH, sample data loaded): the page loads and Find relay returns the same chain (1.63 s). Read-only; Approve was not clicked there.
- Part 1: all five handlers run against the dev site with an API token (not the Forge runtime).

Not verified: the Rovo agent in chat (including confirmation cards) on either site; Approve creating tasks from the UI on production.

Unit-tested only (23 tests at Part 1, 82 tests now, in-memory fake Jira): eligibility rules, ranking and determinism, 3-hospital limit, idempotent sample load, validation, error reporting, FHIR mapping. No time or money saved is claimed.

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

## Phase 1: skill, trigger, lifecycle (no new scopes, no egress)
- **Skill `relay-planner`** (rovo:skill, Preview). Why: keeps tool-choice and answer-format rules out of the agent prompt and reusable; the agent prompt now points to it. `dependencies.tools` lists the five agent actions. `app.rovo` metadata (tag, description, keywords) is required by lint whenever a rovo:skill exists. Human gate: the skill requires explicit confirmation before `create-exchange-request` and `update-exchange-status`.
- **Trigger on `avi:jira:created:issue`**. Why: the proposal is waiting when someone opens a new need. Filter: `ignoreSelf: true` plus an expression on project MESH. Jira's created event does NOT carry labels (checked on the dev site: `fields.labels` undefined, and `.includes`/`.some` are not available in the filter language), so the `mesh-need` label is checked in the handler on the issue it reads. Runs `asApp()` because no user is present; scopes unchanged (read/write jira-work), one comment written, nothing created or transitioned. Idempotent: skipped if any comment already contains "MediMesh proposal" (a rare simultaneous double delivery could still race; not guarded). Errors are logged in one line and swallowed. A need missing from the JQL search index (eventual consistency) is added from a direct read.
- **Lifecycle**: `update-exchange-status` (actionVerb UPDATE, so Rovo shows a confirmation card) moves a task To Do, In Progress, Done in that order only, by status category; refuses any issue without the `mesh-exchange` label. It runs as the user, so Jira's own permissions apply. Stuck view: tasks still To Do for at least `stuckDays` (default 2) days, age from Jira's real `created` time. The 2-day default is a configurable default, not a measured fact. The task fields used by the UI timeline are unchanged (new fields are additive).

## Phase 2: Teamwork Graph suggested approvers (adds read-only scopes)
- **Scopes added**: `read:graph:user:atlassian`, `read:graph:team:atlassian`. Copied from a proven Teamwork Graph pattern in another Forge app (it also declares `read:graph:issue:jira`, which MediMesh does not need because it never reads work items from the graph). Adding scopes makes a major version upgrade that needs admin re-consent on each installed site.
- **Pattern**: `api.asUser().requestTeamworkGraph` with `atlassianUserInTeams` and `atlassianTeamMembers`; operation names `medimesh_*`; only `name` and `accountId` are requested (never email).
- **Resolution**: the graph has no team-by-name lookup in the proven pattern, so the app lists the teams of a few people (current user, reporters and assignees of the hospital's MESH issues; max 8) and picks the team whose name contains every distinguishing word of the hospital name ("Sample", "Hospital", "Medical", "Centre" ignored, case-insensitive). The first members (max 3) are suggested.
- **Use**: suggestions appear in the find-matches result (`suggestedApprovers`, per-step `approver`), on UI result cards, and in the Approve sheet. `create-exchange-request` looks approvers up again and assigns each task to the first member of the SENDING hospital's team, only if resolved; if Jira refuses the assignee the task is created unassigned. The agent must name the assignments before asking for confirmation.
- **Preview caveat and fallback**: Preview APIs can return HTTP 200 with errors or empty lists. Every such case, and any exception, becomes "No team mapped"; the main flow never breaks. The "Teamwork Graph (live)" label is only set when a team and members actually came back.
- **Not verified live** at the time of writing: the graph calls themselves (Phase 2 is not deployed); they are unit-tested with a mocked graph.

## UI redesign (visual only, no logic or manifest change)
- Default theme "Clinical Glass" (light: aurora background, frosted white panels, teal accent, status colours chosen for AA contrast on their surfaces). The previous dark look is kept as "Command Center", chosen with the header toggle and remembered per viewer in `localStorage` (wrapped in try/catch, in-memory fallback when storage is blocked in the Forge iframe).
- The round orbs were replaced by SVG hospital-building icons on glass tiles with a status ring and badge (need, offer, excluded). Hop labels are now placed so they avoid every hospital's icon, name and pills and each other.
- Teamwork Graph badge, approver chips and the "No team mapped" chip, the read-only Judge Tour, the SIMULATION banner and the human Approve gate are unchanged in behaviour.
- At phone width the network scrolls sideways instead of shrinking the text to an unreadable size.

## Phase 3: panel, nudge, gadget, onboarding (no new scopes)
- **Issue panel `MediMesh relay`** (UI Kit, read-only): relay chain with hospital names, approver and Team (Teamwork Graph), timeline from real changelog and comments, why this match / why not from the existing `analyze`. Forge cannot hide a panel frame, so on unrelated issues it renders empty content.
- **Scheduled trigger `stuck-nudge-daily`**: reuses `isStuck`, measured from `statuscategorychangedate` (else created). One comment per task per stuck period (marker `MediMesh stuck nudge [since <time>]`); mentions the assignee or a Teamwork Graph suggestion; never changes status. Threshold: env var `MEDIMESH_STUCK_DAYS` (default 2). The page has "Run it once now" for demos (scoped to the chosen project, as the signed-in user). Capped at 25 comments per run.
- **Dashboard gadget** (Custom UI, same bundle as the page; AGENTS.md prefers UI Kit but the request asked for Custom UI): live counts, SAMPLE DATA label.
- **Project choice**: Forge storage needs `storage:app`; reading a user property failed with "Authentication Required" (needs `read:jira-user`); writing a project property failed the same way. So the choice is a small `mesh-config` marker issue in the chosen project; the newest one wins, project-agnostic everywhere (page, agent, skill). The trigger uses the project of the created issue (manifest no longer hard-codes MESH); the nudge searches by label across projects.
- **Graph resilience**: one retry after 400 ms, team lookup paged (cursor, up to 8 pages), failure shown as "Teamwork Graph temporarily unavailable" with Retry (agent says so too) instead of "No team mapped". Logs stay shape-only.
