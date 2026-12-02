import { tx, txc, DATE_LOCALE } from "../../lib/i18n";
import React, { useEffect, useState } from "react";
import styled from "styled-components";
import Message from "@splunk/react-ui/Message";
import Button from "@splunk/react-ui/Button";
import TextArea from "@splunk/react-ui/TextArea";
import P from "@splunk/react-ui/Paragraph";
import { SEVERITY_LABEL } from "../../lib/lint/rules";
import { savePlanPurpose } from "../../lib/lint/store";
import { Card, Chip, Muted } from "../workspace/ui";
import {
  Head,
  Sev,
  sevShort,
  DiffTable,
  STATUS_LABEL,
  APPLY_NOTE,
} from "./parts";

// Bottom row: the finding (left) and the decision (right).
const Row = styled.div`
  display: grid;
  gap: 12px;
  grid-template-columns: ${(p) => (p.$wide ? "minmax(0, 1.7fr) minmax(300px, 1fr)" : "1fr")};
  align-items: start;
`;

export default function Detail({
  plan,
  finding,
  decision,
  canDecide,
  onDecide,
  purpose,
  wide,
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [purposeText, setPurposeText] = useState(purpose || "");
  const [msg, setMsg] = useState(null);
  useEffect(() => {
    setEditing(false);
    setMsg(null);
    setText(
      JSON.stringify(
        finding.items
          .filter((i) => i.apply && i.apply.type === "meta")
          .map((i) => ({
            task: i.target_name,
            target_id: i.target_id,
            patch: i.apply.patch,
          })),
        null,
        2,
      ),
    );
  }, [finding]);
  const types = [...new Set(finding.items.map((i) => (i.apply || {}).type))];
  const hasMeta = types.includes("meta");

  const decide = async (status) => {
    setMsg(null);
    try {
      let items = finding.items;
      if (status === "edited") {
        const edited = JSON.parse(text);
        if (!Array.isArray(edited))
          throw new Error(tx("配列の形式で入力してください"));
        const byId = Object.fromEntries(
          edited.map((e) => [e.target_id, e.patch]),
        );
        items = finding.items
          .filter(
            (i) => !(i.apply && i.apply.type === "meta") || byId[i.target_id],
          )
          .map((i) =>
            i.apply && i.apply.type === "meta"
              ? { ...i, apply: { ...i.apply, patch: byId[i.target_id] } }
              : i,
          );
      }
      if (finding.rule_id === "P-01" && status !== "rejected") {
        if (!purposeText.trim()) throw new Error(tx("目的を入力してください"));
        await savePlanPurpose(plan, purposeText.trim());
      }
      const rec = await onDecide(finding, status, items);
      setMsg({
        type: "success",
        text: tx("{0}しました{1}。", [
          STATUS_LABEL[status],
          rec.applied_task_ids && rec.applied_task_ids.length
            ? tx("（{0} タスクのメタデータを更新）", [
                rec.applied_task_ids.length,
              ])
            : "",
        ]),
      });
      setEditing(false);
    } catch (e) {
      setMsg({ type: "error", text: e.message });
    }
  };

  return (
    <Row $wide={wide}>
      <Card>
        <Head>
          <Sev sev={finding.severity} title={SEVERITY_LABEL[finding.severity]}>
            {sevShort(finding.severity)}
          </Sev>{" "}
          {finding.rule_id} {finding.title}{" "}
          {decision && (
            <Chip tone={decision.status === "rejected" ? undefined : "done"}>
              {STATUS_LABEL[decision.status]}
            </Chip>
          )}
        </Head>
        <div style={{ padding: 10 }}>
          <P style={{ margin: "0 0 8px" }}>{finding.message}</P>
          <DiffTable>
            <thead>
              <tr>
                <th style={{ width: "24%" }}>{tx("対象")}</th>
                <th className="cur">{tx("現状")}</th>
                <th className="new">{tx("修正案")}</th>
              </tr>
            </thead>
            <tbody>
              {finding.items.map((i) => (
                <tr key={i.target_id + (i.current || "")}>
                  <td>
                    {i.target_name}
                    {i.phase_name && (
                      <div>
                        <Muted>{i.phase_name}</Muted>
                      </div>
                    )}
                  </td>
                  <td className="cur">{i.current}</td>
                  <td className="new">
                    {i.proposed}
                    <div style={{ marginTop: 4 }}>
                      <Muted>
                        {i.reason}
                        {i.evidence && i.evidence.excerpt
                          ? tx(" 根拠：{0}「{1}」", [
                              i.evidence.field,
                              String(i.evidence.excerpt).slice(0, 120),
                            ])
                          : tx(" 根拠：{0}", [(i.evidence || {}).field || ""])}
                      </Muted>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </DiffTable>
        </div>
      </Card>
      <Card>
        <Head>{tx("対応の判断")}</Head>
        <div style={{ padding: 10 }}>
          <div>
            {types.map((t) => (
              <div key={t}>
                <Muted>
                  {tx("反映方法：")}
                  {APPLY_NOTE[t] || t}
                </Muted>
              </div>
            ))}
          </div>
          {finding.rule_id === "P-01" && canDecide && (
            <div style={{ marginTop: 8 }}>
              <Muted>{tx("目的と使う場面")}</Muted>
              <TextArea
                rowsMin={3}
                value={purposeText}
                onChange={(e, { value }) => setPurposeText(value)}
              />
            </div>
          )}
          {editing && (
            <div style={{ marginTop: 8 }}>
              <Muted>
                {tx(
                  "反映するメタデータ（JSON）。不要なタスクは行ごと削除できます。",
                )}
              </Muted>
              <TextArea
                rowsMin={10}
                rowsMax={30}
                value={text}
                onChange={(e, { value }) => setText(value)}
              />
            </div>
          )}
          {canDecide ? (
            <div
              style={{
                display: "flex",
                gap: 8,
                marginTop: 10,
                flexWrap: "wrap",
              }}
            >
              <Button
                appearance="primary"
                label={txc("button", "採用")}
                onClick={() => decide("accepted")}
              />
              {hasMeta && !editing && (
                <Button
                  appearance="secondary"
                  label={tx("編集して採用")}
                  onClick={() => setEditing(true)}
                />
              )}
              {editing && (
                <Button
                  appearance="primary"
                  label={tx("編集内容で採用")}
                  onClick={() => decide("edited")}
                />
              )}
              <Button
                appearance="secondary"
                label={txc("button", "却下")}
                onClick={() => decide("rejected")}
              />
              <Button
                appearance="subtle"
                label={tx("フロー図で確認")}
                to={`flow?plan=${encodeURIComponent(plan.id)}`}
              />
            </div>
          ) : (
            <div style={{ marginTop: 10 }}>
              <Muted>
                {tx(
                  "採否の判断には RP 管理者（rpc_rp_admin）または admin ロールが必要です。",
                )}
              </Muted>
            </div>
          )}
          {decision && (
            <div style={{ marginTop: 6 }}>
              <Muted>
                {STATUS_LABEL[decision.status]}
                {tx("：")}
                {decision.decided_by}{" "}
                {new Date(decision.decided_at * 1000).toLocaleString(
                  DATE_LOCALE,
                )}
              </Muted>
            </div>
          )}
          {msg && <Message type={msg.type}>{msg.text}</Message>}
        </div>
      </Card>
    </Row>
  );
}
