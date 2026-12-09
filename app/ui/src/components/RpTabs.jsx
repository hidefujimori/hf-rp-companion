// Tabs to choose one of several response plans applied to an investigation.
// Each tab shows the plan's progress; shown only when there is more than one plan.
import React from 'react';
import styled from 'styled-components';
import { variables } from '@splunk/themes';
import { tx } from '../lib/i18n';

const Bar = styled.div`
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
    border-bottom: 2px solid ${variables.borderColor};
    margin: 8px 0 10px;
`;
const Tab = styled.button`
    background: none;
    border: 1px solid ${(p) => (p.$on ? variables.borderColor : 'transparent')};
    border-bottom: ${(p) => (p.$on ? `2px solid ${variables.backgroundColorPage}` : '0')};
    border-radius: 4px 4px 0 0;
    margin-bottom: -2px;
    padding: 6px 12px;
    cursor: pointer;
    color: inherit;
    font-weight: ${(p) => (p.$on ? 700 : 400)};
    text-align: left;
    max-width: 320px;
    &:hover {
        background: ${variables.backgroundColorHover};
    }
`;
const Mini = styled.div`
    height: 3px;
    background: rgba(127, 127, 127, 0.25);
    border-radius: 2px;
    margin-top: 4px;
    > div {
        height: 100%;
        background: #2f7fd1;
        border-radius: 2px;
    }
`;

/** plans: [{ id, name, done, total }] */
export default function RpTabs({ plans, selected, onSelect }) {
    if (!plans || plans.length < 2) return null;
    return (
        <Bar role="tablist" aria-label={tx('Response Plan の切り替え')}>
            {plans.map((p, i) => (
                <Tab key={p.id || i} role="tab" aria-selected={i === selected} $on={i === selected} onClick={() => onSelect(i)} title={p.name}>
                    <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</div>
                    <div style={{ fontSize: 12, opacity: 0.8 }}>{tx('{0}/{1} 完了', [p.done, p.total])}</div>
                    <Mini>
                        <div style={{ width: `${p.total ? Math.round((p.done / p.total) * 100) : 0}%` }} />
                    </Mini>
                </Tab>
            ))}
        </Bar>
    );
}

/** Progress of every plan of an investigation (names decoded by the caller). */
export function summarizePlans(rps, decode) {
    return (rps || []).map((p) => {
        const tasks = (p.phases || []).flatMap((ph) => ph.tasks || []);
        return { id: p.id, name: decode ? decode(p.name) : p.name, done: tasks.filter((t) => t.status === 'Ended').length, total: tasks.length };
    });
}
