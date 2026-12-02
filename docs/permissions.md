# Permissions

RP Companion calls Splunk and Mission Control **as the signed-in user**. ES, SOAR and index
permissions apply unchanged: a user who cannot do something in the ES Response tab cannot do it
from the app either.

## App roles

| Role | Imports | Purpose |
|---|---|---|
| `rpc_user` | `user` | Use the workspace, write own records and preferences |
| `rpc_rp_admin` | `rpc_user` | Maintain task metadata, decide linter findings, set plan purpose |
| `rpc_admin` | `rpc_rp_admin` | Change app settings (`rpc_settings`) |

`admin` and `sc_admin` have the same rights as `rpc_admin`.

## KV store collections

| Collection | Read | Write |
|---|---|---|
| `rpc_task_records` (app records per task) | all | all |
| `rpc_user_prefs` | all | all |
| `rpc_task_meta`, `rpc_plan_meta`, `rpc_lint_findings` | all | `rpc_rp_admin`, `rpc_admin`, `admin`, `sc_admin` |
| `rpc_settings` | all | `rpc_admin`, `admin`, `sc_admin` |
| `rpc_text_cache`, `rpc_ai_results` (AI, planned) | all | all |

## What each feature needs

| Feature | Needs |
|---|---|
| Workspace (read) | Mission Control access to the investigation (ES analyst role) |
| Start / end / reopen a task, change owner | The same rights as in the ES Response tab |
| Task notes | The same rights as adding a note in ES |
| Related searches | Search access to the indexes the search uses |
| SOAR actions and playbooks | SOAR paired with ES **and** the ES SOAR integration role (for example `es_soar_integration`). Without it Mission Control answers 403 and the app hides the run buttons |
| Manager dashboard | Search access to `mc_history` (and ES `reviewstatuses_lookup`) |
| RP linter (view) | Read access to response plan templates |
| RP linter (decide) | `rpc_rp_admin` (or `rpc_admin`, `admin`, `sc_admin`) |

Verified on the development environment: an analyst with `ess_analyst` + `user` can operate tasks
and add notes; SOAR runs returned 403 until the SOAR integration role is granted.
