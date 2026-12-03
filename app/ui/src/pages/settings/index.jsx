import { tx, ensureLocale } from '../../lib/i18n';
import { LangBar } from '../../components/LangSwitch';
import React, { useCallback, useEffect, useState } from 'react';
import layout from '@splunk/react-page';
import styled from 'styled-components';
import Heading from '@splunk/react-ui/Heading';
import Table from '@splunk/react-ui/Table';
import Button from '@splunk/react-ui/Button';
import Message from '@splunk/react-ui/Message';
import ControlGroup from '@splunk/react-ui/ControlGroup';
import NumberInput from '@splunk/react-ui/Number';
import Text from '@splunk/react-ui/Text';
import Select from '@splunk/react-ui/Select';
import WaitSpinner from '@splunk/react-ui/WaitSpinner';
import P from '@splunk/react-ui/Paragraph';
import { detectEnvironment, checkPermissions, testAiConnection, listAiConnections } from '../../lib/tiers';
import { kvGet, kvUpsert, currentUser } from '../../lib/api';

const DEFAULTS = {
    stall_multiplier: 2,
    pending_stall_minutes: 240,
    op_lint_min_samples: 10,
    ai_connection: '',
    translate_default: 'button',
};
const ADMIN_ROLES = ['admin', 'sc_admin', 'rpc_admin'];

const Page = styled.div`
    max-width: 1100px;
    padding: 16px 24px 48px;
`;
const Section = styled.section`
    margin-top: 24px;
`;
const Row = styled.div`
    display: flex;
    gap: 12px;
    align-items: center;
    margin: 8px 0;
`;
const Badge = styled.span`
    display: inline-block;
    min-width: 64px;
    text-align: center;
    padding: 2px 8px;
    border-radius: 10px;
    font-size: 12px;
    font-weight: 600;
    color: #fff;
    background: ${(p) =>
        ({ ok: '#1a7f37', warn: '#b26b00', ng: '#c62828', na: '#6b7280', unknown: '#6b7280' })[p.status] || '#6b7280'};
`;
const LABEL = { ok: 'OK', warn: tx('要確認'), ng: 'NG', na: tx('未使用'), unknown: tx('不明') };

function StatusTable({ rows, withTier }) {
    return (
        <Table stripeRows>
            <Table.Head>
                <Table.HeadCell>{tx('項目')}</Table.HeadCell>
                {withTier && <Table.HeadCell>{tx('ティア')}</Table.HeadCell>}
                <Table.HeadCell>{tx('状態')}</Table.HeadCell>
                <Table.HeadCell>{tx('詳細')}</Table.HeadCell>
            </Table.Head>
            <Table.Body>
                {rows.map((r) => (
                    <Table.Row key={r.id}>
                        <Table.Cell>{r.name}</Table.Cell>
                        {withTier && <Table.Cell>{r.tier}</Table.Cell>}
                        <Table.Cell>
                            <Badge status={r.status}>{LABEL[r.status] || r.status}</Badge>
                        </Table.Cell>
                        <Table.Cell>{r.detail}</Table.Cell>
                    </Table.Row>
                ))}
            </Table.Body>
        </Table>
    );
}

function SettingsPage() {
    const [env, setEnv] = useState(null);
    const [perm, setPerm] = useState(null);
    const [error, setError] = useState(null);
    const [settings, setSettings] = useState(DEFAULTS);
    const [saveMsg, setSaveMsg] = useState(null);
    const [aiMsg, setAiMsg] = useState(null);
    const [busy, setBusy] = useState(false);

    const load = useCallback(async () => {
        setEnv(null);
        setPerm(null);
        setError(null);
        try {
            const [e, p, s] = await Promise.all([detectEnvironment(), checkPermissions(), kvGet('rpc_settings', 'global')]);
            setEnv(e);
            setPerm(p);
            if (s) setSettings({ ...DEFAULTS, ...s });
        } catch (err) {
            setError(err.message);
        }
    }, []);
    useEffect(() => {
        load();
    }, [load]);

    const canWrite = perm && perm.roles.some((r) => ADMIN_ROLES.includes(r));
    const set = (k) => (e, { value }) => setSettings((s) => ({ ...s, [k]: value }));

    const save = async () => {
        setBusy(true);
        setSaveMsg(null);
        try {
            const rec = {};
            Object.keys(DEFAULTS).forEach((k) => {
                rec[k] = settings[k];
            });
            await kvUpsert('rpc_settings', 'global', {
                ...rec,
                updated_by: currentUser,
                updated_at: Math.floor(Date.now() / 1000),
            });
            setSaveMsg({ type: 'success', text: tx('保存しました。') });
        } catch (err) {
            setSaveMsg({ type: 'error', text: tx('保存できませんでした：{0}', [err.message]) });
        }
        setBusy(false);
    };

    // AITK connections for the dropdown (null: could not be read -> free text field).
    const [conns, setConns] = useState(undefined);
    useEffect(() => {
        listAiConnections().then(setConns);
    }, []);

    const testAi = async () => {
        setAiMsg({ type: 'info', text: tx('テスト中…（LLM を 1 回呼び出します）') });
        try {
            const out = await testAiConnection(settings.ai_connection);
            setAiMsg({ type: 'success', text: tx('応答あり：{0}', [out]) });
        } catch (err) {
            setAiMsg({ type: 'error', text: tx('失敗：{0}', [err.message]) });
        }
    };

    const aitkInstalled = env && env.rows.find((r) => r.id === 'aitk' && r.status === 'ok');

    return (
        <Page>
            <LangBar />
            <Heading level={1}>{tx('設定／診断')}</Heading>
            <P>{tx('この環境で RP Companion のどの機能が使えるかと、ログイン中のユーザーの権限を確認します。')}</P>
            {error && <Message type="error">{error}</Message>}

            <Section>
                <Row>
                    <Heading level={2} style={{ margin: 0 }}>
                        {tx('環境とティア')}
                    </Heading>
                    {env && <Badge status="ok">{env.tier}</Badge>}
                    <Button appearance="secondary" label={tx('再判定')} onClick={load} />
                </Row>
                {!env ? <WaitSpinner size="medium" /> : <StatusTable rows={env.rows} withTier />}
                {env && env.appsError && <Message type="warning">{tx('App 一覧を取得できません：')}{env.appsError}</Message>}
            </Section>

            <Section>
                <Heading level={2}>{tx('ユーザー権限')}</Heading>
                {!perm ? <WaitSpinner size="medium" /> : <StatusTable rows={perm.rows} />}
                {perm && perm.rows.some((r) => r.status === 'ng' || r.status === 'warn') && (
                    <Message type="warning">
                        {tx('NG・要確認の項目がある場合は、管理者に mc_history・mc_investigations の検索権限と Mission Control へのアクセス権の付与を依頼してください。')}
                    </Message>
                )}
            </Section>

            <Section>
                <Heading level={2}>{tx('設定')}</Heading>
                {!canWrite && perm && (
                    <Message type="info">{tx('設定の変更には admin または rpc_admin ロールが必要です（閲覧のみ）。')}</Message>
                )}
                <ControlGroup label={tx('滞留とみなす倍率')} help={tx('タスクの目安時間の何倍を超えたら滞留とするか')} labelWidth={220}>
                    <NumberInput value={Number(settings.stall_multiplier)} min={1} max={10} step={0.5} onChange={set('stall_multiplier')} disabled={!canWrite} />
                </ControlGroup>
                <ControlGroup label={tx('未着手の滞留（分）')} help={tx('目安時間がないタスクが Pending のまま何分経ったら滞留とするか')} labelWidth={220}>
                    <NumberInput value={Number(settings.pending_stall_minutes)} min={10} step={10} onChange={set('pending_stall_minutes')} disabled={!canWrite} />
                </ControlGroup>
                <ControlGroup label={tx('運用指摘の最小件数')} help={tx('リンターの運用指摘（O-01〜O-03）に必要な適用実績の件数')} labelWidth={220}>
                    <NumberInput value={Number(settings.op_lint_min_samples)} min={1} onChange={set('op_lint_min_samples')} disabled={!canWrite} />
                </ControlGroup>
                <ControlGroup label={tx('翻訳の既定')} help={tx('RP・タスクの名前と説明を表示言語へ AI で翻訳します。各ユーザーはワークスペースのヘッダーで変更できます（ここはその既定）')} labelWidth={220}>
                    <Select value={settings.translate_default} onChange={set('translate_default')} disabled={!canWrite}>
                        <Select.Option label={tx('ボタンで翻訳')} value="button" />
                        <Select.Option label={tx('常に翻訳')} value="always" />
                        <Select.Option label={tx('使わない')} value="off" />
                    </Select>
                </ControlGroup>
                <ControlGroup label={tx('AITK の接続名')} help={tx('| ai の connection に渡す名前。空欄なら AITK の既定接続')} labelWidth={220}>
                    {conns && conns.length ? (
                        <Select value={settings.ai_connection || ''} onChange={set('ai_connection')} disabled={!canWrite} style={{ minWidth: 280 }}>
                            <Select.Option label={tx('（AITK の既定接続）')} value="" />
                            {conns.map((c) => (
                                <Select.Option key={c.name} label={`${c.name}${c.provider ? ` (${c.provider}${c.model ? ` / ${c.model}` : ''})` : ''}`} value={c.name} />
                            ))}
                            {settings.ai_connection && !conns.some((c) => c.name === settings.ai_connection) && (
                                <Select.Option label={settings.ai_connection} value={settings.ai_connection} />
                            )}
                        </Select>
                    ) : (
                        <Text value={settings.ai_connection} onChange={set('ai_connection')} disabled={!canWrite} />
                    )}
                    <Button label={tx('接続テスト')} onClick={testAi} disabled={!aitkInstalled} />
                </ControlGroup>
                {aiMsg && <Message type={aiMsg.type}>{aiMsg.text}</Message>}
                <Row>
                    <Button appearance="primary" label={tx('保存')} onClick={save} disabled={!canWrite || busy} />
                    {busy && <WaitSpinner />}
                </Row>
                {saveMsg && <Message type={saveMsg.type}>{saveMsg.text}</Message>}
            </Section>
        </Page>
    );
}

if (ensureLocale()) layout(<SettingsPage />, { pageTitle: tx('RP Companion - 設定／診断'), navLayout: 'auto' });
