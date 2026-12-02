import { tx, ensureLocale } from "../../lib/i18n";
import { LangBar } from "../../components/LangSwitch";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import layout from "@splunk/react-page";
import styled, { css } from "styled-components";
import { variables } from "@splunk/themes";
import Heading from "@splunk/react-ui/Heading";
import Message from "@splunk/react-ui/Message";
import Button from "@splunk/react-ui/Button";
import WaitSpinner from "@splunk/react-ui/WaitSpinner";
import { restGet } from "../../lib/api";
import { lintPlan, scorePlan, SEVERITY_LABEL } from "../../lib/lint/rules";
import {
  loadDictionary,
  loadTemplates,
  loadAllTaskMeta,
  loadAllPlanMeta,
  loadDecisions,
  saveDecision,
  savePlanPurpose,
  savePlanScore,
  decisionKey,
} from "../../lib/lint/store";
import { Card, Chip, Muted } from "../workspace/ui";
import Detail from "./Detail";
import { Head, Sev, sevShort, STATUS_LABEL } from "./parts";
import SplitPanes from "../../components/SplitPanes";

const ADMIN_ROLES = ["admin", "sc_admin", "rpc_rp_admin", "rpc_admin"];
const GRADE_COLOR = { A: "#1a7f37", B: "#2f7fd1", C: "#b26b00", D: "#c62828" };

const Page = styled.div`
  padding: 12px 20px 48px;
  width: 100%;
  box-sizing: border-box;
  contain: inline-size;
`;
// Top panes keep a fixed height and scroll, so the detail below stays in view.
const Pane = styled(Card)`
  flex: 1;
  display: flex;
  flex-direction: column;
  max-height: ${(p) => (p.$wide ? "440px" : "none")};
  min-height: 0;
  > .body {
    overflow-y: auto;
    flex: 1;
    min-height: 0;
  }
`;
const Item = styled.button`
  all: unset;
  box-sizing: border-box;
  display: block;
  width: 100%;
  cursor: pointer;
  padding: 8px 10px;
  border-bottom: 1px solid ${variables.borderColor};
  &:hover {
    background: ${variables.backgroundColorHover};
  }
  &:focus-visible {
    outline: 2px solid ${variables.focusColor};
  }
  ${(p) =>
    p.selected &&
    css`
      background: rgba(47, 127, 209, 0.12);
      box-shadow: inset 3px 0 0 #2f7fd1;
    `}
`;
// Plan grade: a circle, so it is not confused with the square severity badges.
const Grade = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: ${(p) => (p.small ? 18 : 26)}px;
  height: ${(p) => (p.small ? 18 : 26)}px;
  border-radius: 50%;
  color: #fff;
  font-weight: 700;
  font-size: ${(p) => (p.small ? 11 : 14)}px;
  background: ${(p) => GRADE_COLOR[p.grade] || "#6b7280"};
`;
const LegendRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 14px;
  margin-top: 6px;
  font-size: 12px;
  color: ${variables.contentColorMuted};
  > span {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
`;

// What the two kinds of badge mean.
function Legend() {
  return (
    <LegendRow>
      <strong>{tx("評価（丸）")}</strong>
      {[["A", "≥ 90"], ["B", "≥ 75"], ["C", "≥ 60"], ["D", "< 60"]].map(([g, r]) => (
        <span key={g}>
          <Grade grade={g} small>{g}</Grade>
          {r}
        </span>
      ))}
      <strong style={{ marginLeft: 10 }}>{tx("指摘の重大度（四角）")}</strong>
      {["high", "medium", "low"].map((sv) => (
        <span key={sv}>
          <Sev sev={sv}>{sevShort(sv)}</Sev>
          {SEVERITY_LABEL[sv]}
        </span>
      ))}
    </LegendRow>
  );
}

// Returns [ref callback, wide]. A callback ref so the observer attaches when the grid
// actually mounts (it is not rendered while the page is still loading).
function useWide(min) {
  const [el, setEl] = useState(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(([e]) => setWide(e.contentRect.width >= min));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el, min]);
  return [setEl, wide];
}

function LinterPage() {
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [roles, setRoles] = useState([]);
  const [planId, setPlanId] = useState(() =>
    new URLSearchParams(window.location.search).get("plan"),
  );
  const [ruleId, setRuleId] = useState(null);
  const [notice, setNotice] = useState(null);
  const [gridRef, wide] = useWide(1000);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [dict, templates, metaByTemplate, planMeta, decisions, ctx] =
        await Promise.all([
          loadDictionary(),
          loadTemplates(),
          loadAllTaskMeta(),
          loadAllPlanMeta(),
          loadDecisions(),
          restGet("authentication/current-context"),
        ]);
      setRoles(ctx.entry[0].content.roles || []);
      setState({ dict, templates, metaByTemplate, planMeta, decisions });
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const canDecide = roles.some((r) => ADMIN_ROLES.includes(r));

  const results = useMemo(() => {
    if (!state) return [];
    return state.templates
      .map((plan) => {
        const metaByTask = (state.metaByTemplate[plan.template_id] =
          state.metaByTemplate[plan.template_id] || {});
        const lint = lintPlan(plan, state.dict, {
          metaByTask,
          planMeta: state.planMeta[plan.template_id],
        });
        const dec = {};
        lint.findings.forEach((f) => {
          const d = state.decisions[decisionKey(plan, f.rule_id)];
          if (d) dec[f.rule_id] = d;
        });
        return {
          plan,
          metaByTask,
          lint,
          decisions: dec,
          score: scorePlan(lint.findings, dec),
        };
      })
      .sort(
        (a, b) =>
          a.score.score - b.score.score ||
          a.plan.name.localeCompare(b.plan.name),
      );
  }, [state]);

  // Record scores for the manager view (RP admins only, once per load).
  const savedScores = useRef(false);
  useEffect(() => {
    if (!canDecide || !results.length || savedScores.current) return;
    savedScores.current = true;
    results.forEach((r) =>
      savePlanScore(r.plan, r.score, state.planMeta[r.plan.template_id]).catch(
        () => {},
      ),
    );
  }, [canDecide, results, state]);

  const cur = results.find((r) => r.plan.id === planId) || results[0];
  const finding =
    cur &&
    (cur.lint.findings.find((f) => f.rule_id === ruleId) ||
      cur.lint.findings[0]);

  const onDecide = async (f, status, items) => {
    const rec = await saveDecision(cur.plan, f, status, {
      items,
      metaByTask: cur.metaByTask,
      flatTasks: cur.lint.tasks,
    });
    setState((s) => ({
      ...s,
      decisions: { ...s.decisions, [decisionKey(cur.plan, f.rule_id)]: rec },
      metaByTemplate: { ...s.metaByTemplate },
    }));
    const n = (rec.applied_task_ids || []).length;
    setNotice(
      tx("{0}：{1} {2} を{3}しました{4}。", [
        cur.plan.name,
        f.rule_id,
        f.title,
        STATUS_LABEL[status],
        n ? tx("（{0} タスクのメタデータを更新）", [n]) : "",
      ]),
    );
    return rec;
  };

  if (error) return <Message type="error">{error}</Message>;
  if (!state) return <WaitSpinner size="medium" />;

  const bySev = (sev) => cur.lint.findings.filter((f) => f.severity === sev);

  return (
    <Page>
      <LangBar />
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <Heading level={1} style={{ margin: 0 }}>
          {tx("RP リンター")}
        </Heading>
        <Muted>
          {tx(
            "Response Plan テンプレート {0} 件の品質チェック（ルールと辞書による判定）",
            [results.length],
          )}
        </Muted>
        <span style={{ flex: 1 }} />
        <Button appearance="subtle" label={tx("再判定")} onClick={load} />
      </div>
      <Legend />
      {notice && (
        <Message type="success" onRequestRemove={() => setNotice(null)}>
          {notice}
        </Message>
      )}
      <div ref={gridRef} style={{ marginTop: 12 }}>
      <SplitPanes
        id="linter_top"
        wide={wide}
        defaultLeft={44}
        left={
        <Pane $wide={wide}>
          <Head>Response Plan</Head>
          <div className="body">
            {results.map((r) => (
              <Item
                key={r.plan.id}
                selected={cur && r.plan.id === cur.plan.id}
                onClick={() => {
                  setPlanId(r.plan.id);
                  setRuleId(null);
                }}
              >
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <Grade grade={r.score.grade} title={tx("評価 {0}（{1} 点）", [r.score.grade, r.score.score])}>
                    {r.score.grade}
                  </Grade>
                  <strong
                    style={{
                      flex: 1,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {r.plan.name}
                  </strong>
                  <span>{r.score.score}</span>
                </div>
                <Muted>
                  {r.plan.template_status} · v{r.plan.version}{" "}
                  {tx("· 高 {0} 中 {1} 低 {2}", [
                    r.score.count.high,
                    r.score.count.medium,
                    r.score.count.low,
                  ])}
                  {r.plan.ai_generated ? tx(" · AI 生成") : ""}
                </Muted>
              </Item>
            ))}
          </div>
        </Pane>
        }
        right={

        <Pane $wide={wide}>
          <Head>
            {tx("指摘（{0}）", [cur.plan.name])}
            <div>
              <Muted>
                {tx("{0} タスク · 種類を判定できないタスク {1} 件", [
                  cur.lint.tasks.length,
                  cur.lint.tasks.filter((t) => !t.kind).length,
                ])}
              </Muted>
            </div>
          </Head>
          <div className="body">
            {cur.lint.findings.length === 0 && (
              <div style={{ padding: 10 }}>{tx("指摘はありません。")}</div>
            )}
            {["high", "medium", "low"].map((sev) =>
              bySev(sev).length ? (
                <div key={sev}>
                  <div style={{ padding: "6px 10px 2px" }}>
                    <Muted>
                      {tx("重大度：")}
                      {SEVERITY_LABEL[sev]}
                    </Muted>
                  </div>
                  {bySev(sev).map((f) => {
                    const d = cur.decisions[f.rule_id];
                    return (
                      <Item
                        key={f.rule_id}
                        selected={finding && f.rule_id === finding.rule_id}
                        onClick={() => setRuleId(f.rule_id)}
                      >
                        <div
                          style={{
                            display: "flex",
                            gap: 8,
                            alignItems: "center",
                          }}
                        >
                          <Sev
                            sev={f.severity}
                            title={SEVERITY_LABEL[f.severity]}
                          >
                            {sevShort(f.severity)}
                          </Sev>
                          <span style={{ flex: 1 }}>
                            {f.rule_id} {f.title}
                          </span>
                          <Muted>{tx("{0} 件", [f.items.length])}</Muted>
                          {d && (
                            <Chip
                              tone={
                                d.status === "rejected" ? undefined : "done"
                              }
                            >
                              {STATUS_LABEL[d.status]}
                            </Chip>
                          )}
                        </div>
                      </Item>
                    );
                  })}
                </div>
              ) : null,
            )}
            <div style={{ padding: 10 }}>
              <Muted>
                {tx(
                  "スコア：100 − 高 15 × 件数 − 中 6 × 件数 − 低 2 × 件数（却下した指摘は除外）。A ≥ 90、B ≥ 75、C ≥ 60、D < 60。",
                )}
              </Muted>
            </div>
          </div>
        </Pane>
        }
      />
      </div>

      {finding && (
        <div style={{ marginTop: 12 }}>
          <Detail
            plan={cur.plan}
            finding={finding}
            decision={cur.decisions[finding.rule_id]}
            canDecide={canDecide}
            onDecide={onDecide}
            purpose={(state.planMeta[cur.plan.template_id] || {}).purpose}
            wide={wide}
          />
        </div>
      )}
    </Page>
  );
}

if (ensureLocale())
  layout(<LinterPage />, {
    pageTitle: tx("RP Companion - RP リンター"),
    navLayout: "auto",
  });
