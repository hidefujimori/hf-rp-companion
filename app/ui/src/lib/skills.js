// AI skills: what each AI feature asks the LLM, and how its answer is checked.
// Instructions are English (the model answers in the UI language; see ai.js).
// Bump `version` when an instruction changes, so cached answers are not reused.

const str = (v, max = 600) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim().slice(0, max));
const list = (v, max = 8) => (Array.isArray(v) ? v.map((x) => str(x)).filter(Boolean).slice(0, max) : []);

export const SKILLS = {
    // Translation of ES text (plan, phase and task names and descriptions).
    translate: {
        version: 1,
        maxChars: 16000,
        instruction:
            'Translate the text of every item in DATA for SOC analysts. Keep product names, field names, IDs, host names, user names, commands, SPL and URLs unchanged. Keep line breaks. Return every item with the same id.',
        shape: '{"items": [{"id": "same id as in DATA", "text": "translation"}]}',
        validate(o, data) {
            const ids = new Set(((data && data.items) || []).map((x) => x.id));
            const items = (Array.isArray(o.items) ? o.items : [])
                .filter((x) => x && ids.has(String(x.id)) && typeof x.text === 'string' && x.text.trim())
                .map((x) => ({ id: String(x.id), text: x.text.trim().slice(0, 8000) }));
            if (!items.length) throw new Error('empty translation');
            return { items };
        },
    },

    // G0: what the response plan is for.
    rp_summary: {
        version: 1,
        maxChars: 12000,
        instruction:
            'You help SOC L1 analysts. Summarize the incident response plan in DATA so an analyst can tell what it is for before starting. Keep each item short.',
        shape: '{"purpose": "one or two sentences", "when_to_use": "one sentence", "key_points": ["3 to 5 short points about the flow"]}',
        validate(o) {
            const r = { purpose: str(o.purpose), when_to_use: str(o.when_to_use), key_points: list(o.key_points, 6) };
            if (!r.purpose) throw new Error('empty summary');
            return r;
        },
    },

    // G1: explain one task for an L1 analyst.
    task_guide: {
        version: 1,
        maxChars: 14000,
        instruction:
            'You help SOC L1 analysts. Explain the task in DATA for this investigation: why it matters, what to check before starting, how to do it, and how to know it is done. Prefer concrete actions that fit the investigation and findings in DATA. Keep each item to one short sentence.',
        shape: '{"purpose": "one or two sentences", "before_you_start": ["..."], "how_to": ["ordered steps"], "done_when": ["..."], "cautions": ["..."]}',
        validate(o) {
            const r = {
                purpose: str(o.purpose),
                before_you_start: list(o.before_you_start),
                how_to: list(o.how_to, 10),
                done_when: list(o.done_when),
                cautions: list(o.cautions, 5),
            };
            if (!r.purpose && !r.how_to.length) throw new Error('empty explanation');
            return r;
        },
    },

    // G3: fill the task's record fields from the analyst's free-text memo.
    record_fields: {
        version: 1,
        maxChars: 12000,
        instruction:
            'You help SOC analysts fill in a record form. From the memo in DATA, extract a value for each field in DATA.fields. Use only what the memo states; never invent values. Leave a field as an empty string when the memo does not state it. Keep host names, user names, IDs, hashes, IP addresses and ticket numbers exactly as written. For datetime fields use the format YYYY-MM-DD HH:MM, only when the memo gives a date and time.',
        shape: '{"values": {"field key": "value or empty string"}, "note": "optional one sentence about anything unclear"}',
        validate(o, data) {
            const keys = new Set(((data && data.fields) || []).map((f) => f.key));
            const values = {};
            Object.entries((o && o.values) || {}).forEach(([k, v]) => {
                if (keys.has(k) && v != null && String(v).trim()) values[k] = String(v).trim().slice(0, 500);
            });
            return { values, note: str(o && o.note) };
        },
    },

    // G6: handoff / report draft, based only on the records in DATA.
    report_draft: {
        version: 1,
        maxChars: 20000,
        instruction:
            'You help SOC analysts write an incident handoff report for a SOC manager. Use only the records in DATA (investigation, task states, analyst records, history, triage). Do not add facts that are not in DATA; when something is unknown, say so. Be concise and factual. Times must come from DATA.',
        shape: '{"title": "short title", "summary": "3 to 5 sentences", "timeline": [{"time": "from DATA", "event": "short"}], "actions_taken": ["..."], "status": "one or two sentences", "open_items": ["..."], "next_steps": ["..."]}',
        validate(o) {
            const r = {
                title: str(o.title, 200),
                summary: str(o.summary, 2000),
                timeline: (Array.isArray(o.timeline) ? o.timeline : [])
                    .map((x) => ({ time: str(x && x.time, 40), event: str(x && x.event, 300) }))
                    .filter((x) => x.event)
                    .slice(0, 20),
                actions_taken: list(o.actions_taken, 15),
                status: str(o.status, 600),
                open_items: list(o.open_items, 10),
                next_steps: list(o.next_steps, 8),
            };
            if (!r.summary) throw new Error('empty report');
            return r;
        },
    },

    // G2: which task(s) to work on next, with reasons. Only tasks that exist and are not done.
    next_action: {
        version: 1,
        maxChars: 14000,
        instruction:
            'You help SOC L1 analysts decide what to do next. From the tasks in DATA that are not Ended, recommend up to 3 to work on now, most important first, using the task order, phases, conditions, waits, dependencies, the investigation and the triage in DATA. Use task ids exactly as given. Give a short reason for each.',
        shape: '{"recommendations": [{"task_id": "id from DATA", "reason": "one sentence"}], "note": "optional one sentence"}',
        validate(o, data) {
            const open = new Map(((data && data.tasks) || []).filter((t) => t.status !== 'Ended').map((t) => [t.id, t]));
            const recs = (Array.isArray(o.recommendations) ? o.recommendations : [])
                .map((x) => ({ task_id: str(x && x.task_id, 80), reason: str(x && x.reason) }))
                .filter((x) => open.has(x.task_id))
                .slice(0, 3);
            if (!recs.length) throw new Error('no valid recommendation');
            return { recommendations: recs, note: str(o.note) };
        },
    },
};
