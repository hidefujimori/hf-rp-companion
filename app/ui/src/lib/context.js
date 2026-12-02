// Builds the data sent to AI skills, and reads second_opinion_triage results.
// Only the fields listed here are sent to the LLM (see "AI に送った内容" in the UI).
import { oneshot } from './api';

const clip = (s, n) => {
    const v = String(s == null ? '' : s).trim();
    return v.length > n ? `${v.slice(0, n)}…` : v;
};

function invContext(inv) {
    return {
        id: inv.investigation_id,
        name: clip(inv.name, 200),
        urgency: inv.urgency || '',
        status: inv.status_name || inv.status || '',
    };
}

function triageContext(triage) {
    return (triage || []).slice(0, 5).map((t) => ({
        finding: clip(t.rule_title, 160),
        disposition: t.jev_disposition || '',
        confidence: t.jev_disposition_confidence || '',
        urgency: t.jev_urgency || '',
        tactic: t.jev_tactic || '',
        explanation: clip(t.jev_explanation, 600),
    }));
}

/** G0: the response plan itself (no investigation data). */
export function rpSummaryData(plan) {
    return {
        response_plan: clip(plan.rp.name, 200),
        description: clip(plan.rp.description, 4000),
        phases: plan.phases.map((p) => ({ name: p.name, tasks: p.tasks.map((t) => clip(t.name, 160)) })),
    };
}

/** G1: one task in the context of this investigation. */
export function taskGuideData(inv, plan, task, triage) {
    const m = task.meta || {};
    const guide = (triage || []).map((t) => t.jev_guide).find(Boolean);
    return {
        investigation: invContext(inv),
        response_plan: clip(plan.rp.name, 200),
        phase: task.phaseName,
        task: {
            name: clip(task.name, 200),
            description: clip(task.description, 3000),
            steps: (Array.isArray(m.steps) ? m.steps : []).map((s) => clip(s, 300)),
            completion_criteria: (Array.isArray(m.completion_criteria) ? m.completion_criteria : []).map((c) => clip(c.label, 200)),
            record_required: !!task.is_note_required,
            condition: (m.condition && m.condition.text) || '',
            waiting_on: (m.wait && m.wait.team) || '',
        },
        triage: triageContext(triage),
        triage_guide: clip(guide, 2000),
    };
}

/** G2: all tasks with their state, to recommend what to do next. */
export function nextActionData(inv, plan, triage) {
    const cur = plan.phases.find((p) => p.id === plan.currentPhaseId);
    return {
        investigation: invContext(inv),
        current_phase: cur ? cur.name : '',
        tasks: plan.tasks.map((t, i) => {
            const m = t.meta || {};
            return {
                id: t.id,
                order: i + 1,
                phase: t.phaseName,
                name: clip(t.name, 160),
                status: t.status,
                owner: t.owner || '',
                condition: (m.condition && m.condition.text) || '',
                waiting_on: (m.wait && m.wait.team) || '',
                depends_on: Array.isArray(m.depends_on) ? m.depends_on : [],
                parallel_group: m.parallel_group || '',
            };
        }),
        triage: triageContext(triage),
    };
}

// --- second_opinion_triage (read only; absent app or no results -> []) -------------
const TRIAGE_FIELDS = [
    'rule_title',
    'jev_disposition',
    'jev_disposition_confidence',
    'jev_urgency',
    'jev_escalate',
    'jev_tactic',
    'jev_explanation',
    'jev_guide',
    'jev_time',
];

export async function loadTriage(guid) {
    if (!/^[0-9a-f-]{36}$/i.test(String(guid))) return [];
    const spl =
        `| inputlookup mc_findings_lookup where parent_incidents="${guid}" | fields notable_id` +
        ' | rename notable_id AS event_id' +
        ` | lookup jev_triage_latest event_id OUTPUT ${TRIAGE_FIELDS.join(' ')}` +
        ' | where isnotnull(jev_disposition)' +
        ` | table event_id ${TRIAGE_FIELDS.join(' ')} | sort - jev_time`;
    const r = await oneshot(spl, { earliest: '0', count: 50 });
    return r.rows || [];
}
