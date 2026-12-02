// Two panes side by side with a draggable divider (mouse or left/right keys).
// The left pane's share is remembered per `id` in this browser. When `wide` is false the
// panes are stacked and there is no divider.
import React, { useRef, useState } from 'react';
import styled from 'styled-components';
import { variables } from '@splunk/themes';
import { tx } from '../lib/i18n';

const Row = styled.div`
    display: flex;
    align-items: stretch;
    min-width: 0;
`;
const Handle = styled.div`
    flex: 0 0 12px;
    align-self: stretch; /* full height even when the panes are top-aligned */
    min-height: 40px;
    cursor: col-resize;
    position: relative;
    &::after {
        content: '';
        position: absolute;
        top: 0;
        bottom: 0;
        left: 5px;
        width: 2px;
        border-radius: 1px;
        background: ${variables.borderColor};
    }
    &:hover::after,
    &:focus::after {
        background: #2f7fd1;
    }
    &:focus {
        outline: none;
    }
`;

const load = (id, fallback) => {
    try {
        const v = Number(window.localStorage.getItem(`rpc_split_${id}`));
        return v >= 15 && v <= 85 ? v : fallback;
    } catch (e) {
        return fallback;
    }
};
const save = (id, v) => {
    try {
        window.localStorage.setItem(`rpc_split_${id}`, String(Math.round(v)));
    } catch (e) {
        // storage unavailable: keep for this page only
    }
};

export default function SplitPanes({ id, wide, defaultLeft = 50, min = 20, gap = 12, left, right, align = 'stretch' }) {
    const ref = useRef(null);
    const [pct, setPct] = useState(() => load(id, defaultLeft));
    const clamp = (v) => Math.max(min, Math.min(100 - min, v));

    if (!wide) {
        return (
            <div>
                {left}
                <div style={{ marginTop: gap }}>{right}</div>
            </div>
        );
    }
    const onMouseDown = (e) => {
        e.preventDefault();
        const box = ref.current.getBoundingClientRect();
        let latest = pct;
        const move = (ev) => {
            latest = clamp(((ev.clientX - box.left) / box.width) * 100);
            setPct(latest);
        };
        const up = () => {
            window.removeEventListener('mousemove', move);
            window.removeEventListener('mouseup', up);
            save(id, latest);
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', up);
    };
    const onKey = (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const v = clamp(pct + (e.key === 'ArrowLeft' ? -3 : 3));
        setPct(v);
        save(id, v);
    };
    return (
        <Row ref={ref} style={{ alignItems: align }}>
            <div style={{ flex: `0 0 calc(${pct}% - 6px)`, minWidth: 0, display: 'flex', flexDirection: 'column' }}>{left}</div>
            <Handle
                role="separator"
                aria-orientation="vertical"
                aria-valuenow={Math.round(pct)}
                aria-label={tx('左右の幅を調整（左右キー）')}
                tabIndex={0}
                onMouseDown={onMouseDown}
                onKeyDown={onKey}
                onDoubleClick={() => {
                    setPct(defaultLeft);
                    save(id, defaultLeft);
                }}
                title={tx('ドラッグで幅を調整（ダブルクリックで元に戻す）')}
            />
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>{right}</div>
        </Row>
    );
}
