# MediMesh judge guide

MediMesh finds hospital equipment matches and multi-hop **Resource Relay** chains (A needs X; B offers X but needs Y; C offers Y) and, after a human approves, creates Jira approval tasks. It never moves anything itself. All data is fictional **SAMPLE DATA**; there is no patient data.

## Quick start (about 30 seconds)
1. **Install**: install MediMesh on your Jira site. Install link: **[PLACEHOLDER: add the Forge distribution/install link here]**. It asks for the same Jira read/write and Teamwork Graph read scopes as before; nothing new.
2. **Load sample**: Jira > Apps > **MediMesh Network** > **Get started**. Step 1 picks the project (default MESH; you can use any project you can browse, MediMesh never creates projects). Step 2, **Load sample network**, creates fictional SAMPLE DATA.
3. **Find relay**: click the need "Portable ventilator x1" and press **Find relay**. Then try the Rovo agent "MediMesh Coordinator" (step 4 in Get started).

Also new: the **MediMesh relay** issue panel on need and exchange tasks (Apps icon under the issue title), the **MediMesh Network** dashboard gadget, and a daily "stuck nudge" comment (one per stuck task per stuck period; it never changes a status; "Run it once now" in Get started). Optional: name an Atlassian Team after a hospital (for example "Kukatpally") to see suggested approvers.

## Install
- Install link: **[PLACEHOLDER: add the Forge distribution/install link here]**
- Steps: open the link, choose your Jira site, accept the two scopes (`read:jira-work`, `write:jira-work`).
- Use any Jira project you can browse (default key **MESH**; pick it in Get started). The app reads and writes only the chosen project. MediMesh never creates projects.

## Load the sample network
Easiest: **Get started > Load sample network** on the MediMesh Network page. Or in Rovo, open the **MediMesh Coordinator** agent and say: "Load the sample network" (confirm the card). It creates 8 fictional offers/needs; running it again creates nothing new.

## The graph page
Jira > Apps > **MediMesh Network**. Click the need "Portable ventilator x1" (Kukatpally), press **Find relay**: the chain draws edge by edge (Secunderabad -> Gachibowli: pulse oximeters; Gachibowli -> Kukatpally: ventilator). The recalled Madhapur ventilator is greyed and never proposed. **Approve exchange** creates linked Jira approval tasks; a status timeline follows. The page shows the measured lookup time.

## Rovo questions to ask
- "Show me all open needs"
- "Who can supply a ventilator for Kukatpally?" (then ask for relay chains; answer should show the 2-step chain)
- "Find matches and relay chains for every open need"
- Confirm only when the agent asks: "Create the exchange request for that chain"
- "What is the status of our exchange requests?"

## Live vs unit-tested
| Item | Status |
|---|---|
| Graph page resolvers (network, find-relay, approve/status), as the signed-in user, in the deployed app | Verified live (dev site: full flow; production site: read-only) |
| Rovo agent in chat | Not yet verified by the builder; to be checked on production |
| Relay/eligibility/ranking logic, FHIR adapter | Unit-tested (23 tests) |
| FHIR adapter | **FHIR-ready (unit-tested)**, not connected to any server |
| Live real-hospital directory | Not built |

Egress: none. Scopes: Jira read/write only.

## New: skill, proactive trigger, lifecycle, Teamwork Graph
| Module | What to try | Human gate |
|---|---|---|
| Rovo skill `relay-planner` | Ask the agent "Who can supply a ventilator for Kukatpally?" The answer follows the skill: recommended, alternatives, excluded with reasons, impact | Skill demands confirmation before any write |
| Trigger `avi:jira:created:issue` | Create a need in project MESH (labels `mesh-need`, `hospital-sample-<name>`, `item-<name>`, `mesh-sample`; summary ending `x1`). Within about a minute ONE comment "MediMesh proposal (SAMPLE DATA)" appears. No tasks are created | Comment says a human must approve; nothing is created |
| `update-exchange-status` | After approval tasks exist, ask the agent to move a task to In Progress, then Done. It asks you to confirm first and refuses non-MediMesh issues | Confirmation card |
| Stuck view | Ask "Which exchange tasks are stuck?" Uses real created time; threshold default 2 days (configurable) | Read-only |
| Teamwork Graph approvers (needs the Phase 2 deploy and re-consent) | Create Atlassian Teams named like the hospitals; results then show "Teamwork Graph (live)" and approver names; without teams you see "No team mapped" | Approvers are suggestions; humans approve |

Scopes: Phase 1 adds none. Phase 2 adds `read:graph:user:atlassian` and `read:graph:team:atlassian` (read-only; requires re-consent). Teamwork Graph is a Preview API; failures fall back to "No team mapped". Egress: none.
