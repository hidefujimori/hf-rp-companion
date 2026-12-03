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
| `rpc_ai_user` | `rpc_user` | Use the AI features: grants AI Toolkit's `apply_ai_commander_command`, which the `| ai` command requires. Needs the AI Toolkit installed |

`admin` and `sc_admin` have the same rights as `rpc_admin`.

## KV store collections

| Collection | Read | Write |
|---|---|---|
| `rpc_task_records` (app records per task) | all | all |
| `rpc_user_prefs` | all | all |
| `rpc_task_meta`, `rpc_plan_meta`, `rpc_lint_findings` | all | `rpc_rp_admin`, `rpc_admin`, `admin`, `sc_admin` |
| `rpc_settings` | all | `rpc_admin`, `admin`, `sc_admin` |
| `rpc_text_cache` (translations), `rpc_ai_results` (AI answers) | all | all |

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
| AI features (summary, task guide, next task, translation, record fields, report draft) | AI Toolkit with a working LLM connection **and** the capability `apply_ai_commander_command` (role `rpc_ai_user`, or AI Toolkit's `mltk_admin`). Without it the `| ai` command fails with "User does not have permission to use `ai` command" and the app disables the AI buttons. The LLM connection must also be shared with those users in AI Toolkit (Connections → permissions); a private connection fails for others with "No configuration found for llm connection". AI Toolkit also reads the connection's API key from `storage/passwords` as the user, which needs `list_storage_passwords` (see below) |
| Second Opinion Triage panel | Read access to `mc_findings_lookup` and `jev_triage_latest` (an analyst with `ess_analyst` can read both) |

Verified on the development environment: an analyst with `ess_analyst` + `user` can operate tasks
and add notes; SOAR runs returned 403 until the SOAR integration role is granted. The same analyst could read
the triage results and write the app's AI cache, but `| ai` was refused until `apply_ai_commander_command` was granted.


## AI features for analysts

AI Toolkit's `| ai` runs as the searching user and needs three things:

1. `apply_ai_commander_command`: included in the `rpc_ai_user` role.
2. Read access to the LLM connection: share the connection in AI Toolkit (Connections →
   permissions) with the analysts' roles. Otherwise: `No configuration found for llm connection`.
3. `list_storage_passwords`: AI Toolkit reads the connection's API key from Splunk's credential
   store as the user. Otherwise: `Failed to fetch secret ... 403 AuthorizationFailed`.
   AI Toolkit's own roles (`mltk_admin`, `mltk_model_admin`) include it.

`rpc_ai_user` does **not** include `list_storage_passwords`. With it, a user can read every stored
credential whose access list allows them (some apps share their secrets with all users), not only
the LLM key. Grant it only after reviewing which secrets in `storage/passwords` are readable by
all users, for example by adding it to `rpc_ai_user` on your deployment.
