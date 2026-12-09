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
// With several plans, task ids are "<plan index>:<task id>" (copied plans share task ids)
// and every task names its plan; the selected plan carries the app metadata.
export function nextActionData(inv, plan, triage, allPlans, selected) {
    const cur = plan.phases.find((p) => p.id === plan.currentPhaseId);
    const multi = (allPlans || []).length > 1;
    const others = [];
    if (multi) {
        allPlans.forEach((rp, pi) => {
            if (pi === selected || !rp) return;
            (rp.phases || []).forEach((ph) =>
                (ph.tasks || []).forEach((t) =>
                    others.push({
                        id: `${pi}:${t.id}`,
                        response_plan: clip(rp.name, 160),
                        phase: ph.name,
                        name: clip(t.name, 160),
                        status: t.status || 'Pending',
                        owner: t.owner || '',
                    }),
                ),
            );
        });
    }
    return {
        investigation: invContext(inv),
        current_phase: cur ? cur.name : '',
        ...(multi ? { selected_response_plan: clip(plan.rp.name, 160) } : {}),
        tasks: plan.tasks.map((t, i) => {
            const m = t.meta || {};
            return {
                id: multi ? `${selected}:${t.id}` : t.id,
                ...(multi ? { response_plan: clip(plan.rp.name, 160) } : {}),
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
        }).concat(others),
        triage: triageContext(triage),
    };
}

/** G6: report draft data. history items are described by `describe` (UI helper). */
export function reportData(inv, plan, records, history, triage, describe, rpSummaries) {
    const iso = (t) => (t ? new Date(Number(t) * 1000).toISOString().replace('T', ' ').slice(0, 16) : '');
    const done = plan.tasks.filter((t) => t.status === 'Ended').length;
    return {
        investigation: { ...invContext(inv), disposition: inv.disposition_name || inv.disposition || '', owner: inv.assignee || inv.owner || '', created: iso(inv.create_time) },
        response_plan: clip(plan.rp.name, 200),
        progress: `${done}/${plan.tasks.length}`,
        // When several plans are applied, the report covers the selected plan in detail and lists the others.
        all_response_plans: (rpSummaries || []).length > 1 ? rpSummaries.map((p) => ({ name: clip(p.name, 200), progress: `${p.done}/${p.total}` })) : undefined,
        tasks: plan.tasks
            .filter((t) => t.status !== 'Pending' || (records && records[t.id]))
            .map((t) => ({ phase: t.phaseName, name: clip(t.name, 160), status: t.status, owner: t.owner || '', started: iso(t.start_time), ended: iso(t.end_time) })),
        records: plan.tasks
            .filter((t) => records && records[t.id] && (records[t.id].memo || Object.keys(records[t.id].values || {}).length))
            .map((t) => {
                const r = records[t.id];
                const labels = new Map(((t.meta && t.meta.record_fields) || []).map((f) => [f.key, f.label]));
                return {
                    task: clip(t.name, 160),
                    values: Object.fromEntries(Object.entries(r.values || {}).filter(([, v]) => String(v).trim()).map(([k, v]) => [labels.get(k) || k, clip(v, 300)])),
                    memo: clip(r.memo, 1500),
                };
            }),
        history: (history || []).slice(0, 40).map((h) => ({ time: iso(h._time), event: clip(describe(h), 200) })),
        triage: triageContext(triage),
    };
}

/** Markdown text of a report draft (for copy and for the investigation note). */
export function reportMarkdown(r, heading) {
    const sec = (title, items) => (items && items.length ? `\n### ${title}\n${items.map((x) => `- ${x}`).join('\n')}\n` : '');
    return [
        `## ${r.title || heading.report}`,
        '',
        r.summary,
        r.timeline.length ? `\n### ${heading.timeline}\n${r.timeline.map((x) => `- ${x.time ? `${x.time} ` : ''}${x.event}`).join('\n')}\n` : '',
        sec(heading.actions, r.actions_taken),
        r.status ? `\n### ${heading.status}\n${r.status}\n` : '',
        sec(heading.open, r.open_items),
        sec(heading.next, r.next_steps),
        `\n_${heading.footer}_`,
    ].join('\n');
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
