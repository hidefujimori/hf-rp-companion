import { loadTriage } from '../../lib/context';
import { appSettings } from '../../lib/ai';
import { translateTexts, planTexts, needsTranslation } from '../../lib/translate';
import Switch from '@splunk/react-ui/Switch';
import { tx, DATE_LOCALE, ensureLocale } from '../../lib/i18n';
import { LangBar } from '../../components/LangSwitch';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import layout from '@splunk/react-page';
import styled from 'styled-components';
import { variables } from '@splunk/themes';
import Heading from '@splunk/react-ui/Heading';
import Message from '@splunk/react-ui/Message';
import Text from '@splunk/react-ui/Text';
import Button from '@splunk/react-ui/Button';
import Select from '@splunk/react-ui/Select';
import Table from '@splunk/react-ui/Table';
import WaitSpinner from '@splunk/react-ui/WaitSpinner';
import { mc, currentUser, restGet } from '../../lib/api';
import {
    buildPlan,
    pickNextTask,
    loadTaskMeta,
    loadPlanMeta,
    loadRecords,
    saveRecord,
    loadPrefs,
    savePrefs,
    fmtTime,
    normalizeRp,
    decodeText,
} from '../../lib/model';
import StatusPane from './StatusPane';
import WorkPane from './WorkPane';
import { Chip, Muted, ProgressBar } from './ui';
import FlowPanel from '../../components/FlowPanel';
import RpTabs, { summarizePlans } from '../../components/RpTabs';
import { AutomationPanel } from './RunPanels';
import { getTask, startTask, endTask, reopenTask, setOwner, addTaskNote, listTaskNotes, probeTaskApi, explainError } from '../../lib/esWrite';

const POLL_MS = 30000;
const RP_ADMIN_ROLES = ['admin', 'sc_admin', 'rpc_rp_admin', 'rpc_admin'];

// Full flow shown in place of the panes, inside the Splunk content area (so the Splunk bar and
// side navigation stay visible and nothing is covered).
const FlowView = styled.div`
    margin-top: 12px;
    padding-top: 8px;
    border-top: 2px solid #2f7fd1;
    background: ${variables.backgroundColorPage};
`;

const Page = styled.div`
    padding: 12px 20px 48px;
    max-width: 1600px;
    width: 100%;
    box-sizing: border-box;
    min-width: 0;
    overflow-x: hidden;
    /* keep wide content (timeline, flow) from widening the Splunk layout */
    contain: inline-size;
`;

const setQuery = (params) => {
    const u = new URL(window.location.href);
    ['investigation', 'finding'].forEach((k) => u.searchParams.delete(k));
    Object.entries(params).forEach(([k, v]) => v && u.searchParams.set(k, v));
    window.history.pushState(null, '', u);
};

/* ---------------- My investigations (entry point when no ID is given) ---------------- */
// Filters are remembered in this browser.
const LIST_FILTER_KEY = 'rpc_list_filters';
const LIST_DEFAULTS = { owner: 'mine', state: 'open', rp: 'any', urgency: 'any', q: '' };
const loadFilters = () => {
    try {
        return { ...LIST_DEFAULTS, ...JSON.parse(window.localStorage.getItem(LIST_FILTER_KEY) || '{}'), q: '' };
    } catch (e) {
        return { ...LIST_DEFAULTS };
    }
};
const isClosed = (r) => /closed|resolved/i.test(String(r.status_name || '')) || String(r.status) === '5';
const URGENCIES = ['critical', 'high', 'medium', 'low', 'informational'];

function InvestigationList({ onOpen }) {
    const [all, setAll] = useState(null);
    const [f, setF] = useState(loadFilters);
    const [error, setError] = useState(null);
    const [id, setId] = useState('');
    const mine = f.owner === 'mine';
    const setFilter = (k) => (e, { value }) =>
        setF((cur) => {
            const n = { ...cur, [k]: value };
            try {
                const { q, ...keep } = n; // eslint-disable-line no-unused-vars
                window.localStorage.setItem(LIST_FILTER_KEY, JSON.stringify(keep));
            } catch (err) {
                // storage unavailable: keep for this page only
            }
            return n;
        });
    useEffect(() => {
        setAll(null);
        // The API returns at most 100 per request: read up to two pages (latest 200).
        const base = { limit: 100, sort: 'update_time:desc', ...(mine ? { owner: currentUser } : {}) };
        const items = (r) => (Array.isArray(r) ? r : (r && r.items) || []);
        mc.investigations(base)
            .then(async (r) => {
                let list = items(r);
                if (list.length === 100) {
                    const more = await mc.investigations({ ...base, offset: 100 }).catch(() => null);
                    const seen = new Set(list.map((x) => x.investigation_guid));
                    if (more) list = list.concat(items(more).filter((x) => !seen.has(x.investigation_guid)));
                }
                setAll(list.filter((x) => x.is_investigation !== false));
            })
            .catch((e) => setError(e.message));
    }, [mine]);
    const rows = useMemo(() => {
        if (!all) return null;
        const q = f.q.trim().toLowerCase();
        return all.filter((r) => {
            if (f.state === 'open' && isClosed(r)) return false;
            if (f.state === 'closed' && !isClosed(r)) return false;
            const hasRp = (r.response_plans || []).length > 0;
            if (f.rp === 'applied' && !hasRp) return false;
            if (f.rp === 'none' && hasRp) return false;
            if (f.urgency !== 'any' && String(r.urgency || '').toLowerCase() !== f.urgency) return false;
            if (q && !`${r.investigation_id} ${r.name}`.toLowerCase().includes(q)) return false;
            return true;
        });
    }, [all, f]);

    return (
        <div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', margin: '8px 0 12px' }}>
                <Select value={f.owner} onChange={setFilter('owner')} aria-label={tx('担当')}>
                    <Select.Option label={tx('自分の担当')} value="mine" />
                    <Select.Option label={tx('全員（最新 200 件）')} value="all" />
                </Select>
                <Select value={f.state} onChange={setFilter('state')} aria-label={tx('状態')}>
                    <Select.Option label={tx('未クローズ')} value="open" />
                    <Select.Option label={tx('クローズ済み')} value="closed" />
                    <Select.Option label={tx('すべての状態')} value="all" />
                </Select>
                <Select value={f.rp} onChange={setFilter('rp')} aria-label="Response Plan">
                    <Select.Option label={tx('RP：すべて')} value="any" />
                    <Select.Option label={tx('RP 適用済み')} value="applied" />
                    <Select.Option label={tx('RP 未適用')} value="none" />
                </Select>
                <Select value={f.urgency} onChange={setFilter('urgency')} aria-label="Urgency">
                    <Select.Option label={tx('Urgency：すべて')} value="any" />
                    {URGENCIES.map((u) => (
                        <Select.Option key={u} label={u} value={u} />
                    ))}
                </Select>
                <div style={{ width: 200 }}>
                    <Text value={f.q} placeholder={tx('ID・名前で絞り込み')} onChange={setFilter('q')} />
                </div>
                {rows && all && <Muted>{tx('{0} / {1} 件', [rows.length, all.length])}</Muted>}
                <span style={{ flex: 1 }} />
                <div style={{ width: 220 }}>
                    <Text value={id} placeholder={tx('ES-00006 で直接開く')} onChange={(e, { value }) => setId(value)} />
                </div>
                <Button appearance="primary" label={tx('開く')} onClick={() => id.trim() && onOpen(id.trim())} />
            </div>
            {error && <Message type="error">{error}</Message>}
            {!rows && !error && <WaitSpinner size="medium" />}
            {rows && rows.length === 0 && <Message type="info">{tx('該当する Investigation はありません。')}</Message>}
            {rows && rows.length > 0 && (
                <Table stripeRows>
                    <Table.Head>
                        <Table.HeadCell>ID</Table.HeadCell>
                        <Table.HeadCell>{tx('名前')}</Table.HeadCell>
                        <Table.HeadCell>Urgency</Table.HeadCell>
                        <Table.HeadCell>{tx('状態')}</Table.HeadCell>
                        <Table.HeadCell>{tx('担当')}</Table.HeadCell>
                        <Table.HeadCell>Response Plan</Table.HeadCell>
                        <Table.HeadCell>{tx('更新')}</Table.HeadCell>
                    </Table.Head>
                    <Table.Body>
                        {rows.map((r) => {
                            const rps = r.response_plans || [];
                            const tasks = rps.flatMap((p) => (p.phases || []).flatMap((ph) => ph.tasks || []));
                            const done = tasks.filter((t) => t.status === 'Ended').length;
                            return (
                                <Table.Row key={r.investigation_guid} onClick={() => onOpen(r.investigation_id || r.investigation_guid)}>
                                    <Table.Cell>{r.investigation_id}</Table.Cell>
                                    <Table.Cell>{r.name}</Table.Cell>
                                    <Table.Cell>{r.urgency}</Table.Cell>
                                    <Table.Cell>{r.status_name || r.status}</Table.Cell>
                                    <Table.Cell>{r.owner}</Table.Cell>
                                    <Table.Cell>
                                        {rps.length === 0 ? (
                                            <Chip tone="warn">{tx('未適用')}</Chip>
                                        ) : (
                                            <div style={{ minWidth: 160 }}>
                                                <Muted>
                                                    {rps.map((p) => decodeText(p.name)).join(', ')} · {done}/{tasks.length}
                                                </Muted>
                                                <ProgressBar done={done} total={tasks.length} height={4} />
                                            </div>
                                        )}
                                    </Table.Cell>
                                    <Table.Cell>{fmtTime(r.update_time)}</Table.Cell>
                                </Table.Row>
                            );
                        })}
                    </Table.Body>
                </Table>
            )}
        </div>
    );
}

/* ---------------- One investigation ---------------- */
function useTierChips() {
    const [t, setT] = useState(null);
    useEffect(() => {
        Promise.all([
            restGet('apps/local/Splunk_ML_Toolkit').then(() => true).catch(() => false),
            restGet('v1/soar/health', { ns: { owner: 'nobody', app: 'missioncontrol' } })
                .then((v) => /"[^"]*pair[^"]*"\s*:\s*true/i.test(JSON.stringify(v)))
                .catch(() => false),
            // Whether this user may run SOAR actions/playbooks (403 without the ES SOAR capabilities).
            restGet('v1/soar/build_action', { ns: { owner: 'nobody', app: 'missioncontrol' } })
                .then(() => true)
                .catch((e) => (e.status === 403 ? false : null)),
            // `| ai` needs AI Toolkit's capability apply_ai_commander_command.
            restGet('authentication/current-context')
                .then((v) => ((v.entry[0].content.capabilities || []).includes('apply_ai_commander_command')))
                .catch(() => null),
        ]).then(([ai, soar, soarRun, aiCap]) => setT({ ai, soar, soarRun, aiRun: ai && aiCap !== false, aiNoPerm: ai && aiCap === false }));
    }, []);
    return t;
}

// Header control: translate the plan's text into the UI language, or show the original.
function TranslateControl({ state, shown, hasMap, always, onTranslate, onOriginal, onAlways }) {
    if (state.phase === 'loading') {
        return (
            <Muted>
                <WaitSpinner /> {tx('翻訳中 {0}/{1}', [state.done || 0, state.total || 0])}
            </Muted>
        );
    }
    return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            {shown ? (
                <Button appearance="secondary" label={tx('原文を表示')} onClick={onOriginal} />
            ) : (
                <Button appearance="secondary" label={hasMap ? tx('翻訳を表示') : tx('翻訳')} onClick={onTranslate} />
            )}
            <Switch value="always" selected={always} onClick={() => onAlways(!always)} appearance="toggle" size="small">
                {tx('常に翻訳')}
            </Switch>
            {state.phase === 'error' && <span style={{ color: '#c62828' }}>{tx('翻訳できませんでした：{0}', [state.error])}</span>}
        </span>
    );
}

function Investigation({ idOrGuid, prefs, onPrefs, roles, onBack }) {
    const [inv, setInv] = useState(null);
    const [error, setError] = useState(null);
    const [meta, setMeta] = useState({});
    const [planMeta, setPlanMeta] = useState(null);
    const [history, setHistory] = useState(null);
    const [records, setRecords] = useState({});
    const [rpIndex, setRpIndex] = useState(0);
    const [selectedPhaseId, setSelectedPhaseId] = useState(undefined);
    const [selectedTaskId, setSelectedTaskId] = useState(null);
    const [updatedAt, setUpdatedAt] = useState(null);
    const [flowOpen, setFlowOpen] = useState(false);
    const [canWrite, setCanWrite] = useState(null);
    const [autoOpen, setAutoOpen] = useState(false);
    const [taskNotes, setTaskNotes] = useState({ taskId: null, items: null });
    useEffect(() => {
        if (!flowOpen) return undefined;
        const onKey = (e) => e.key === 'Escape' && setFlowOpen(false);
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [flowOpen]);
    const tiers = useTierChips();
    // true | false (AI Toolkit missing) | 'noperm' (no permission to run | ai) | null (checking)
    const aiEnabled = tiers ? (tiers.aiNoPerm ? 'noperm' : !!tiers.aiRun) : null;
    // second_opinion_triage results for this investigation's findings ([] when absent).
    const [triage, setTriage] = useState([]);
    const invGuid = inv && inv.investigation_guid;
    useEffect(() => {
        if (!invGuid) return;
        loadTriage(invGuid).then(setTriage).catch(() => setTriage([]));
    }, [invGuid]);
    // ES notes on the investigation (Notes tab in ES), including task notes; newest first.
    const [invNotes, setInvNotes] = useState(null);
    const reloadNotes = useCallback(() => {
        if (!invGuid) return;
        mc.notes(invGuid)
            .then((r) => setInvNotes((r && r.items) || []))
            .catch(() => setInvNotes([]));
    }, [invGuid]);
    useEffect(() => {
        reloadNotes();
    }, [reloadNotes, updatedAt && Math.floor(updatedAt.getTime() / 120000)]); // eslint-disable-line react-hooks/exhaustive-deps
    const templateRef = useRef(null);

    const refresh = useCallback(async () => {
        try {
            const r = await mc.investigation(idOrGuid);
            if (!r) throw new Error(tx('{0} が見つかりません', [idOrGuid]));
            setInv(r);
            setError(null);
            setUpdatedAt(new Date());
            const h = await mc.history(r.investigation_guid, { limit: 200 }).catch(() => ({ items: [] }));
            setHistory([...(h.items || [])].sort((a, b) => a._time - b._time));
            setRecords(await loadRecords(r.investigation_guid));
        } catch (e) {
            setError(e.message);
        }
    }, [idOrGuid]);

    useEffect(() => {
        refresh();
        const t = setInterval(() => document.visibilityState === 'visible' && refresh(), POLL_MS);
        return () => clearInterval(t);
    }, [refresh]);

    const rawRp = inv && (inv.response_plans || [])[rpIndex];
    const rp = useMemo(() => normalizeRp(rawRp), [rawRp]);
    // All plans of the investigation (several can be applied): progress per plan and in total.
    const rpSummaries = useMemo(() => summarizePlans(inv && inv.response_plans, decodeText), [inv]);
    const allPlans = useMemo(() => (inv ? (inv.response_plans || []).map(normalizeRp) : []), [inv]);
    const selectRp = (i) => {
        setRpIndex(i);
        setSelectedTaskId(null);
        setSelectedPhaseId(undefined);
    };
    const templateId = rp && rp.template_id;
    useEffect(() => {
        if (!templateId || templateRef.current === templateId) return;
        templateRef.current = templateId;
        loadTaskMeta(templateId).then(setMeta);
        loadPlanMeta(templateId).then(setPlanMeta);
    }, [templateId]);

    // Translation of ES text into the UI language (button, or always per user/app setting).
    const [trMode, setTrMode] = useState(null);
    useEffect(() => {
        if (prefs && prefs.translate_mode) setTrMode(prefs.translate_mode);
        else appSettings().then((s) => setTrMode(s.translate_default || 'button'));
    }, [prefs && prefs.translate_mode]); // eslint-disable-line react-hooks/exhaustive-deps
    const [trMap, setTrMap] = useState(null);
    const [trShow, setTrShow] = useState(false);
    const [trState, setTrState] = useState({ phase: 'idle' });
    const trTexts = useMemo(() => (rp ? planTexts(rp).filter(needsTranslation) : []), [rp]);
    const trKey = rp ? `${rp.template_id}:${rp.version}:${trTexts.length}` : '';
    const runTranslate = useCallback(() => {
        if (!rp) return;
        setTrState({ phase: 'loading', done: 0, total: trTexts.length });
        translateTexts(planTexts(rp), {
            scope: { investigation_guid: inv.investigation_guid },
            onProgress: (done, total) => setTrState({ phase: 'loading', done, total }),
        })
            .then((m) => {
                setTrMap(m);
                setTrShow(true);
                setTrState({ phase: 'done' });
            })
            .catch((e) => setTrState({ phase: 'error', error: e.message || String(e) }));
    }, [trKey]); // eslint-disable-line react-hooks/exhaustive-deps
    const trAuto = useRef('');
    useEffect(() => {
        if (trMode === 'always' && tiers && tiers.aiRun && trTexts.length && trAuto.current !== trKey) {
            trAuto.current = trKey;
            runTranslate();
        }
    }, [trMode, tiers, trKey]); // eslint-disable-line react-hooks/exhaustive-deps
    const setAlways = (on) => onPrefs({ ...prefs, translate_mode: on ? 'always' : 'button' });

    const plan = useMemo(() => (inv && rp ? buildPlan(inv, rp, meta, trShow ? trMap : null) : null), [inv, rp, meta, trShow, trMap]);
    const probeKey = plan && plan.tasks[0] ? `${inv.investigation_guid}:${plan.rp.id}` : null;
    useEffect(() => {
        if (!probeKey) return;
        const t = plan.tasks[0];
        probeTaskApi({ guid: inv.investigation_guid, rpId: plan.rp.id, phaseId: t.phaseId, taskId: t.id }).then(setCanWrite);
    }, [probeKey]); // eslint-disable-line react-hooks/exhaustive-deps

    // Task notes are not included in the investigation payload: read them per task (public API).
    const curTask = plan ? plan.tasks.find((t) => t.id === selectedTaskId) || pickNextTask(plan) : null;
    const notesKey = curTask ? `${inv.investigation_guid}:${plan.rp.id}:${curTask.id}:${updatedAt ? updatedAt.getTime() : 0}` : null;
    useEffect(() => {
        if (!notesKey) return;
        const ref = { guid: inv.investigation_guid, rpId: plan.rp.id, phaseId: curTask.phaseId, taskId: curTask.id };
        let alive = true;
        listTaskNotes(ref)
            .then((items) => alive && setTaskNotes({ taskId: curTask.id, items }))
            .catch(() => alive && setTaskNotes({ taskId: curTask.id, items: [] }));
        return () => {
            alive = false;
        };
    }, [notesKey]); // eslint-disable-line react-hooks/exhaustive-deps
    const next = plan ? pickNextTask(plan) : null;
    const task = plan ? plan.tasks.find((t) => t.id === selectedTaskId) || next : null;
    const phaseId = selectedPhaseId === undefined ? plan && plan.currentPhaseId : selectedPhaseId;

    if (error && !inv) return <Message type="error">{error}</Message>;
    if (!inv) return <WaitSpinner size="medium" />;

    const record = task ? records[task.id] : null;
    const taskRef = task && plan ? { guid: inv.investigation_guid, rpId: plan.rp.id, phaseId: task.phaseId, taskId: task.id } : null;

    const onTaskAction = async (action, extra) => {
        // Conflict check: someone may have changed the task since this screen was refreshed.
        const latest = await getTask(taskRef).catch(() => null);
        if (latest && (latest.status !== task.status || (latest.owner || '') !== (task.owner || ''))) {
            await refresh();
            throw new Error(tx('他のユーザーがこのタスクを更新しました（現在：{0}{1}）。最新の状態を確認してから、もう一度操作してください。', [latest.status, latest.owner ? ` / ${latest.owner}` : '']));
        }
        try {
            if (action === 'start') await startTask(taskRef);
            else if (action === 'end') await endTask(taskRef);
            else if (action === 'reopen') await reopenTask(taskRef);
            else if (action === 'owner') await setOwner(taskRef, extra);
        } catch (e) {
            throw new Error(explainError(e));
        } finally {
            await refresh();
        }
    };
    const onSaveRecordToES = async (data, note) => {
        const created = await addTaskNote(taskRef, note).catch((e) => {
            throw new Error(explainError(e));
        });
        const saved = await saveRecord(inv.investigation_guid, rp.id, task.id, {
            ...(record || {}),
            ...data,
            es_sync: { status: 'synced', note_id: created && created.id, synced_at: Math.floor(Date.now() / 1000) },
        });
        setRecords((m) => ({ ...m, [task.id]: saved }));
        await refresh();
    };
    const canEditMeta = roles.some((r) => RP_ADMIN_ROLES.includes(r));

    const onSaveRecord = async (data) => {
        const saved = await saveRecord(inv.investigation_guid, rp.id, task.id, { ...(record || {}), ...data });
        setRecords((m) => ({ ...m, [task.id]: saved }));
    };
    const onToggleCriteria = async (cid) => {
        const cur = new Set((record && record.criteria_checked) || []);
        if (cur.has(cid)) cur.delete(cid);
        else cur.add(cid);
        await onSaveRecord({ criteria_checked: [...cur] });
    };
    // Selecting a phase card also switches the work pane to that phase's first open task.
    const selectPhase = (phaseId) => {
        setSelectedPhaseId(phaseId);
        if (!phaseId) return;
        const ph = plan.phases.find((p) => p.id === phaseId);
        if (!ph || !ph.tasks.length) return;
        const pick = (next && next.phaseId === phaseId && next) || ph.tasks.find((t) => t.status === 'Started') || ph.tasks.find((t) => t.status !== 'Ended') || ph.tasks[0];
        setSelectedTaskId(pick.id);
    };
    const backToNext = () => {
        setSelectedTaskId(null);
        setSelectedPhaseId(undefined);
    };
    const selectTask = (id) => {
        setSelectedTaskId(id);
        const t = plan.tasks.find((x) => x.id === id);
        if (t) setSelectedPhaseId(t.phaseId);
    };
    const move = (d) => {
        const i = plan.tasks.findIndex((t) => t.id === task.id);
        const t = plan.tasks[i + d];
        if (t) {
            setSelectedTaskId(t.id);
            setSelectedPhaseId(t.phaseId);
        }
    };

    return (
        <div>
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <Button appearance="subtle" label={tx('← 一覧')} onClick={onBack} />
                <Heading level={1} style={{ margin: 0, fontSize: 20 }}>
                    {inv.investigation_id}{tx('：')}{inv.name}
                </Heading>
                <Chip>Urgency {inv.urgency}</Chip>
                <Chip>{inv.status_name || inv.status}</Chip>
                <Chip>{inv.disposition_name || inv.disposition}</Chip>
                <Muted>{tx('担当')} {inv.owner || '—'}</Muted>
                <span style={{ flex: 1 }} />
                <Chip tone="done">Core</Chip>
                <Chip tone={tiers && tiers.aiRun ? 'done' : undefined}>AI{tiers && !tiers.ai ? tx('（なし）') : tiers && tiers.aiNoPerm ? tx('（権限なし）') : ''}</Chip>
                <Chip tone={tiers && tiers.soar ? 'done' : undefined}>SOAR{tiers && !tiers.soar ? tx('（なし）') : ''}</Chip>
                {tiers && tiers.aiRun && trMode !== 'off' && trTexts.length > 0 && (
                    <TranslateControl
                        state={trState}
                        shown={trShow}
                        hasMap={!!trMap}
                        always={trMode === 'always'}
                        onTranslate={() => (trMap ? setTrShow(true) : runTranslate())}
                        onOriginal={() => setTrShow(false)}
                        onAlways={setAlways}
                    />
                )}
                <Muted>{updatedAt ? tx('更新 {0}', [updatedAt.toLocaleTimeString(DATE_LOCALE)]) : ''}</Muted>
                <Button appearance="subtle" label={tx('再読み込み')} onClick={refresh} />
                {tiers && tiers.soar && <Button appearance="secondary" label={tx('Playbook を実行…')} onClick={() => setAutoOpen(!autoOpen)} />}
            </div>
            {autoOpen && (
                <AutomationPanel
                    inv={inv}
                    soarState={!tiers || !tiers.soar ? 'unpaired' : tiers.soarRun === false ? 'forbidden' : 'ok'}
                    onClose={() => setAutoOpen(false)}
                />
            )}
            {error && <Message type="warning">{tx('最新の状態を取得できませんでした：')}{error}</Message>}

            {!rp && (
                <Message type="info">
                    {tx('この Investigation には Response Plan が適用されていません。ES の Investigation 画面で RP を適用してください。')}
                </Message>
            )}
            {plan && !flowOpen && (
                <>
                    <div style={{ marginTop: 12 }}>
                        <StatusPane
                            onOpenFlow={() => {
                                setFlowOpen(true);
                                window.scrollTo(0, 0);
                            }}
                            inv={inv}
                            plan={plan}
                            planMeta={planMeta}
                            history={history}
                            prefs={prefs}
                            onPrefs={onPrefs}
                            selectedPhaseId={phaseId}
                            onSelectPhase={selectPhase}
                            selectedTaskId={task && task.id}
                            onSelectTask={selectTask}
                            triage={triage}
                            aiEnabled={aiEnabled}
                            records={records}
                            rpSummaries={rpSummaries}
                            rpIndex={rpIndex}
                            onSelectRp={selectRp}
                            invNotes={invNotes}
                            onNotesChanged={reloadNotes}
                        />
                    </div>
                    <WorkPane
                        inv={inv}
                        plan={plan}
                        task={task}
                        isNext={!!(next && task && next.id === task.id)}
                        nextTask={next}
                        currentPhase={plan.phases.find((p) => p.id === plan.currentPhaseId)}
                        onBackToNext={backToNext}
                        onPrev={() => move(-1)}
                        onNext={() => move(1)}
                        record={record}
                        onSaveRecord={onSaveRecord}
                        onToggleCriteria={onToggleCriteria}
                        canWrite={canWrite}
                        onTaskAction={onTaskAction}
                        onSaveRecordToES={onSaveRecordToES}
                        notes={task && taskNotes.taskId === task.id ? taskNotes.items : null}
                        soarAvailable={tiers ? (!tiers.soar ? 'unpaired' : tiers.soarRun === false ? 'forbidden' : 'ok') : 'unpaired'}
                        onSaveNote={async (note) => {
                            await addTaskNote(taskRef, note).catch((e) => {
                                throw new Error(explainError(e));
                            });
                            await refresh();
                        }}
                        canEditMeta={canEditMeta}
                        onMetaSaved={(taskId, m) => setMeta((x) => ({ ...x, [taskId]: m }))}
                        prefs={prefs}
                        onPrefs={onPrefs}
                        triage={triage}
                        aiEnabled={aiEnabled}
                        onSelectTask={selectTask}
                        allPlans={allPlans}
                        rpIndex={rpIndex}
                        onSelectAnyTask={(i, id) => {
                            setRpIndex(i);
                            setSelectedTaskId(id);
                            setSelectedPhaseId(undefined);
                        }}
                    />
                </>
            )}
            {flowOpen && plan && (
                <FlowView role="region" aria-label={tx('全体フロー図')}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}>
                        <Button appearance="primary" label={tx('← ワークスペースに戻る')} onClick={() => setFlowOpen(false)} />
                        <Heading level={2} style={{ margin: 0 }}>
                            {tx('全体フロー図：')}{plan.rp.name}
                        </Heading>
                        <Muted>
                            {inv.investigation_id} · {plan.done}/{plan.total} {tx('完了 · タスクをクリックすると詳細、戻ると選択したタスクが作業ペインに表示されます（Esc で戻る）')}
                        </Muted>
                        <span style={{ flex: 1 }} />
                        <Button
                            appearance="subtle"
                            label={tx('別ページで開く')}
                            to={`flow?investigation=${encodeURIComponent(inv.investigation_id || inv.investigation_guid)}&rp=${rpIndex}`}
                            openInNewContext
                        />
                    </div>
                    <RpTabs plans={rpSummaries} selected={rpIndex} onSelect={selectRp} />
                    <FlowPanel plan={plan} metaByTask={meta} statusMode initialTaskId={task && task.id} onSelectTask={selectTask} />
                </FlowView>
            )}
        </div>
    );
}

/* ---------------- Page ---------------- */
function WorkspacePage() {
    const read = () => {
        const q = new URLSearchParams(window.location.search);
        return { investigation: q.get('investigation'), finding: q.get('finding') };
    };
    const [route, setRoute] = useState(read);
    const [prefs, setPrefs] = useState(null);
    const [roles, setRoles] = useState([]);
    const [resolveMsg, setResolveMsg] = useState(null);
    const [candidates, setCandidates] = useState(null);

    useEffect(() => {
        loadPrefs().then(setPrefs);
        restGet('authentication/current-context')
            .then((r) => setRoles(r.entry[0].content.roles || []))
            .catch(() => {});
        const onPop = () => setRoute(read());
        window.addEventListener('popstate', onPop);
        return () => window.removeEventListener('popstate', onPop);
    }, []);

    const open = (id) => {
        setQuery({ investigation: id });
        setCandidates(null);
        setResolveMsg(null);
        setRoute({ investigation: id });
    };
    const back = () => {
        setQuery({});
        setRoute({});
    };
    const onPrefs = (p) => {
        setPrefs(p);
        savePrefs(p);
    };

    // Opened from the ES analyst queue: ?finding=<event_id> -> parent investigation(s).
    useEffect(() => {
        if (!route.finding || route.investigation) return;
        setResolveMsg({ type: 'info', text: tx('ファインディングが含まれる Investigation を確認しています…') });
        mc.finding(route.finding)
            .then(async (f) => {
                const raw = f && f.parent_incidents;
                const parents = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter(Boolean);
                if (parents.length === 1) {
                    const i = await mc.investigation(parents[0]).catch(() => null);
                    open((i && i.investigation_id) || parents[0]);
                } else if (parents.length > 1) {
                    setResolveMsg(null);
                    setCandidates(await Promise.all(parents.map((g) => mc.investigation(g).catch(() => ({ investigation_guid: g })))));
                } else {
                    setResolveMsg({ type: 'warning', text: tx('このファインディングはまだ Investigation に含まれていません。ES で Investigation を作成してから開いてください。') });
                }
            })
            .catch((e) => setResolveMsg({ type: 'error', text: tx('ファインディングを取得できません：{0}', [e.message]) }));
    }, [route.finding]); // eslint-disable-line react-hooks/exhaustive-deps

    if (!prefs) return <WaitSpinner size="medium" />;

    return (
        <Page>
            <LangBar />
            {route.investigation ? (
                <Investigation key={route.investigation} idOrGuid={route.investigation} prefs={prefs} onPrefs={onPrefs} roles={roles} onBack={back} />
            ) : (
                <>
                    <Heading level={1} style={{ marginTop: 0 }}>
                        {tx('ワークスペース')}
                    </Heading>
                    {resolveMsg && <Message type={resolveMsg.type}>{resolveMsg.text}</Message>}
                    {candidates && (
                        <div style={{ margin: '8px 0 16px' }}>
                            <Muted>{tx('このファインディングは複数の Investigation に含まれています。開く Investigation を選んでください。')}</Muted>
                            <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
                                {candidates.map((c) => (
                                    <Button
                                        key={c.investigation_guid}
                                        label={`${c.investigation_id || c.investigation_guid}${c.name ? `${tx('：')}${c.name}` : ''}`}
                                        onClick={() => open(c.investigation_id || c.investigation_guid)}
                                    />
                                ))}
                            </div>
                        </div>
                    )}
                    <InvestigationList onOpen={open} />
                </>
            )}
        </Page>
    );
}

if (ensureLocale()) layout(<WorkspacePage />, { pageTitle: tx('RP Companion - ワークスペース'), navLayout: 'auto' });
