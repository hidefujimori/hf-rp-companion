// A box that runs one AI skill on demand and shows the answer with its basis.
// - Nothing is sent until the user presses the button (a cached answer is shown if present).
// - The footer says it is AI-generated and lets the user see exactly what was sent.
import React, { useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { variables } from '@splunk/themes';
import Button from '@splunk/react-ui/Button';
import WaitSpinner from '@splunk/react-ui/WaitSpinner';
import { tx, DATE_LOCALE } from '../lib/i18n';
import { runSkill, cachedSkill } from '../lib/ai';

const Box = styled.div`
    border: 1px solid ${variables.borderColor};
    border-left: 3px solid #7c5cd6;
    border-radius: 4px;
    padding: 8px 10px;
    margin-top: 8px;
    background: ${variables.backgroundColorSection};
`;
const Foot = styled.div`
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    margin-top: 6px;
    font-size: 12px;
    color: ${variables.contentColorMuted};
`;
const Muted = styled.span`
    color: ${variables.contentColorMuted};
    font-size: 12px;
`;
const Pre = styled.pre`
    max-height: 220px;
    overflow: auto;
    font-size: 11px;
    white-space: pre-wrap;
    word-break: break-word;
    margin: 6px 0 0;
`;

/**
 * props:
 *   skill      skill id (lib/skills.js)
 *   data       object sent to the LLM (memoize it; a change resets the box)
 *   label      button label
 *   enabled    AI tier available (false: disabled with a hint, null: unknown)
 *   scope      { investigation_guid, task_id } for the cache record
 *   render     (result) => node
 */
export default function AiPanel({ skill, data, label, enabled, scope, render, intro }) {
    const [state, setState] = useState({ phase: 'idle' });
    const [showSent, setShowSent] = useState(false);
    const dataKey = JSON.stringify(data);
    // A request in flight is not thrown away when the data changes meanwhile (e.g. polling,
    // translation or triage arriving); its answer is shown when it comes back.
    const loadingRef = useRef(false);
    const [elapsed, setElapsed] = useState(0);
    useEffect(() => {
        if (state.phase !== 'loading') return undefined;
        const t0 = Date.now();
        setElapsed(0);
        const id = setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 1000);
        return () => clearInterval(id);
    }, [state.phase]);

    useEffect(() => {
        let alive = true;
        if (loadingRef.current) return undefined;
        setState({ phase: 'idle' });
        setShowSent(false);
        if (enabled !== true || !data) return undefined;
        cachedSkill(skill, data).then((r) => alive && r && setState({ phase: 'done', ...r }));
        return () => {
            alive = false;
        };
    }, [skill, dataKey, enabled]); // eslint-disable-line react-hooks/exhaustive-deps

    const run = (force) => {
        loadingRef.current = true;
        setState({ phase: 'loading' });
        runSkill(skill, data, { force, scope })
            .then((r) => setState({ phase: 'done', ...r }))
            .catch((e) => setState({ phase: 'error', error: e.message || String(e) }))
            .finally(() => {
                loadingRef.current = false;
            });
    };

    if (enabled === false || enabled === 'noperm') {
        return (
            <Box>
                <Button appearance="secondary" label={label} disabled />
                <Foot>
                    {enabled === 'noperm'
                        ? tx('AI を使う権限がありません。管理者に rpc_ai_user ロール（AI Toolkit の apply_ai_commander_command）の付与を依頼してください。')
                        : tx('AI 機能を使うには AI Toolkit の LLM 接続が必要です（設定／診断で確認できます）。')}
                </Foot>
            </Box>
        );
    }
    if (state.phase === 'idle') {
        return (
            <Box>
                <Button appearance="secondary" label={label} onClick={() => run(false)} disabled={!data} />
                {intro && <Foot>{intro}</Foot>}
            </Box>
        );
    }
    if (state.phase === 'loading') {
        return (
            <Box>
                <WaitSpinner /> {tx('AI に問い合わせています…（20〜40 秒ほどかかります）')} <Muted>{tx('{0} 秒', [elapsed])}</Muted>
            </Box>
        );
    }
    if (state.phase === 'error') {
        return (
            <Box>
                <div style={{ color: '#c62828' }}>{tx('AI の応答を取得できませんでした：{0}', [state.error])}</div>
                {/'messages'|connection|LLM/i.test(state.error) && (
                    <Foot>{tx('LLM 接続の設定に問題がある可能性があります。管理者に、設定／診断の「AITK の接続名」で動作する接続を選び「接続テスト」で確認するよう依頼してください。')}</Foot>
                )}
                <Foot>
                    <Button appearance="subtle" label={tx('もう一度')} onClick={() => run(true)} />
                </Foot>
            </Box>
        );
    }
    return (
        <Box>
            {render(state.result)}
            <Foot>
                <span>
                    {tx('AI 生成（参考情報）')} · {new Date(Number(state.created_at) * 1000).toLocaleString(DATE_LOCALE)}
                    {state.cached ? tx(' · 保存済みの回答') : ''}
                </span>
                <Button appearance="subtle" label={showSent ? tx('送信内容を隠す') : tx('AI に送った内容')} onClick={() => setShowSent(!showSent)} />
                <Button appearance="subtle" label={tx('再生成')} onClick={() => run(true)} />
            </Foot>
            {showSent && <Pre>{JSON.stringify(state.sent, null, 2)}</Pre>}
        </Box>
    );
}

/** Small helper to render a titled bullet list (skips empty lists). */
export function AiList({ title, items, ordered }) {
    if (!items || !items.length) return null;
    const L = ordered ? 'ol' : 'ul';
    return (
        <div style={{ marginTop: 6 }}>
            <strong style={{ fontSize: 12 }}>{title}</strong>
            <L style={{ margin: '2px 0 0', paddingLeft: 20, lineHeight: 1.6 }}>
                {items.map((s, i) => (
                    // eslint-disable-next-line react/no-array-index-key
                    <li key={i}>{s}</li>
                ))}
            </L>
        </div>
    );
}
