import { tx } from '../lib/i18n';
// Flow diagram with controls (lint overlay, status) and a detail strip for the selected task.
// Used by the flow page and by the workspace overlay.
import React, { useEffect, useMemo, useState } from 'react';
import Switch from '@splunk/react-ui/Switch';
import Message from '@splunk/react-ui/Message';
import FlowDiagram, { Legend } from './FlowDiagram';
import { loadDictionary } from '../lib/lint/store';
import { lintPlan, SEVERITY_LABEL } from '../lib/lint/rules';
import { Card, Muted, RichText } from '../pages/workspace/ui';

let dictPromise = null;
const getDict = () => {
    dictPromise = dictPromise || loadDictionary();
    return dictPromise;
};

export default function FlowPanel({ plan, metaByTask, statusMode, initialTaskId, onSelectTask }) {
    const [dict, setDict] = useState(null);
    const [dictError, setDictError] = useState(null);
    const [showLint, setShowLint] = useState(!statusMode);
    const [showStatus, setShowStatus] = useState(!!statusMode);
    const [sel, setSel] = useState(initialTaskId || null);

    useEffect(() => {
        getDict().then(setDict).catch((e) => setDictError(e.message));
    }, []);

    const lint = useMemo(() => {
        if (!dict) return { byTask: {}, findings: [] };
        const { findings } = lintPlan(plan.rp, dict, { metaByTask });
        const byTask = {};
        findings.forEach((f) =>
            f.items.forEach((i) => {
                (byTask[i.target_id] = byTask[i.target_id] || []).push({ rule_id: f.rule_id, severity: f.severity, title: f.title, item: i });
            })
        );
        return { byTask, findings };
    }, [dict, plan, metaByTask]);

    const task = plan.tasks.find((t) => t.id === sel);
    const marks = (task && lint.byTask[task.id]) || [];
    const planLevel = lint.findings.filter((f) => f.target_type !== 'task');

    return (
        <div>
            <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
                <Switch appearance="toggle" selected={showLint} onClick={() => setShowLint(!showLint)} disabled={!dict}>
                    {tx('リンターの指摘を表示')}{dict ? tx('（{0} 件）', [lint.findings.length]) : ''}
                </Switch>
                {statusMode && (
                    <Switch appearance="toggle" selected={showStatus} onClick={() => setShowStatus(!showStatus)}>
                        {tx('対応状況を表示')}
                    </Switch>
                )}
            </div>
            {dictError && <Message type="warning">{tx('辞書を読み込めないため、リンターの指摘は表示できません：')}{dictError}</Message>}
            <Legend />
            <FlowDiagram plan={plan} lint={lint.byTask} showLint={showLint} showStatus={showStatus} selectedTaskId={sel} onSelectTask={(id) => {
                    setSel(id);
                    if (onSelectTask) onSelectTask(id);
                }} />
            {showLint && planLevel.length > 0 && (
                <div style={{ marginTop: 8 }}>
                    {planLevel.map((f) => (
                        <div key={f.rule_id}>
                            <Muted>
                                [{SEVERITY_LABEL[f.severity]}] {f.rule_id} {f.title}{tx('：')}{f.items.map((i) => tx('{0}（{1} → {2}）', [i.target_name, i.current, i.proposed])).join(tx('、'))}
                            </Muted>
                        </div>
                    ))}
                </div>
            )}
            {task && (
                <Card style={{ marginTop: 10, padding: 10 }}>
                    <strong>{task.name}</strong>{' '}
                    <Muted>
                        {task.phaseName} · #{task.order}
                    </Muted>
                    <div style={{ marginTop: 6, fontSize: 13 }}>
                        <RichText text={task.description} />
                    </div>
                    {showLint &&
                        marks.map((m) => (
                            <div key={m.rule_id} style={{ marginTop: 6 }}>
                                <strong>
                                    [{SEVERITY_LABEL[m.severity]}] {m.rule_id} {m.title}
                                </strong>
                                {tx('：')}{m.item.current} → {m.item.proposed}
                                <div>
                                    <Muted>{m.item.reason}</Muted>
                                </div>
                            </div>
                        ))}
                </Card>
            )}
        </div>
    );
}
