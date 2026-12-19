# MediMesh demo video: script

Voice: AI (Microsoft Edge neural voice `en-US-AndrewNeural`, rate -4%). Captions are burned in and also shipped as `docs/demo.srt`. Final length 4:22 (limit 4:25).  
All hospitals, items and the approver are fictional SAMPLE DATA. Production scenes are read-only; every write was done on the development site.

| Scene | Time in video | Actions on screen |
|---|---|---|
| 1 Hook | 0s to 30s | site: cards+prod |
| 2 MediMesh | 30s to 54s | site: prod |
| 3 Get started | 54s to 74s | site: prod |
| 4 Judge Tour | 74s to 112s | site: prod |
| 5 Explain, why not, what if | 112s to 132s | site: prod |
| 6 Rovo agent and skill | 132s to 170s | site: prod |
| 7 Teamwork Graph | 170s to 185s | site: prod |
| 8 Human gate | 185s to 215s | site: dev |
| 9 Inside Atlassian | 215s to 247s | site: dev |
| 10 Close | 247s to 262s | site: cards |

## Beats (voice line = burned caption)

| Beat | Seconds (voice) | On screen | Voice line / caption |
|---|---|---|---|
| 1a | 5.9 | Card: ICU, patient waiting. | An ICU suddenly needs a portable ventilator. A patient is waiting, and minutes matter. |
| 1b | 6.7 | Card: phone calls and group chats. | A hospital nearby has one sitting idle, but nobody knows. So it comes down to phone calls and group chats. |
| 1c | 5.5 | Card: recalled or expired is dangerous. | And that idle ventilator may be recalled, or expired. Using it would be dangerous. |
| 1d | 5.5 | Real graph page (production): highlight the Kukatpally need and the Gachibowli offer. | In our sample story, Kukatpally needs a ventilator, and Gachibowli has one to offer. |
| 1e | 2.9 | Title card: MediMesh. | The right equipment may be one hospital away. |
| 2a | 5.8 | Highlight the app title. | This is MediMesh, a Jira app built with Forge, a Rovo agent, and Teamwork Graph. |
| 2b | 4.8 | Highlight the network map. | Every hospital is a node. Needs and offers are ordinary Jira issues. |
| 2c | 8.7 | Highlight the three chips. | These chips say what you are looking at: sample data from fictional hospitals, live from Jira, and FHIR-ready, which is unit-tested only. |
| 3a | 2.2 | Click Get started. | To start, open Get started. |
| 3b | 4.1 | Highlight step 1. | Pick the Jira project that holds your data. MESH is the default. |
| 3c | 3.0 | Highlight step 2 (hover only, nothing is written on production). | One click loads a fictional sample network. |
| 3d | 2.7 | Highlight step 3. | Optionally, map hospitals to Teams. |
| 3e | 1.9 | Highlight step 4. | Then try the Rovo agent. |
| 4a | 6.2 | Highlight and click Judge Tour. | Now the Judge Tour. One click replays the whole story. It is read-only: nothing is written. |
| 4b | 2.3 | Tour stage 1. | Kukatpally needs a ventilator now. |
| 4c | 3.5 | Tour stage 2. | One live read of Jira recommends a direct transfer. |
| 4c2 | 3.9 | Tour stage 2, alternative. | And it shows a relay through a second hospital as the alternative. |
| 4d | 3.9 | Tour stage 3. | Why this path, and why not: the recalled one is excluded. |
| 4e | 4.6 | Tour stage 4. | What if a hospital withdraws? A simulation, and nothing is written. |
| 4f | 4.1 | Tour stage 5. | Approve is only a preview. A human still has to confirm. |
| 4g | 2.1 | Tour complete caption. | The tour never creates anything. |
| 5a | 2.2 | Click the ventilator need, click Find relay. | Pick a need and press Find relay. |
| 5b | 3.9 | Highlight the why-this-match text. | Every answer explains why this path, and why not the others. |
| 5c | 5.8 | Click a hospital, click What if. | And What if simulates a hospital withdrawing. Nothing is written, and the plan shows its effect. |
| 6a | 7.4 | Open Rovo chat, pick the agent. | Now the Rovo agent, MediMesh Coordinator. A skill gives it a fixed playbook, so every answer has the same format. |
| 6b | 1.9 | Type: Who can supply a ventilator for Kukatpally? | We ask in plain language. |
| 6c | 8.2 | Wait for the answer, highlight its parts. | It reads Jira through Forge actions, and answers with a recommended option, a relay alternative, and the recalled offer, excluded. |
| 6d | 3.8 | Highlight the confirmation question. | Before it writes anything, it asks for explicit confirmation. |
| 7a | 7.1 | Highlight the Teamwork Graph (live) badge. | Teamwork Graph connects hospitals to people. Each hospital is a Team, and the approver is a member of that Team. |
| 7b | 5.6 | Highlight approver chips. | Each step shows its suggested approver. It is a suggestion: a person decides. |
| 8a | 5.3 | Select need, Find relay, click Approve exchange. | Nothing is created until a human approves. Approve opens a confirmation sheet. |
| 8b | 5.3 | Click Confirm; show the task in the timeline. | On confirm, MediMesh creates a Jira task, assigned to the suggested approver. |
| 8c | 10.8 | Rovo agent: move the task to In Progress with a comment; confirm. | Moving it forward is a human decision too. Here, a person sets the task to In Progress. The Rovo agent can do the same, with a comment, but only after you confirm. |
| 9a | 5.3 | Open the task, open the MediMesh relay panel. | On the Jira issue, a panel shows the relay chain, the approver, and the timeline. |
| 9b | 5.6 | Dashboard with the gadget. | A dashboard gadget counts open needs, offers, matches and stuck exchanges. |
| 9c | 3.0 | New need issue, then its proposal comment. | A new need issue triggers an automatic proposal. |
| 9d | 3.2 | Get started: Run it once now. | And a daily nudge comments once on stuck exchanges. |
| 10a | 14.7 | Closing card. | MediMesh: Forge, Jira, Rovo, and Teamwork Graph. AI suggests. Humans decide. All data is fictional sample data, and FHIR-ready is unit-tested only. Narration is an AI voice. |

## Notes

- The 'in 30 seconds' claim is deliberately not made: it was not measured.
- Scene 6 waits for the Rovo agent; the waiting is cut and labelled as a time-lapse on screen.
- Rovo is not licensed on the dev site, so the agent is shown on production (read-only questions) and the status update is described, not shown.
- Rebuild: `python tts.py` then `python build.py` in `tools/video` (needs the raw clips, which are not committed).
