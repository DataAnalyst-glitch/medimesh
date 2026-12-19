# MediMesh architecture

MediMesh runs entirely on Atlassian Forge. Jira issues are the data store, so there is no external database, no egress and no Forge storage.

## Diagram

```mermaid
flowchart LR
  subgraph Jira["Jira site"]
    Issues[("Issues in the chosen project<br/>offers, needs, exchange tasks,<br/>one mesh-config marker issue")]
  end

  subgraph Forge["MediMesh (Forge)"]
    Page["Network page and dashboard gadget<br/>(Custom UI)"]
    Panel["Issue panel<br/>(UI Kit)"]
    Agent["Rovo agent MediMesh Coordinator<br/>+ relay-planner skill"]
    Core["Shared core (pure, unit-tested)<br/>relay-core, eligibility, approvers"]
    Trigger["Issue-created trigger<br/>(asApp)"]
    Nudge["Daily stuck nudge<br/>(asApp)"]
  end

  TWG[["Teamwork Graph<br/>teams and members (read-only, Preview)"]]
  Human{{"Human at the hospital<br/>approves or declines"}}

  Page -->|resolver, asUser| Core
  Panel -->|resolver, asUser| Core
  Agent -->|actions, asUser| Core
  Core -->|read, and write after confirmation| Issues
  Core -->|suggest approvers| TWG
  Issues -->|avi:jira:created:issue| Trigger
  Trigger -->|one proposal comment| Issues
  Nudge -->|one comment per stuck task| Issues
  Core -->|approval tasks| Human
```

## Modules

| Module | Key | What it is |
|---|---|---|
| `jira:globalPage` | `medimesh-network` | The network page: graph, relay drawing, explain, why-not, what-if, Judge Tour, Approve, timeline, Get started. Custom UI, bundle in `static/ui`. |
| `jira:dashboardGadget` | `medimesh-dashboard-gadget` | Live counts for the chosen project. Custom UI, same bundle as the page. |
| `jira:issuePanel` | `medimesh-relay-panel` | Read-only panel on need and exchange tasks (`src/frontend/panel.jsx`, UI Kit). Renders empty on any other issue because Forge cannot hide the frame. |
| `rovo:agent` | `medimesh-coordinator` | MediMesh Coordinator, with six actions. |
| `rovo:skill` | `relay-planner` | Playbook: which action when, answer format, confirmation before writes (`agent/skills/relay-planner`). |
| `action` x6 | `search-resources`, `find-matches`, `create-exchange-request`, `get-exchange-status`, `update-exchange-status`, `load-sample-network` | Rovo actions. The last three are the only ones that write; the agent asks for confirmation first. |
| `trigger` | `need-created-trigger` | On `avi:jira:created:issue`, adds one proposal comment to a new need. Creates nothing. |
| `scheduledTrigger` | `stuck-nudge-daily` | Once a day, one comment per stuck exchange task per stuck period. Never changes a status. |

The page and the panel call the shared core through one resolver (`src/ui.js`), and the Rovo actions (`src/actions.js`) call the same core, so the UI and the agent run identical logic.

## Data flow

1. Offers and needs are Jira issues. The data model lives in labels: `mesh-offer` or `mesh-need`, `hospital-<slug>`, `item-<slug>`, `expiry-YYYY-MM-DD`, `certified`, `recalled`. Quantity is the trailing `x<N>` of the summary; priority is the Jira priority. Sample issues carry `mesh-sample`.
2. A request (page click or Rovo question) reaches the core as the signed-in user. The core reads the issues of the chosen project and drops ineligible offers (recalled, expired, uncertified), then runs a breadth-first search for direct matches and relay chains (max 3 hospitals) and ranks them (fewest transfers, earliest expiry, distance, then issue key).
3. The result carries the recommendation, alternatives, rejected offers with reasons and an impact line. Teamwork Graph is asked for suggested approvers; failure degrades to a label, never to an error.
4. Nothing is written until a person confirms. Approve (page) or `create-exchange-request` (agent) creates one linked Jira task per transfer step. The agent action re-derives the matches from live Jira and accepts only offer keys that `find-matches` currently returns, so an invented or ineligible chain is refused.
5. Status moves To Do, In Progress, Done, only on tasks labelled `mesh-exchange`, only on request.

## Human gate

- Every write is something a person asked for: Approve with a confirmation sheet, or a Rovo confirmation card (`actionVerb` CREATE or UPDATE).
- The skill and the agent prompt require the exact need and chain to be stated before asking.
- The Judge Tour only calls read resolvers; its last step is a disabled preview.
- The trigger and the nudge write comments only. They create no tasks and change no statuses.
- The tasks ask people at the hospitals to approve a transfer. MediMesh never moves equipment and never approves.

## Scopes

Four scopes are declared in `manifest.yml`. No egress and no other permissions.

| Scope | Why it is needed |
|---|---|
| `read:jira-work` | Read offers, needs, exchange tasks, comments and changelogs; search with JQL; list projects the user can browse for the project picker. |
| `write:jira-work` | Create the approval tasks and links after confirmation, load the sample issues, move an exchange task along its statuses, add the proposal and nudge comments, and create the small `mesh-config` marker issue. |
| `read:graph:user:atlassian` | Teamwork Graph: the teams a person belongs to. Used only to find the Team named after a hospital. |
| `read:graph:team:atlassian` | Teamwork Graph: the members of that Team, requested as name and account id only (never email). Used only to suggest approvers. |

The graph scopes are read-only. Adding them was a major version upgrade requiring admin re-consent. MediMesh does not request `read:graph:issue:jira` because it never reads work items from the graph.

### Why there is no storage scope

Forge storage needs `storage:app`. MediMesh avoids it so the data stays in Jira, visible and deletable by the site's admins, and the app declares no storage at all. The project choice would have been a natural user property, but reading one failed with "Authentication Required" (it needs `read:jira-user`), and writing a project property failed the same way. Rather than ask for more scopes, the choice is saved as one small **marker issue** labelled `mesh-config` in the chosen project. The newest marker wins, and the page, agent, skill and nudge all read it. Delete the issue to reset the choice.

### Run-as identity

- Page, panel and Rovo actions use `asUser()`, so Jira's own permissions apply to everything they read or write.
- The issue-created trigger and the nudge have no user present, so they use `asApp()`. They only add comments. `api.asApp()` has no Teamwork Graph client, so the nudge mentions the assignee and does not look up graph approvers.

## Testing

`npm test` (82 tests) covers the pure core with an in-memory fake Jira, including a mocked Teamwork Graph and the FHIR adapter. `forge lint` validates the manifest and code.
