import { tx } from '../lib/i18n';
// Full response-plan flow: one horizontal swimlane per phase, tasks flowing left to right.
// Parallel groups stack vertically, branches are diamonds, waits are orange dashed boxes,
// dependencies (depends_on) and branch options are drawn as SVG connectors.
import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import styled, { css } from 'styled-components';
import { variables } from '@splunk/themes';
import { flowColumns, DONE, ACTIVE } from '../lib/model';

const BLUE = '#2f7fd1';
const GREY = '#9aa3ad';
const ORANGE = '#e07b00';
const SEV = { high: '#c62828', medium: '#b26b00', low: '#6b7280' };

const Wrap = styled.div`
    position: relative;
    overflow: auto;
    border: 1px solid ${variables.borderColor};
    border-radius: 6px;
    background: ${variables.backgroundColorSection};
`;
const Inner = styled.div`
    position: relative;
    display: inline-block;
    min-width: 100%;
    padding: 8px 0;
`;
const Lane = styled.div`
    display: flex;
    align-items: stretch;
    border-bottom: 1px dashed ${variables.borderColor};
    &:last-child {
        border-bottom: none;
    }
    ${(p) =>
        p.current &&
        css`
            background: rgba(47, 127, 209, 0.06);
        `}
`;
const LaneHead = styled.div`
    flex: 0 0 150px;
    padding: 10px 12px;
    font-weight: 600;
    font-size: 13px;
    border-right: 1px solid ${variables.borderColor};
    position: sticky;
    left: 0;
    z-index: 2;
    background: ${variables.backgroundColorSection};
`;
const LaneBody = styled.div`
    display: flex;
    align-items: center;
    gap: 40px;
    padding: 14px 40px 14px 24px;
`;
const Col = styled.div`
    display: flex;
    flex-direction: column;
    gap: 10px;
    ${(p) =>
        p.parallel &&
        css`
            padding: 6px;
            border: 1px dashed ${variables.borderColorStrong};
            border-radius: 8px;
        `}
`;
const Node = styled.button`
    all: unset;
    box-sizing: border-box;
    position: relative;
    width: 200px;
    min-height: 54px;
    padding: 6px 8px;
    border-radius: 6px;
    font-size: 12px;
    line-height: 1.35;
    cursor: pointer;
    z-index: 1;
    background: ${variables.backgroundColorPage};
    border: 1px solid ${GREY};
    &:focus-visible {
        outline: 2px solid ${variables.focusColor};
    }
    ${(p) =>
        p.status === DONE &&
        css`
            background: rgba(47, 127, 209, 0.16);
            border-color: ${BLUE};
        `}
    ${(p) =>
        p.status === ACTIVE &&
        css`
            border: 2px solid ${BLUE};
        `}
    ${(p) =>
        p.wait &&
        css`
            border: 2px dashed ${ORANGE};
        `}
    ${(p) =>
        p.selected &&
        css`
            box-shadow: 0 0 0 3px rgba(47, 127, 209, 0.45);
        `}
`;
const Diamond = styled.div`
    width: 34px;
    height: 34px;
    transform: rotate(45deg);
    border: 2px solid ${BLUE};
    background: ${variables.backgroundColorPage};
    margin: 0 auto 2px;
`;
const Badges = styled.div`
    position: absolute;
    top: -9px;
    right: 6px;
    display: flex;
    gap: 3px;
`;
const Badge = styled.span`
    font-size: 10px;
    line-height: 14px;
    padding: 0 4px;
    border-radius: 7px;
    color: #fff;
    background: ${(p) => SEV[p.sev] || GREY};
`;
const Name = styled.div`
    font-weight: 600;
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
`;
const Small = styled.div`
    margin-top: 3px;
    color: ${variables.contentColorMuted};
    font-size: 11px;
`;

const STATUS = { Ended: tx('完了'), Started: tx('対応中'), Pending: tx('未着手'), Reopened: tx('再開') };

// plan: from buildPlan(); lint: { [taskId]: [{rule_id, severity, title}] } (optional)
export default function FlowDiagram({ plan, lint, showLint = true, showStatus = true, selectedTaskId, onSelectTask }) {
    const innerRef = useRef(null);
    const nodeRefs = useRef({});
    const branchRefs = useRef({});
    const laneRefs = useRef({});
    const [edges, setEdges] = useState([]);
    const [size, setSize] = useState({ w: 0, h: 0 });

    const measure = useCallback(() => {
        const root = innerRef.current;
        if (!root) return;
        const base = root.getBoundingClientRect();
        const box = (el) => {
            const r = el.getBoundingClientRect();
            return { l: r.left - base.left, r: r.right - base.left, t: r.top - base.top, b: r.bottom - base.top, cy: r.top - base.top + r.height / 2, cx: r.left - base.left + r.width / 2 };
        };
        const ids = plan.tasks.map((t) => t.id);
        const B = {};
        ids.forEach((id) => {
            if (nodeRefs.current[id]) B[id] = box(nodeRefs.current[id]);
        });
        const out = [];
        const touched = (t) => t && (t.status === DONE || t.status === ACTIVE);
        const passed = (a, b) => showStatus && touched(a) && touched(b);
        const taskById = Object.fromEntries(plan.tasks.map((t) => [t.id, t]));
        // sequential connectors: column to column inside a lane, and lane end to next lane start
        let prevCol = null;
        let prevLane = null;
        plan.phases.forEach((ph) => {
            flowColumns(ph.tasks).forEach((col) => {
                const crossing = prevLane && prevLane !== ph.id;
                const laneEl = crossing && laneRefs.current[prevLane];
                if (prevCol) {
                    const from = prevCol.tasks.map((t) => B[t.id]).filter(Boolean);
                    const to = col.tasks.map((t) => B[t.id]).filter(Boolean);
                    if (from.length && to.length) {
                        const a = { x: Math.max(...from.map((x) => x.r)), y: (Math.min(...from.map((x) => x.t)) + Math.max(...from.map((x) => x.b))) / 2 };
                        const b = { x: Math.min(...to.map((x) => x.l)), y: (Math.min(...to.map((x) => x.t)) + Math.max(...to.map((x) => x.b))) / 2 };
                        const done = prevCol.tasks.every((t) => t.status === DONE) && col.tasks.some(touched);
                        const laneY = laneEl ? box(laneEl).b : null;
                        out.push({ kind: laneY != null ? 'wrap' : 'seq', a, b, laneY, color: done && showStatus ? BLUE : GREY, dashed: !!(prevCol.group || col.group) });
                    }
                }
                prevCol = col;
                prevLane = ph.id;
            });
        });
        // explicit dependencies
        plan.tasks.forEach((t) => {
            ((t.meta && t.meta.depends_on) || []).forEach((dep) => {
                const a = B[dep];
                const b = B[t.id];
                if (!a || !b) return;
                out.push({ kind: 'dep', a: { x: a.cx, y: a.b }, b: { x: b.cx, y: b.t }, color: passed(taskById[dep], t) ? BLUE : ORANGE, dashed: true, label: tx('前提') });
            });
        });
        // branch options
        plan.tasks.forEach((t) => {
            const br = t.meta && t.meta.branch;
            const d = branchRefs.current[t.id];
            if (!br || !d) return;
            const a = box(d);
            (br.options || []).forEach((o) =>
                (o.next_task_ids || []).forEach((nid) => {
                    const b = B[nid];
                    if (b) out.push({ kind: 'branch', a: { x: a.r, y: a.cy }, b: { x: b.l, y: b.cy }, color: passed(t, taskById[nid]) ? BLUE : GREY, label: o.label });
                })
            );
        });
        setEdges(out);
        setSize({ w: root.scrollWidth, h: root.scrollHeight });
    }, [plan, showStatus]);

    useLayoutEffect(() => {
        measure();
        if (typeof ResizeObserver === 'undefined' || !innerRef.current) return undefined;
        const ro = new ResizeObserver(measure);
        ro.observe(innerRef.current);
        return () => ro.disconnect();
    }, [measure, lint, showLint]);

    const path = (e) => {
        const { a, b } = e;
        if (e.kind === 'seq' && Math.abs(a.y - b.y) < 2) return `M${a.x},${a.y} L${b.x},${b.y}`;
        if (e.kind === 'wrap') {
            // to the next lane: right, down to the lane boundary, back left along it, down, right into the task
            const y = e.laneY;
            const x1 = a.x + 16;
            const x2 = b.x - 14;
            return `M${a.x},${a.y} H${x1} V${y} H${x2} V${b.y} H${b.x}`;
        }
        const dx = Math.max(30, Math.abs(b.x - a.x) / 2);
        if (e.kind === 'dep') return `M${a.x},${a.y} C${a.x},${a.y + 40} ${b.x},${b.y - 40} ${b.x},${b.y}`;
        return `M${a.x},${a.y} C${a.x + dx},${a.y} ${b.x - dx},${b.y} ${b.x},${b.y}`;
    };

    return (
        <Wrap>
            <Inner ref={innerRef}>
                {plan.phases.map((ph) => (
                    <Lane key={ph.id} ref={(el) => (laneRefs.current[ph.id] = el)} current={showStatus && ph.id === plan.currentPhaseId}>
                        <LaneHead>
                            {ph.name}
                            <Small>
                                {showStatus ? tx('{0}/{1} 完了', [ph.done, ph.total]) : tx('{0} タスク', [ph.total])}
                                {showStatus && ph.id === plan.currentPhaseId ? tx(' · 現在') : ''}
                            </Small>
                        </LaneHead>
                        <LaneBody>
                            {flowColumns(ph.tasks).map((col) => (
                                <Col key={col.tasks[0].id} parallel={col.tasks.length > 1} title={col.tasks.length > 1 ? tx('並行実施可（{0}）', [col.group]) : undefined}>
                                    {col.tasks.map((t) => {
                                        const m = t.meta || {};
                                        const marks = (showLint && lint && lint[t.id]) || [];
                                        return (
                                            <div key={t.id}>
                                                {m.branch && (
                                                    <div ref={(el) => (branchRefs.current[t.id] = el)} style={{ textAlign: 'center', marginBottom: 6 }} title={m.branch.question}>
                                                        <Diamond />
                                                        <Small>{m.branch.question}</Small>
                                                    </div>
                                                )}
                                                <Node
                                                    ref={(el) => (nodeRefs.current[t.id] = el)}
                                                    status={showStatus ? t.status : undefined}
                                                    wait={!!(m.wait && m.wait.team)}
                                                    selected={t.id === selectedTaskId}
                                                    onClick={() => onSelectTask && onSelectTask(t.id)}
                                                    title={t.name}
                                                >
                                                    {marks.length > 0 && (
                                                        <Badges>
                                                            {marks.slice(0, 4).map((f) => (
                                                                <Badge key={f.rule_id} sev={f.severity} title={`${f.rule_id} ${f.title}`}>
                                                                    {f.rule_id}
                                                                </Badge>
                                                            ))}
                                                            {marks.length > 4 && <Badge>+{marks.length - 4}</Badge>}
                                                        </Badges>
                                                    )}
                                                    <Name>
                                                        {m.condition ? '◇ ' : ''}
                                                        {t.name}
                                                    </Name>
                                                    <Small>
                                                        {showStatus ? STATUS[t.status] || t.status : `#${t.order}`}
                                                        {m.role ? ` · ${m.role}` : ''}
                                                        {m.est_minutes ? tx(' · {0}分', [m.est_minutes]) : ''}
                                                        {m.wait && m.wait.team ? tx(' · 待ち：{0}', [m.wait.team]) : ''}
                                                        {showStatus && t.owner ? ` · ${t.owner}` : ''}
                                                    </Small>
                                                </Node>
                                            </div>
                                        );
                                    })}
                                </Col>
                            ))}
                            {!ph.tasks.length && <Small>{tx('タスクなし')}</Small>}
                        </LaneBody>
                    </Lane>
                ))}
                <svg
                    width={size.w}
                    height={size.h}
                    style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none', overflow: 'visible', zIndex: 0 }}
                    aria-hidden
                >
                    <defs>
                        {[BLUE, GREY, ORANGE].map((c) => (
                            <marker key={c} id={`rpc-arrow-${c.slice(1)}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                                <path d="M0,0 L10,5 L0,10 z" fill={c} />
                            </marker>
                        ))}
                    </defs>
                    {edges.map((e, i) => (
                        // eslint-disable-next-line react/no-array-index-key
                        <g key={i}>
                            <path
                                d={path(e)}
                                fill="none"
                                stroke={e.color}
                                strokeWidth={e.color === BLUE ? 2 : 1.5}
                                strokeDasharray={e.dashed ? '5 4' : undefined}
                                markerEnd={`url(#rpc-arrow-${e.color.slice(1)})`}
                            />
                            {e.label && (
                                <text x={(e.a.x + e.b.x) / 2} y={(e.a.y + e.b.y) / 2 - 4} fontSize="10" fill={e.color} textAnchor="middle">
                                    {e.label}
                                </text>
                            )}
                        </g>
                    ))}
                </svg>
            </Inner>
        </Wrap>
    );
}

export function Legend() {
    const item = (style, label) => (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginRight: 14, fontSize: 12 }}>
            <span style={{ display: 'inline-block', width: 22, height: 12, borderRadius: 3, ...style }} />
            {label}
        </span>
    );
    return (
        <div style={{ margin: '6px 0' }}>
            {item({ background: 'rgba(47,127,209,.16)', border: `1px solid ${BLUE}` }, tx('完了'))}
            {item({ border: `2px solid ${BLUE}` }, tx('対応中'))}
            {item({ border: `1px solid ${GREY}` }, tx('未着手'))}
            {item({ border: `2px dashed ${ORANGE}` }, tx('他チーム待ち'))}
            {item({ border: `1px dashed ${GREY}` }, tx('並行実施可（枠内）'))}
            {item({ borderTop: `2px dashed ${ORANGE}`, height: 0 }, tx('前提タスク'))}
            <span style={{ fontSize: 12, marginRight: 14 }}>{tx('◇ 条件付き')}</span>
            <span style={{ fontSize: 12 }}>{tx('◆ 分岐（ひし形）')}</span>
        </div>
    );
}
