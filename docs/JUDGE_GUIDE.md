# MediMesh judge guide

MediMesh finds hospital equipment matches and multi-hop **Resource Relay** chains (A needs X; B offers X but needs Y; C offers Y) and, after a human approves, creates Jira approval tasks. It never moves anything itself. All data is fictional **SAMPLE DATA**; there is no patient data.

## Install
- Install link: **[PLACEHOLDER: add the Forge distribution/install link here]**
- Steps: open the link, choose your Jira site, accept the two scopes (`read:jira-work`, `write:jira-work`).
- Create a **team-managed** Jira project with key **MESH** (name "MediMesh"). The app reads and writes only this project.

## Load the sample network
In Rovo, open the **MediMesh Coordinator** agent and say: "Load the sample network" (confirm the card). It creates 8 fictional offers/needs; running it again creates nothing new.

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
