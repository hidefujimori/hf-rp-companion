import { tx } from './i18n';
// Writes to ES (Mission Control) – the same calls the ES "Response" tab makes, so the
// investigation history (mc_history) records exactly what it records for the ES UI.
// Design: claude/07_write_back_design.md
//
// Task status / owner: Mission Control internal API v1 (no public equivalent as of ES 8.8).
// Task notes: public API v2.
// Keep every ES write in this file so version differences can be handled in one place.
import { restGet, restPostJSON, MC_NS } from './api';

const taskPath = (guid, rpId, phaseId, taskId) => `v1/incidents/${guid}/responseplans/${rpId}/phase/${phaseId}/tasks/${taskId}`;
const notesPath = (guid, rpId, phaseId, taskId) =>
    `public/v2/investigations/${guid}/responseplans/${rpId}/phase/${phaseId}/tasks/${taskId}/notes`;

export const STATUS = { PENDING: 'Pending', STARTED: 'Started', ENDED: 'Ended', REOPENED: 'Reopened' };

// Transitions accepted by Mission Control (verified on MC 6.8): Pending/Reopened -> Started -> Ended -> Reopened.
export function nextActions(status) {
    if (status === STATUS.STARTED) return ['end'];
    if (status === STATUS.ENDED) return ['reopen'];
    return ['start'];
}

export async function getTask(ref) {
    return restGet(taskPath(ref.guid, ref.rpId, ref.phaseId, ref.taskId), { ns: MC_NS });
}

async function postTask(ref, body) {
    return restPostJSON(taskPath(ref.guid, ref.rpId, ref.phaseId, ref.taskId), body, { ns: MC_NS });
}

export const startTask = (ref) => postTask(ref, { status: STATUS.STARTED });
export const endTask = (ref) => postTask(ref, { status: STATUS.ENDED });
export const reopenTask = (ref) => postTask(ref, { status: STATUS.REOPENED });
export const setOwner = (ref, owner) => postTask(ref, { owner });

export async function listTaskNotes(ref) {
    const r = await restGet(notesPath(ref.guid, ref.rpId, ref.phaseId, ref.taskId), { ns: MC_NS });
    return (r && (r.items || r)) || [];
}

/** Note on the investigation itself (public API, same as the ES Notes tab). */
export async function addInvestigationNote(guid, { title, content }) {
    return restPostJSON(`public/v2/investigations/${guid}/notes`, { title, content }, { ns: MC_NS });
}

export async function addTaskNote(ref, { title, content }) {
    return restPostJSON(notesPath(ref.guid, ref.rpId, ref.phaseId, ref.taskId), { title, content }, { ns: MC_NS });
}

// Whether task writes are available for this user/version: the read side of the same endpoint.
export async function probeTaskApi(ref) {
    try {
        const t = await getTask(ref);
        return !!(t && t.id === ref.taskId);
    } catch (e) {
        return false;
    }
}

// Formats an App record (structured fields + memo) as the content of an ES task note.
export function recordToNote(task, fields, values, memo, criteria, checked) {
    const lines = [];
    fields.forEach((f) => {
        const v = String((values || {})[f.key] || '').trim();
        if (v) lines.push(`- **${f.label}**: ${v}`);
    });
    if (criteria && criteria.length) {
        lines.push('');
        lines.push(tx('**完了条件**'));
        criteria.forEach((c) => lines.push(`- [${checked.has(c.id) ? 'x' : ' '}] ${c.label}`));
    }
    if (String(memo || '').trim()) {
        lines.push('');
        lines.push(String(memo).trim());
    }
    lines.push('');
    lines.push(tx('_RP Companion から記録_'));
    return { title: tx('記録（RP Companion）'), content: lines.join('\n').slice(0, 10000) };
}

// Turns a Mission Control error into a readable message.
export function explainError(e) {
    const m = String((e && e.message) || e || '');
    if (/note is required/i.test(m)) return tx('このタスクは記録（タスクノート）が必須です。記録を ES に保存してから完了してください。');
    if (/Invalid task status transition/i.test(m)) return tx('この状態からは操作できません（{0}）。画面を再読み込みしてください。', [m]);
    if (/403|permission|forbidden/i.test(m)) return tx('権限がありません（{0}）。ES でタスクを操作できる権限が必要です。', [m]);
    return m;
}
