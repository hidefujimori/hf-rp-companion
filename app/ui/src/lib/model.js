import { tx, DATE_LOCALE } from './i18n';
// Turns Mission Control API payloads + App KV metadata into what the workspace renders.
import { kvGet, kvQuery, kvUpsert, currentUser } from './api';

export const DONE = 'Ended';
export const ACTIVE = 'Started';

// KV keys use ":" as separator (a "/" inside a KV key breaks the REST path).
export const metaKey = (templateId, taskId) => `${templateId}:${taskId}`;
export const recordKey = (guid, rpId, taskId) => `${guid}:${rpId}:${taskId}`;

const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);

// Some plans (e.g. created through the API) store names and descriptions URL-encoded
// ("Initial%20Triage"). Decode them for display; the ES data itself is not changed.
const ENCODED = /%(?:20|0A|0D|09|2[0-9A-F]|3[A-F]|40|5B|5D|7B|7D|[C-F][0-9A-F]%[89AB][0-9A-F])/i;
export function decodeText(s) {
    if (typeof s !== 'string' || !ENCODED.test(s)) return s;
    try {
        return decodeURIComponent(s);
    } catch (e) {
        return s.replace(/%20/g, ' ').replace(/%0A/gi, '\n');
    }
}
/** Copy of a response plan with decoded names and descriptions (plan, phases, tasks). */
export function normalizeRp(rp) {
    if (!rp) return rp;
    const d = (o) => ({ ...o, name: decodeText(o.name), description: decodeText(o.description) });
    return { ...d(rp), phases: (rp.phases || []).map((ph) => ({ ...d(ph), tasks: (ph.tasks || []).map(d) })) };
}

// `tr` (optional Map original -> translation) swaps in translated names and descriptions;
// the originals stay in orig_name / orig_description.
function translated(obj, tr) {
    if (!tr) return obj;
    const o = { ...obj };
    ['name', 'description'].forEach((k) => {
        if (obj[k] && tr.has(obj[k])) {
            o[`orig_${k}`] = obj[k];
            o[k] = tr.get(obj[k]);
        }
    });
    return o;
}

export function buildPlan(inv, rpIn, metaByTask, tr) {
    const rp = translated(rpIn, tr);
    const phases = [...(rp.phases || [])].sort(byOrder).map((phIn, pi) => {
        const ph = translated(phIn, tr);
        const tasks = [...(ph.tasks || [])].sort(byOrder).map((t) => ({
            ...translated(t, tr),
            phaseId: ph.id,
            phaseName: ph.name,
            phaseIndex: pi,
            meta: metaByTask[t.id] || null,
        }));
        const done = tasks.filter((t) => t.status === DONE).length;
        return {
            ...ph,
            index: pi,
            tasks,
            done,
            total: tasks.length,
            noteRequired: tasks.filter((t) => t.is_note_required).length,
            active: tasks.some((t) => t.status === ACTIVE),
        };
    });
    const tasks = phases.flatMap((p) => p.tasks);
    const cur = inv.current_response_plan_phase || {};
    const currentPhaseId = cur.response_plan_id === rp.id && cur.phase_id ? cur.phase_id : null;
    return {
        rp,
        phases,
        tasks,
        done: tasks.filter((t) => t.status === DONE).length,
        total: tasks.length,
        currentPhaseId: currentPhaseId || (phases.find((p) => p.done < p.total) || phases[phases.length - 1] || {}).id,
    };
}

// Next action: in the current phase, my started task, then any started task, then the first
// pending task; if the phase is complete, the first open task of a later phase.
export function pickNextTask(plan) {
    const open = (t) => t.status !== DONE;
    const ph = plan.phases.find((p) => p.id === plan.currentPhaseId);
    const inPhase = ph ? ph.tasks.filter(open) : [];
    return (
        inPhase.find((t) => t.status === ACTIVE && t.owner === currentUser) ||
        inPhase.find((t) => t.status === ACTIVE) ||
        inPhase[0] ||
        plan.tasks.find((t) => open(t) && (!ph || t.phaseIndex > ph.index)) ||
        plan.tasks.find(open) ||
        null
    );
}

// Groups a phase's tasks into columns for the horizontal flow: consecutive tasks that
// share a parallel_group are stacked in one column.
export function flowColumns(tasks) {
    const cols = [];
    tasks.forEach((t) => {
        const g = t.meta && t.meta.parallel_group;
        const last = cols[cols.length - 1];
        if (g && last && last.group === g) last.tasks.push(t);
        else cols.push({ group: g || null, tasks: [t] });
    });
    return cols;
}

export async function loadTaskMeta(templateId) {
    if (!templateId) return {};
    const rows = await kvQuery('rpc_task_meta', { template_id: templateId }).catch(() => []);
    const map = {};
    (rows || []).forEach((r) => {
        map[r.task_id] = parseMeta(r);
    });
    return map;
}

const JSON_FIELDS = ['depends_on', 'condition', 'branch', 'wait', 'completion_criteria', 'record_fields', 'steps', 'related_spl'];
function parseMeta(r) {
    const m = { ...r };
    JSON_FIELDS.forEach((k) => {
        if (typeof m[k] === 'string') {
            try {
                m[k] = JSON.parse(m[k]);
            } catch (e) {
                /* keep as string */
            }
        }
    });
    return m;
}

export async function saveTaskMeta(templateId, templateVersion, task, meta, source = 'manual') {
    const rec = {
        ...meta,
        template_id: templateId,
        template_version: templateVersion,
        phase_id: task.phaseId,
        task_id: task.id,
        task_tag: task.tag,
        source,
        updated_by: currentUser,
        updated_at: Math.floor(Date.now() / 1000),
    };
    await kvUpsert('rpc_task_meta', metaKey(templateId, task.id), rec);
    return parseMeta(rec);
}

export async function loadPlanMeta(templateId) {
    return templateId ? kvGet('rpc_plan_meta', templateId).catch(() => null) : null;
}

export async function loadRecords(guid) {
    const rows = await kvQuery('rpc_task_records', { investigation_guid: guid }).catch(() => []);
    const map = {};
    (rows || []).forEach((r) => {
        map[r.task_id] = r;
    });
    return map;
}

export async function saveRecord(guid, rpId, taskId, data) {
    const rec = {
        investigation_guid: guid,
        response_plan_id: rpId,
        task_id: taskId,
        es_sync: { status: 'none' },
        ...data,
        updated_by: currentUser,
        updated_at: Math.floor(Date.now() / 1000),
    };
    await kvUpsert('rpc_task_records', recordKey(guid, rpId, taskId), rec);
    return rec;
}

// translate_mode: unset = follow the app default (Settings), or 'button' / 'always' / 'off'.
const PREF_DEFAULTS = { sections: { about: true, timeline: true, phase: true }, record_width: 520 };
export async function loadPrefs() {
    const p = await kvGet('rpc_user_prefs', currentUser).catch(() => null);
    return { ...PREF_DEFAULTS, ...(p || {}), sections: { ...PREF_DEFAULTS.sections, ...((p && p.sections) || {}) } };
}
let prefTimer = null;
export function savePrefs(prefs) {
    clearTimeout(prefTimer);
    prefTimer = setTimeout(() => {
        kvUpsert('rpc_user_prefs', currentUser, { ...prefs, _user: undefined }).catch(() => {});
    }, 600);
}

export const fmtTime = (t) =>
    t ? new Date(Number(t) * 1000).toLocaleString(DATE_LOCALE, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

export function fmtDuration(sec) {
    if (sec == null || Number.isNaN(Number(sec))) return '—';
    const s = Math.max(0, Math.round(Number(sec)));
    if (s < 60) return tx('{0}秒', [s]);
    const m = Math.round(s / 60);
    if (m < 60) return tx('{0}分', [m]);
    const h = Math.floor(m / 60);
    if (h < 48) return tx('{0}時間{1}', [h, m % 60 ? tx('{0}分', [m % 60]) : '']);
    return tx('{0}日{1}', [Math.floor(h / 24), h % 24 ? tx('{0}時間', [h % 24]) : '']);
}

// Task description -> list of steps (used when no steps are defined in the KV metadata).
export function stepsFromDescription(desc) {
    if (!desc) return [];
    return String(desc)
        .split(/\n+/)
        .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
        .filter(Boolean);
}
