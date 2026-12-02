// Run related searches and SOAR actions / playbooks from the Next Action card.
import React, { useEffect, useState } from 'react';
import Button from '@splunk/react-ui/Button';
import Message from '@splunk/react-ui/Message';
import TextArea from '@splunk/react-ui/TextArea';
import Select from '@splunk/react-ui/Select';
import { createURL } from '@splunk/splunk-utils/url';
import { oneshot } from '../../lib/api';
import { runAction, getActionRun, runPlaybook, getPlaybookRun, waitFor, resolveAction, listEsPlaybooks, automationHistory } from '../../lib/soar';
import { Card, Muted, Chip } from './ui';

const RANGES = [
    { label: '過去 24 時間', value: '-24h' },
    { label: '過去 7 日', value: '-7d' },
    { label: '過去 30 日', value: '-30d' },
    { label: '全期間', value: '0' },
];

function ResultTable({ rows }) {
    if (!rows.length) return <Muted>結果はありません。</Muted>;
    const cols = Object.keys(rows[0]).filter((c) => !c.startsWith('_') || c === '_time').slice(0, 8);
    return (
        <div style={{ overflowX: 'auto', maxHeight: 280 }}>
            <table style={{ borderCollapse: 'collapse', fontSize: 12, width: '100%' }}>
                <thead>
                    <tr>
                        {cols.map((c) => (
                            <th key={c} style={{ textAlign: 'left', padding: 4, borderBottom: '1px solid rgba(127,127,127,.4)' }}>
                                {c}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {rows.map((r, i) => (
                        // eslint-disable-next-line react/no-array-index-key
                        <tr key={i}>
                            {cols.map((c) => (
                                <td key={c} style={{ padding: 4, borderBottom: '1px solid rgba(127,127,127,.15)', whiteSpace: 'nowrap' }}>
                                    {Array.isArray(r[c]) ? r[c].join(', ') : String(r[c] ?? '')}
                                </td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

export function rowsToMarkdown(spl, rows) {
    const cols = rows.length ? Object.keys(rows[0]).filter((c) => !c.startsWith('_') || c === '_time').slice(0, 8) : [];
    const lines = ['**サーチ結果**', '', '```', spl, '```', ''];
    if (cols.length) {
        lines.push(`| ${cols.join(' | ')} |`, `| ${cols.map(() => '---').join(' | ')} |`);
        rows.slice(0, 20).forEach((r) => lines.push(`| ${cols.map((c) => String(r[c] ?? '').replace(/\|/g, '\\|')).join(' | ')} |`));
        if (rows.length > 20) lines.push('', `（ほか ${rows.length - 20} 行）`);
    } else lines.push('（結果なし）');
    return lines.join('\n');
}

export function SearchRunner({ search, onSaveNote, canWrite }) {
    const [spl, setSpl] = useState(search.spl);
    const [range, setRange] = useState('-24h');
    const [state, setState] = useState(null);
    const [open, setOpen] = useState(false);
    const unresolved = (spl.match(/\$[A-Za-z_][\w.]*\$/g) || []).length > 0;

    const run = async () => {
        setState({ running: true });
        try {
            const { rows, messages } = await oneshot(spl, { earliest: range === '0' ? '0' : range, count: 100 });
            setState({ rows, messages: messages.filter((m) => m.type === 'ERROR' || m.type === 'FATAL').map((m) => m.text) });
        } catch (e) {
            setState({ error: e.message });
        }
    };
    const saveNote = async () => {
        try {
            await onSaveNote({ title: `サーチ結果：${search.label}`.slice(0, 240), content: rowsToMarkdown(spl, state.rows) });
            setState((s) => ({ ...s, saved: true }));
        } catch (e) {
            setState((s) => ({ ...s, error: e.message }));
        }
    };

    return (
        <div style={{ margin: '4px 0' }}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 13 }}>{search.label}</strong>
                <Button appearance="subtle" label={open ? '閉じる' : '実行…'} onClick={() => setOpen(!open)} />
                <a href={createURL('/app/rp_companion/search', { q: spl.trim().startsWith('|') ? spl : `search ${spl}` })} target="_blank" rel="noopener noreferrer">
                    サーチ画面で開く
                </a>
            </div>
            {open && (
                <Card style={{ padding: 8, marginTop: 4 }}>
                    <TextArea rowsMin={2} rowsMax={8} value={spl} onChange={(e, { value }) => setSpl(value)} />
                    {unresolved && <Message type="warning">「$…$」の部分を実際の値に置き換えてから実行してください。</Message>}
                    <div style={{ display: 'flex', gap: 6, marginTop: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                        <Select value={range} onChange={(e, { value }) => setRange(value)}>
                            {RANGES.map((r) => (
                                <Select.Option key={r.value} label={r.label} value={r.value} />
                            ))}
                        </Select>
                        <Button appearance="primary" label={state && state.running ? '実行中…' : '実行'} onClick={run} disabled={(state && state.running) || unresolved} />
                        {state && state.rows && (
                            <Button appearance="secondary" label={state.saved ? 'タスクノートに保存済み' : '結果をタスクノートに保存'} onClick={saveNote} disabled={!canWrite || state.saved} />
                        )}
                        {state && state.rows && <Muted>{state.rows.length} 行</Muted>}
                    </div>
                    {state && state.error && <Message type="error">{state.error}</Message>}
                    {state && state.messages && state.messages.length > 0 && <Message type="warning">{state.messages.join(' / ')}</Message>}
                    {state && state.rows && (
                        <div style={{ marginTop: 6 }}>
                            <ResultTable rows={state.rows} />
                        </div>
                    )}
                </Card>
            )}
        </div>
    );
}

const STATUS_TONE = { success: 'done', failed: 'bad', running: 'active' };

export function ActionRunner({ inv, action, soarAvailable }) {
    const initial = JSON.stringify(action.parameters && action.parameters.length ? action.parameters : [{}], null, 2);
    const [params, setParams] = useState(initial);
    const [open, setOpen] = useState(false);
    const [confirm, setConfirm] = useState(false);
    const [state, setState] = useState(null);
    const [res, setRes] = useState(null);
    useEffect(() => {
        if (!open || res) return;
        resolveAction(action)
            .then(setRes)
            .catch((e) => setRes({ error: e.message }));
    }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

    const run = async () => {
        setConfirm(false);
        let p;
        try {
            p = JSON.parse(params);
            if (!Array.isArray(p)) p = [p];
        } catch (e) {
            setState({ error: `パラメーターの JSON が正しくありません：${e.message}` });
            return;
        }
        setState({ status: 'running', message: '実行を依頼しました…' });
        try {
            const id = await runAction(inv.investigation_guid, action, p, res);
            const s = await waitFor(getActionRun, id, (x) => setState({ id, ...x }));
            setState({ id, ...s });
        } catch (e) {
            setState({ error: e.message });
        }
    };

    return (
        <div style={{ margin: '4px 0' }}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <Chip title={action.description}>⚡ {action.name}</Chip>
                {soarAvailable && <Button appearance="subtle" label={open ? '閉じる' : '実行…'} onClick={() => setOpen(!open)} />}
                {state && state.status && <Chip tone={STATUS_TONE[state.status]}>{state.status}</Chip>}
            </div>
            {open && (
                <Card style={{ padding: 8, marginTop: 4 }}>
                    {!res && <Muted>SOAR のアプリとアセットを確認しています…</Muted>}
                    {res && res.error && <Message type="error">{res.error}（RP の設定を SOAR の構成に合わせてください）</Message>}
                    {res && !res.error && (
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12 }}>
                            <span>
                                アクション：<strong>{res.action}</strong> · アプリ：<strong>{res.app.name}</strong> · アセット：
                            </span>
                            <Select value={String(res.asset.id)} onChange={(e, { value }) => setRes({ ...res, asset: res.assets.find((a) => String(a.id) === value) })}>
                                {res.assets.map((a) => (
                                    <Select.Option key={a.id} label={a.name} value={String(a.id)} />
                                ))}
                            </Select>
                        </div>
                    )}
                    <Muted>パラメーター（JSON。Investigation の値に書き換えてから実行）{res && res.def ? `：${Object.keys(res.def.parameters).join(', ')}` : ''}</Muted>
                    <TextArea rowsMin={3} rowsMax={12} value={params} onChange={(e, { value }) => setParams(value)} />
                    <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                        {!confirm ? (
                            <Button appearance="primary" label="実行" onClick={() => setConfirm(true)} disabled={(state && state.status === 'running') || !res || !!res.error} />
                        ) : (
                            <>
                                <Button appearance="destructive" label="SOAR で実行する" onClick={run} />
                                <Button appearance="subtle" label="やめる" onClick={() => setConfirm(false)} />
                                <Muted>外部システムに作用する場合があります。</Muted>
                            </>
                        )}
                    </div>
                    {state && state.error && <Message type="error">{state.error}</Message>}
                    {state && state.message && !state.error && (
                        <Message type={state.status === 'success' ? 'success' : state.status === 'failed' ? 'error' : 'info'}>
                            {state.message}
                            {state.id ? `（action_run ${state.id}）` : ''}
                        </Message>
                    )}
                    {state &&
                        (state.appRuns || []).map((a) => (
                            <div key={a.id} style={{ fontSize: 12, marginTop: 4, whiteSpace: 'pre-wrap' }}>
                                <strong>{a.app_name}</strong> {a.status}：{String(a.message || '').slice(0, 800)}
                            </div>
                        ))}
                </Card>
            )}
        </div>
    );
}

export function PlaybookRunner({ inv, playbook, soarAvailable, onDone }) {
    const [confirm, setConfirm] = useState(false);
    const [state, setState] = useState(null);
    const label = playbook.name || playbook.playbook_name || playbook.playbook_id;

    const run = async () => {
        setConfirm(false);
        setState({ status: 'running', message: '実行を依頼しました…' });
        try {
            const id = await runPlaybook(inv.investigation_guid, playbook);
            const s = await waitFor(getPlaybookRun, id, (x) => setState({ id, ...x }));
            setState({ id, ...s });
            if (onDone) onDone();
        } catch (e) {
            setState({ error: e.message });
        }
    };

    return (
        <div style={{ margin: '4px 0' }}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <Chip title={playbook.description}>▶ {label}</Chip>
                {soarAvailable &&
                    (!confirm ? (
                        <Button appearance="subtle" label="実行…" onClick={() => setConfirm(true)} disabled={state && state.status === 'running'} />
                    ) : (
                        <>
                            <Button appearance="destructive" label="Playbook を実行する" onClick={run} />
                            <Button appearance="subtle" label="やめる" onClick={() => setConfirm(false)} />
                        </>
                    ))}
                {state && state.status && <Chip tone={STATUS_TONE[state.status]}>{state.status}</Chip>}
            </div>
            {state && state.error && <Message type="error">{state.error}</Message>}
            {state && state.message && !state.error && (
                <div style={{ fontSize: 12, marginTop: 4 }}>
                    {state.message}
                    {state.id ? `（playbook_run ${state.id}）` : ''}
                    {(state.results || []).map((r) => (
                        <div key={r.id}>
                            ・{r.name}（{r.action}）：{r.status}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

// Investigation-level automation: run any ES playbook (like ES "Run playbook") and recent history.
export function AutomationPanel({ inv, soarState, onClose }) {
    const [playbooks, setPlaybooks] = React.useState(null);
    const [sel, setSel] = React.useState('');
    const [history, setHistory] = React.useState(null);
    const [error, setError] = React.useState(null);
    const [runKey, setRunKey] = React.useState(0);

    const loadHistory = () =>
        automationHistory(inv.investigation_guid)
            .then(setHistory)
            .catch((e) => setError(e.message));
    React.useEffect(() => {
        if (soarState !== 'ok') return;
        listEsPlaybooks()
            .then((p) => {
                setPlaybooks(p);
            })
            .catch((e) => setError(e.message));
        loadHistory();
    }, [soarState]); // eslint-disable-line react-hooks/exhaustive-deps

    const pb = playbooks && playbooks.find((p) => String(p.id) === sel);
    return (
        <Card style={{ padding: 12, marginTop: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <strong>自動化（SOAR）</strong>
                <Muted>Investigation 全体に対して Playbook を実行します（ES の「Run playbook」と同じ）</Muted>
                <span style={{ flex: 1 }} />
                <Button appearance="subtle" label="閉じる" onClick={onClose} />
            </div>
            {soarState === 'unpaired' && <Message type="info">SOAR が接続されていないため使えません。</Message>}
            {soarState === 'forbidden' && <Message type="warning">SOAR を実行する権限がありません（ES の SOAR 連携ロールが必要です）。</Message>}
            {error && <Message type="error">{error}</Message>}
            {soarState === 'ok' && (
                <>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 8 }}>
                        {!playbooks && <Muted>Playbook を読み込んでいます…</Muted>}
                        {playbooks && playbooks.length === 0 && <Muted>ES 用（type: es）の Playbook がありません。</Muted>}
                        {playbooks && playbooks.length > 0 && (
                            <Select value={sel} onChange={(e, { value }) => { setSel(value); setRunKey((k) => k + 1); }}>
                                <Select.Option label="（Playbook を選択）" value="" />
                                {playbooks.map((p) => (
                                    <Select.Option key={p.id} label={`${p.repo}/${p.name}`} value={String(p.id)} />
                                ))}
                            </Select>
                        )}
                    </div>
                    {pb && (
                        <div style={{ marginTop: 6 }}>
                            {pb.description && <Muted>{pb.description}</Muted>}
                            <PlaybookRunner key={`${pb.id}:${runKey}`} inv={inv} playbook={pb} soarAvailable onDone={loadHistory} />
                        </div>
                    )}
                    <div style={{ marginTop: 10 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <strong style={{ fontSize: 13 }}>実行履歴</strong>
                            <Button appearance="subtle" label="更新" onClick={loadHistory} />
                        </div>
                        {!history && <Muted>読み込み中…</Muted>}
                        {history && history.length === 0 && <Muted>まだありません。</Muted>}
                        {history &&
                            history.slice(0, 10).map((h) => (
                                <div key={`${h.modal_name}:${h.id}`} style={{ fontSize: 12, padding: '3px 0', borderTop: '1px solid rgba(127,127,127,.2)' }}>
                                    <Chip tone={STATUS_TONE[h.status]}>{h.status}</Chip> {h.data_type === 'playbook' ? '▶' : '⚡'} {h.name} <Muted>
                                        {h.owner_name} · {new Date(h.created_at).toLocaleString('ja-JP')}
                                    </Muted>
                                </div>
                            ))}
                    </div>
                </>
            )}
        </Card>
    );
}
