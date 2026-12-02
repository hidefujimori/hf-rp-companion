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
        detail: es ? `v${es.version}${cmpVersion(es.version, MIN_ES) < 0 ? `（${MIN_ES} 以上が必要）` : ''}` : '未インストール',
        tier: 'Tier 0',
    });
    const m = app('mc');
    rows.push({
        id: 'mc',
        name: 'Mission Control',
        status: m ? 'ok' : 'ng',
        detail: m ? `v${m.version}` : '未インストール',
        tier: 'Tier 0',
    });

    const aitk = app('aitk');
    rows.push({
        id: 'aitk',
        name: 'AI Toolkit（| ai）',
        status: aitk ? 'ok' : 'na',
        detail: aitk ? `v${aitk.version}。LLM 接続は下の「接続テスト」で確認` : '未インストール（AI 機能は無効）',
        tier: 'Tier 1',
    });
    const cc = app('cloudConnect');
    rows.push({
        id: 'cloudConnect',
        name: 'Cloud Connect（Agent Launchpad 用）',
        status: cc ? 'ok' : 'na',
        detail: cc ? `v${cc.version}（任意）` : '未インストール（任意）',
        tier: 'Tier 1（任意）',
    });

    const soar = await safe(() => restGet('v1/soar/health', { ns: MC_NS }));
    let soarStatus = 'unknown';
    let soarDetail = '判定できません（内部 API）';
    if (soar.ok && soar.value) {
        const v = soar.value;
        const paired = findBool(v, /pair/i);
        if (paired === true) {
            soarStatus = 'ok';
            soarDetail = 'ペアリング済み';
        } else if (paired === false) {
            soarStatus = 'na';
            soarDetail = '未ペアリング（SOAR 連携は無効）';
        }
    }
    rows.push({ id: 'soar', name: 'SOAR', status: soarStatus, detail: soarDetail, tier: 'Tier 2' });

    const sot = app('sot');
    let sotStatus = sot ? 'ok' : 'na';
    let sotDetail = sot ? `v${sot.version}` : '未インストール（連携は無効）';
    if (sot) {
        const kv = await safe(() =>
            restGet('storage/collections/data/jev_triage_latest', {
                ns: { owner: 'nobody', app: APPS.sot },
                params: { limit: 1 },
            })
        );
        if (!kv.ok) {
            sotStatus = 'warn';
            sotDetail += `。jev_triage_latest を参照できません（${kv.error}）`;
        } else sotDetail += '。jev_triage_latest 参照可';
    }
    rows.push({ id: 'sot', name: 'second_opinion_triage', status: sotStatus, detail: sotDetail, tier: '連携' });

    const tier = !es || !m ? 'ES 未検出' : soarStatus === 'ok' ? 'Tier 2' : aitk ? 'Tier 1' : 'Tier 0';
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
        name: 'ユーザー',
        status: ctx.ok ? 'ok' : 'ng',
        detail: ctx.ok ? `${c.username}（${(c.roles || []).join(', ')}）` : ctx.error,
    });

    const countRow = async (id, name, spl, emptyMsg) => {
        const r = await safe(() => oneshot(spl, { earliest: '-30d' }));
        if (!r.ok) return { id, name, status: 'ng', detail: r.error };
        const n = Number((r.value.rows[0] || {}).count || 0);
        return { id, name, status: n > 0 ? 'ok' : 'warn', detail: n > 0 ? `過去30日 ${n} 件` : emptyMsg };
    };
    rows.push(
        await countRow(
            'mc_history',
            'index=mc_history の検索',
            '`rpc_history_index` | stats count',
            '0 件。権限（インデックスの検索許可）か、対象期間の更新がないかを確認してください'
        )
    );
    rows.push(
        await countRow(
            'mc_investigations',
            'index=mc_investigations の検索',
            '`rpc_investigations_index` | stats count',
            '0 件。権限（インデックスの検索許可）を確認してください'
        )
    );
    rows.push(
        await countRow(
            'macro',
            'マクロ rpc_task_events',
            '`rpc_task_events` | stats count',
            '0 件。対象期間にタスク更新がない場合は正常です'
        )
    );

    const api = await safe(() => mc.responsePlans({ limit: 1 }));
    rows.push({
        id: 'api',
        name: 'Mission Control 公開 API',
        status: api.ok ? 'ok' : 'ng',
        detail: api.ok ? `Response Plan テンプレート ${api.value.total ?? '?'} 件` : api.error,
    });

    const soarRun = await safe(() => restGet('v1/soar/build_action', { ns: MC_NS }));
    rows.push({
        id: 'soarRun',
        name: 'SOAR の実行（アクション・Playbook）',
        status: soarRun.ok ? 'ok' : soarRun.status === 403 ? 'warn' : 'na',
        detail: soarRun.ok
            ? '実行できます'
            : soarRun.status === 403
              ? '権限がありません（ES の SOAR 連携ロール es_soar_integration などが必要）。タスク操作・ノートは利用できます'
              : 'SOAR 未接続、または判定できません',
    });

    const kv = await safe(() => kvGet('rpc_settings', 'global'));
    rows.push({
        id: 'kv',
        name: 'App の KV Store',
        status: kv.ok ? 'ok' : 'ng',
        detail: kv.ok ? (kv.value ? '設定あり' : '未設定（既定値で動作）') : kv.error,
    });
    return { rows, roles: c.roles || [], user: c.username, capabilities: c.capabilities || [] };
}

// Runs a one-line prompt through AITK to confirm the LLM connection works.
export async function testAiConnection(connection) {
    const conn = String(connection || '').replace(/"/g, '');
    const spl = `| makeresults | ai prompt="Reply with the single word OK." ${conn ? `connection="${conn}"` : ''} | table ai_result_1`;
    const r = await oneshot(spl, { earliest: '-1m' });
    const out = (r.rows[0] || {}).ai_result_1;
    if (!out) {
        const msg = (r.messages || []).map((m) => m.text).join(' / ');
        throw new Error(msg || '応答がありません');
    }
    return String(out).slice(0, 200);
}
