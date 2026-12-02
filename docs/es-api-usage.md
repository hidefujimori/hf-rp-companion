# How RP Companion uses ES and SOAR

RP Companion does not replace the ES Response tab. Both can be used for the same investigation,
and **ES stays the system of record**: whatever screen is used, Mission Control records the same
history (`mc_history`), task status, owners, timestamps, task notes and SOAR runs.

All calls go from the browser through splunkd (`/servicesNS/nobody/missioncontrol/...`) with the
signed-in user's session. The app stores no credentials and makes no external connections.

## Endpoints

| Purpose | Endpoint | Public API |
|---|---|---|
| Investigation with applied plans | `GET public/v2/investigations?ids=<ES-xxxxx or GUID>` | yes |
| Investigation list | `GET public/v2/investigations?owner=&limit=&sort=` | yes |
| History, notes | `GET public/v2/investigations/{guid}/history`, `.../notes` | yes |
| Response plan templates | `GET public/v2/responseplans`, `.../responseplans/{id}` | yes |
| Finding → investigation | `GET public/v2/findings/{event_id}` (`parent_incidents`) | yes |
| Task notes (add, list) | `POST/GET public/v2/investigations/{guid}/responseplans/{rp}/phase/{phase}/tasks/{task}/notes` | yes |
| Task status, owner | `GET/POST v1/incidents/{guid}/responseplans/{rp}/phase/{phase}/tasks/{task}` with `{"status": "Started" \| "Ended" \| "Reopened"}` or `{"owner": "<user>"}` | **no** (used by the ES Response tab) |
| SOAR catalog (apps, actions, assets) | `GET v1/soar/build_action` | **no** |
| Run a SOAR action | `POST v1/soar/action_run`, results `GET v1/soar/action_run/{id}`, `.../app_runs` | **no** |
| Run a playbook | `POST v1/soar/playbook_run`, results `GET v1/soar/playbook_run/{id}` | **no** |
| ES playbooks, automation history | `GET v1/soar/playbook`, `GET v1/soar/internal/incident/{guid}/automation_history` | **no** |
| SOAR pairing | `GET v1/soar/health` | **no** |

## Endpoints that are not part of the public API

The public API (v2) has no endpoints to change a task's status or owner or to run SOAR actions
and playbooks. RP Companion uses the endpoints the ES Response tab itself uses, so the records are
identical. Because these endpoints are not documented, they may change between ES versions. The
app handles this as follows:

- Each screen checks whether the endpoint answers before showing write buttons. If not, it shows
  **ES で開く** (open the investigation in ES) instead.
- All writes to ES are in two modules (`app/ui/src/lib/esWrite.js`, `app/ui/src/lib/soar.js`), so a
  change in ES needs to be handled in one place.
- If ES adds public endpoints for these operations, the app will switch to them.

## Behaviour to know

- Task transitions accepted by Mission Control: Pending / Reopened → Started → Ended → Reopened.
  A started task cannot be put back to pending.
- Tasks marked "note required" cannot be ended without a task note (ES enforces this; the app
  shows it before you try).
- Starting a task moves the investigation's current phase to that task's phase (ES behaviour).
- Suggested SOAR actions in a response plan carry app and asset IDs from the SOAR where the plan
  was built. Like ES, the app resolves the app, action and asset by name ("<action> - <app>")
  against the paired SOAR before running.
- Before every task write the app reads the task again; if someone else changed it in the
  meantime, the write is cancelled and the latest state is shown.
