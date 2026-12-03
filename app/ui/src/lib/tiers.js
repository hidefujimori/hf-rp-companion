import { tx } from './i18n';
// Environment detection for the diagnostics page (design doc 04, section 3.4).
import { restGet, oneshot, kvGet, mc, MC_NS } from './api';

export const MIN_ES = '8.6.0';

export function cmpVersion(a, b) {
    const pa = String(a || '0').split(/[.-]/).map((x) => parseInt(x, 10) || 0);
    const pb = String(b || '0').split(/[.-]/).map((x) => parseInt(x, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
        const d = (pa[i] || 0) - (pb[i] || 0);
        if (d) return d > 0 ? 1 : -1;
    }
    return 0;
}

const APPS = {
    es: 'SplunkEnterpriseSecuritySuite',
    mc: 'missioncontrol',
    aitk: 'Splunk_ML_Toolkit',
    cloudConnect: 'splunk_cloud_connect',
    sot: 'second_opinion_triage',
};

async function installedApps() {
    const r = await restGet('apps/local', { params: { count: 0 } });
    const map = {};
    (r.entry || []).forEach((e) => {
        map[e.name] = { version: e.content.version, label: e.content.label, disabled: !!e.content.disabled };
    });
    return map;
}

const safe = async (fn) => {
    try {
        return { ok: true, value: await fn() };
    } catch (e) {
        return { ok: false, error: e.message, status: e.status };
    }
};

// Status values: ok | warn | ng | na (not installed / not applicable) | unknown
export async function detectEnvironment() {
    const appsR = await safe(installedApps);
    const apps = appsR.ok ? appsR.value : {};
    const app = (k) => apps[APPS[k]] && !apps[APPS[k]].disabled && apps[APPS[k]];

    const rows = [];
    const es = app('es');
    rows.push({
        id: 'es',
        name: 'Enterprise Security',
        status: !es ? 'ng' : cmpVersion(es.version, MIN_ES) >= 0 ? 'ok' : 'warn',
        detail: es ? `v${es.version}${cmpVersion(es.version, MIN_ES) < 0 ? tx('（{0} 以上が必要）', [MIN_ES]) : ''}` : tx('未インストール'),
        tier: 'Tier 0',
    });
    const m = app('mc');
    rows.push({
        id: 'mc',
        name: 'Mission Control',
        status: m ? 'ok' : 'ng',
        detail: m ? `v${m.version}` : tx('未インストール'),
        tier: 'Tier 0',
    });

    const aitk = app('aitk');
    rows.push({
        id: 'aitk',
        name: 'AI Toolkit (| ai)',
        status: aitk ? 'ok' : 'na',
        detail: aitk ? tx('v{0}。LLM 接続は下の「接続テスト」で確認', [aitk.version]) : tx('未インストール（AI 機能は無効）'),
        tier: 'Tier 1',
    });
    const cc = app('cloudConnect');
    rows.push({
        id: 'cloudConnect',
        name: tx('Cloud Connect（Agent Launchpad 用）'),
        status: cc ? 'ok' : 'na',
        detail: cc ? tx('v{0}（任意）', [cc.version]) : tx('未インストール（任意）'),
        tier: tx('Tier 1（任意）'),
    });

    const soar = await safe(() => restGet('v1/soar/health', { ns: MC_NS }));
    let soarStatus = 'unknown';
    let soarDetail = tx('判定できません（内部 API）');
    if (soar.ok && soar.value) {
        const v = soar.value;
        const paired = findBool(v, /pair/i);
        if (paired === true) {
            soarStatus = 'ok';
            soarDetail = tx('ペアリング済み');
        } else if (paired === false) {
            soarStatus = 'na';
            soarDetail = tx('未ペアリング（SOAR 連携は無効）');
        }
    }
    rows.push({ id: 'soar', name: 'SOAR', status: soarStatus, detail: soarDetail, tier: 'Tier 2' });

    const sot = app('sot');
    let sotStatus = sot ? 'ok' : 'na';
    let sotDetail = sot ? `v${sot.version}` : tx('未インストール（連携は無効）');
    if (sot) {
        const kv = await safe(() =>
            restGet('storage/collections/data/jev_triage_latest', {
                ns: { owner: 'nobody', app: APPS.sot },
                params: { limit: 1 },
            })
        );
        if (!kv.ok) {
            sotStatus = 'warn';
            sotDetail += tx('。jev_triage_latest を参照できません（{0}）', [kv.error]);
        } else sotDetail += tx('。jev_triage_latest 参照可');
    }
    rows.push({ id: 'sot', name: 'second_opinion_triage', status: sotStatus, detail: sotDetail, tier: tx('連携') });

    const tier = !es || !m ? tx('ES 未検出') : soarStatus === 'ok' ? 'Tier 2' : aitk ? 'Tier 1' : 'Tier 0';
    return { rows, tier, appsError: appsR.ok ? null : appsR.error };
}

function findBool(obj, re, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 4) return undefined;
    for (const [k, v] of Object.entries(obj)) {
        if (re.test(k) && typeof v === 'boolean') return v;
    }
    for (const v of Object.values(obj)) {
        const r = findBool(v, re, depth + 1);
        if (r !== undefined) return r;
    }
    return undefined;
}

// Checks what the current user can read (V5 on the user's own role).
export async function checkPermissions() {
    const rows = [];
    const ctx = await safe(() => restGet('authentication/current-context'));
    const c = ctx.ok ? ctx.value.entry[0].content : {};
    rows.push({
        id: 'user',
        name: tx('ユーザー'),
        status: ctx.ok ? 'ok' : 'ng',
        detail: ctx.ok ? tx('{0}（{1}）', [c.username, (c.roles || []).join(', ')]) : ctx.error,
    });

    const countRow = async (id, name, spl, emptyMsg) => {
        const r = await safe(() => oneshot(spl, { earliest: '-30d' }));
        if (!r.ok) return { id, name, status: 'ng', detail: r.error };
        const n = Number((r.value.rows[0] || {}).count || 0);
        return { id, name, status: n > 0 ? 'ok' : 'warn', detail: n > 0 ? tx('過去30日 {0} 件', [n]) : emptyMsg };
    };
    rows.push(
        await countRow(
            'mc_history',
            tx('index=mc_history の検索'),
            '`rpc_history_index` | stats count',
            tx('0 件。権限（インデックスの検索許可）か、対象期間の更新がないかを確認してください')
        )
    );
    rows.push(
        await countRow(
            'mc_investigations',
            tx('index=mc_investigations の検索'),
            '`rpc_investigations_index` | stats count',
            tx('0 件。権限（インデックスの検索許可）を確認してください')
        )
    );
    rows.push(
        await countRow(
            'macro',
            tx('マクロ rpc_task_events'),
            '`rpc_task_events` | stats count',
            tx('0 件。対象期間にタスク更新がない場合は正常です')
        )
    );

    const api = await safe(() => mc.responsePlans({ limit: 1 }));
    rows.push({
        id: 'api',
        name: tx('Mission Control 公開 API'),
        status: api.ok ? 'ok' : 'ng',
        detail: api.ok ? tx('Response Plan テンプレート {0} 件', [api.value.total ?? '?']) : api.error,
    });

    // AI Toolkit's `| ai` needs the capability apply_ai_commander_command (e.g. via the rpc_ai_user role).
    const aiCap = (c.capabilities || []).includes('apply_ai_commander_command');
    rows.push({
        id: 'aiRun',
        name: tx('AI の実行（| ai）'),
        status: aiCap ? 'ok' : 'warn',
        detail: aiCap
            ? tx('実行できます')
            : tx('権限がありません（AI Toolkit の apply_ai_commander_command が必要。rpc_ai_user ロールで付与できます）。AI 機能以外は利用できます'),
    });

    const soarRun = await safe(() => restGet('v1/soar/build_action', { ns: MC_NS }));
    rows.push({
        id: 'soarRun',
        name: tx('SOAR の実行（アクション・Playbook）'),
        status: soarRun.ok ? 'ok' : soarRun.status === 403 ? 'warn' : 'na',
        detail: soarRun.ok
            ? tx('実行できます')
            : soarRun.status === 403
              ? tx('権限がありません（ES の SOAR 連携ロール es_soar_integration などが必要）。タスク操作・ノートは利用できます')
              : tx('SOAR 未接続、または判定できません'),
    });

    const kv = await safe(() => kvGet('rpc_settings', 'global'));
    rows.push({
        id: 'kv',
        name: tx('App の KV Store'),
        status: kv.ok ? 'ok' : 'ng',
        detail: kv.ok ? (kv.value ? tx('設定あり') : tx('未設定（既定値で動作）')) : kv.error,
    });
    return { rows, roles: c.roles || [], user: c.username, capabilities: c.capabilities || [] };
}

// Runs a one-line prompt through AITK to confirm the LLM connection works.
/** AITK LLM connections ({name, provider, model}); null when they cannot be read. */
export async function listAiConnections() {
    try {
        const rows = await restGet('storage/collections/data/aitk_llm_connection', { ns: { owner: 'nobody', app: 'Splunk_ML_Toolkit' } });
        return (Array.isArray(rows) ? rows : [])
            .filter((r) => r && r.name)
            .map((r) => ({ name: String(r.name), provider: r.provider || '', model: r.model || '' }));
    } catch (e) {
        return null;
    }
}

export async function testAiConnection(connection) {
    const conn = String(connection || '').replace(/"/g, '');
    const spl = `| makeresults | ai prompt="Reply with the single word OK." ${conn ? `connection="${conn}"` : ''} | table ai_result_1`;
    const r = await oneshot(spl, { earliest: '-1m' });
    const out = (r.rows[0] || {}).ai_result_1;
    if (!out) {
        const msg = (r.messages || []).map((m) => m.text).join(' / ');
        throw new Error(msg || tx('応答がありません'));
    }
    return String(out).slice(0, 200);
}
