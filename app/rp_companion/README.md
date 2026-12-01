# RP Companion for Splunk ES

Companion app for Splunk Enterprise Security (8.6+). Visualizes Response Plans as a flow,
shows the next task, and helps analysts record their work. Read-only toward ES.

- Settings / Diagnostics: tier detection (ES, AITK, SOAR, second_opinion_triage) and permission checks.
- Requires search access to `mc_history` and `mc_investigations` and access to the Mission Control API.
