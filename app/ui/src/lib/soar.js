// SOAR actions and playbooks run through Mission Control – the same calls the ES Response
// tab makes (results appear in the investigation's automation history in ES).
// Verified on ES 8.8 / Mission Control 6.8 with a paired SOAR. Internal API: keep it here only.
import { restGet, restPostJSON, MC_NS } from './api';

const P = 'v1/soar';

// action: a task suggestion { action (id), type (action name), name, app_id, asset, parameters: [ {...} ] }
export async function runAction(guid, action, parameters) {
    const actionName = action.type || action.action_name || action.name;
    const body = {
        container_id: guid,
        investigation_id: guid,
        action: actionName,
        type: actionName,
        name: `user initiated ${actionName} action`,
        targets: [{ app_id: action.app_id, assets: [action.asset], parameters }],
    };
    const r = await restPostJSON(`${P}/action_run`, body, { ns: MC_NS });
    if (!r || !r.action_run_id) throw new Error((r && r.message) || 'アクションを開始できませんでした');
    return r.action_run_id;
}

export async function getActionRun(id) {
    const [run, apps] = await Promise.all([
        restGet(`${P}/action_run/${id}`, { ns: MC_NS, params: { pretty: 1 } }),
        restGet(`${P}/action_run/${id}/app_runs`, { ns: MC_NS }).catch(() => ({ data: [] })),
    ]);
    return { status: run.status, message: run.message, appRuns: (apps && apps.data) || [] };
}

// playbook: { playbook_id: "repo/name", name, repo }
export async function runPlaybook(guid, playbook) {
    const repo = playbook.repo || String(playbook.playbook_id || '').split('/')[0];
    const name = playbook.playbook_name || playbook.name || String(playbook.playbook_id || '').split('/').pop();
    const body = { playbook_id: playbook.playbook_id || `${repo}/${name}`, playbook_name: name, run: true, repo, investigation_id_list: [guid] };
    const r = await restPostJSON(`${P}/playbook_run`, body, { ns: MC_NS });
    const first = Array.isArray(r) ? r[0] : r;
    if (!first || !first.playbook_run_id) throw new Error((first && first.message) || 'Playbook を開始できませんでした');
    return Number(first.playbook_run_id);
}

export async function getPlaybookRun(id) {
    const r = await restGet(`${P}/playbook_run/${id}`, { ns: MC_NS, params: { pretty: 1 } });
    let detail = null;
    try {
        detail = JSON.parse(r.message);
    } catch (e) {
        detail = null;
    }
    return { status: r.status, message: detail ? detail.message : r.message, results: (detail && detail.result) || [] };
}

// Playbooks that can run against an investigation (type "es").
export async function listEsPlaybooks() {
    const r = await restGet(`${P}/playbook`, { ns: MC_NS, params: { page_size: 200, pretty: 1, _filter_playbook_type: '"es"' } });
    return ((r && r.data) || []).map((p) => ({ id: p.id, name: p.name, repo: p._pretty_scm, playbook_id: `${p._pretty_scm}/${p.name}`, description: p._pretty_docstring || '' }));
}

export async function automationHistory(guid) {
    const r = await restGet(`${P}/internal/incident/${guid}/automation_history`, { ns: MC_NS, params: { page_size: 20 } });
    return (r && r.data) || [];
}

const DONE = ['success', 'failed', 'cancelled'];
// Polls until the run finishes (or ~2 minutes).
export async function waitFor(getter, id, onTick) {
    for (let i = 0; i < 40; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        const s = await getter(id);
        if (onTick) onTick(s);
        if (DONE.includes(String(s.status))) return s;
        // eslint-disable-next-line no-await-in-loop
        await new Promise((r) => setTimeout(r, 3000));
    }
    return { status: 'running', message: 'まだ実行中です。ES の Automation タブで結果を確認できます。' };
}
