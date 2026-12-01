# Generates app/rp_companion/default/data/ui/views/manager.xml (Dashboard Studio).
# Run from the repository root: python3 tools/gen_manager_dashboard.py
import json
Q = {
 "ds_inv": "`rpc_investigations` | where is_closed=0",
 "ds_tasks": "`rpc_task_state(2)`",
 "ds_progress": """`rpc_investigations`
| where is_closed=0
| join type=left max=1 investigation_guid [ search `rpc_task_state(2)` | stats sum(eval(if(status="Ended",1,0))) as done sum(eval(if(status="Started",1,0))) as active sum(stalled) as stalled by investigation_guid ]
| eval rp_plan_id=mvindex(rp_plan_id, 0)
| lookup rpc_plan_meta_lookup plan_id as rp_plan_id OUTPUT plan_name task_count lint_grade
| fillnull value=0 done active stalled
| eval progress=if(rp_count>0 AND task_count>0, round(done/task_count*100, 0)."%", "—"), rp=if(rp_count>0, coalesce(plan_name, "（不明）"), "未適用"), tasks=if(rp_count>0, done."/".coalesce(task_count, "?"), "—"), urgency_rank=case(urgency="critical",1,urgency="high",2,urgency="medium",3,urgency="low",4,true(),5), updated=strftime(updated, "%m/%d %H:%M")
| sort urgency_rank, - stalled, investigation_id
| table investigation_id name owner urgency status_name rp lint_grade tasks progress active stalled updated
| rename investigation_id as ID, name as 名前, owner as 担当, urgency as Urgency, status_name as 状態, rp as "Response Plan", lint_grade as "RP 品質", tasks as "完了/全体", progress as 進捗, active as 対応中, stalled as 滞留, updated as 更新""",
 "ds_stalled": """`rpc_task_state(2)`
| where stalled=1
| eval 経過=elapsed_min." 分", 目安=est_minutes." 分"
| sort - elapsed_min
| table investigation_id task_name owner 経過 目安
| rename investigation_id as ID, task_name as タスク, owner as 担当""",
 "ds_owner": """`rpc_investigations`
| where is_closed=0
| stats count as inv_count sum(eval(if(urgency="critical" OR urgency="high", 1, 0))) as inv_high sum(eval(if(rp_count=0, 1, 0))) as inv_no_rp by owner
| append [ search `rpc_task_state(2)` | where isnotnull(owner) AND owner!="" | stats count as assigned sum(eval(if(status="Ended", 1, 0))) as closed sum(eval(if(status="Started", 1, 0))) as active sum(stalled) as stalled avg(eval(if(status="Ended", total_time_taken, null()))) as avg_sec by owner ]
| stats max(*) as * by owner
| fillnull value=0 inv_count inv_high inv_no_rp assigned closed active stalled
| eval close_rate=if(assigned>0, round(closed/assigned*100, 0)."%", "—"), avg_min=if(isnotnull(avg_sec), round(avg_sec/60, 1), "—")
| sort - stalled, - inv_count
| table owner inv_count inv_high inv_no_rp assigned closed close_rate active stalled avg_min
| rename owner as 担当者, inv_count as "担当 Investigation", inv_high as "うち High 以上", inv_no_rp as "うち RP 未適用", assigned as 割当タスク, closed as 完了, close_rate as クローズ率, active as 対応中, stalled as 滞留, avg_min as "平均所要（分）\"""",
 "ds_quality": """| inputlookup rpc_plan_meta_lookup
| where isnotnull(lint_grade)
| eval checked=strftime(lint_run_at, "%m/%d %H:%M")
| sort lint_score
| table plan_name template_status lint_grade lint_score lint_high lint_medium lint_low task_count checked
| rename plan_name as "Response Plan", template_status as 状態, lint_grade as 評価, lint_score as 点, lint_high as 高, lint_medium as 中, lint_low as 低, task_count as タスク数, checked as 判定日時""",
}
Q["ds_owner"]=Q["ds_owner"].replace('"平均所要（分）\\"','"平均所要（分）"')
json.dump(Q, open('/tmp/rpc-queries.json','w'), ensure_ascii=False, indent=1)

def search(q, chain=None):
    if chain:
        return {"type": "ds.chain", "options": {"extend": chain, "query": q}}
    return {"type": "ds.search", "options": {"query": q, "queryParameters": {"earliest": "$tr.earliest$", "latest": "$tr.latest$"}}}

ds = {
    "ds_inv": search(Q["ds_inv"]),
    "ds_tasks": search(Q["ds_tasks"]),
    "ds_kpi_open": search("| stats count", "ds_inv"),
    "ds_kpi_rp": search('| where rp_count>0 | stats count', "ds_inv"),
    "ds_kpi_norp": search('| where rp_count=0 | stats count', "ds_inv"),
    "ds_kpi_done": search('| where status="Ended" | stats count', "ds_tasks"),
    "ds_kpi_stalled": search('| where stalled=1 | stats count', "ds_tasks"),
    "ds_kpi_avg": search('| where status="Ended" | stats avg(total_time_taken) as avg | eval avg=round(coalesce(avg,0)/60, 1)', "ds_tasks"),
    "ds_progress": search(Q["ds_progress"]),
    "ds_stalled": search(Q["ds_stalled"]),
    "ds_owner": search(Q["ds_owner"]),
    "ds_quality": {"type": "ds.search", "options": {"query": Q["ds_quality"]}},
}

def single(title, dsid, unit=None, color=None):
    o = {"type": "splunk.singlevalue", "title": title, "dataSources": {"primary": dsid}, "options": {"majorFontSize": 40}}
    if unit: o["options"]["unit"] = unit
    if color: o["options"]["majorColor"] = color
    return o

def table(title, dsid, desc=None, drill=None):
    o = {"type": "splunk.table", "title": title, "dataSources": {"primary": dsid}, "options": {"count": 20}}
    if desc: o["description"] = desc
    if drill:
        o["eventHandlers"] = [{"type": "drilldown.customUrl", "options": {"url": drill, "newTab": False}}]
    return o

viz = {
    "v_title": {"type": "splunk.markdown", "options": {"markdown": "**Response Plan の進捗と滞留**　Mission Control の履歴（`mc_history`）から集計しています。行をクリックするとワークスペースを開きます。滞留＝目安時間 × 2 を超えて対応中のタスク（目安時間は RP Companion のメタデータ）。"}},
    "v_open": single("対応中の Investigation", "ds_kpi_open"),
    "v_rp": single("RP 適用済み", "ds_kpi_rp"),
    "v_norp": single("RP 未適用（要対応）", "ds_kpi_norp", color="#b26b00"),
    "v_done": single("完了タスク", "ds_kpi_done"),
    "v_stalled": single("滞留タスク", "ds_kpi_stalled", color="#c62828"),
    "v_avg": single("平均タスク所要", "ds_kpi_avg", unit="分"),
    "v_progress": table("Investigation ごとの進捗", "ds_progress", "未完了の Investigation（Urgency 順）", "/app/rp_companion/workspace?investigation=$row.ID.value$"),
    "v_owner": table("担当者別の状況", "ds_owner", "割当タスク＝ES でタスクを開始した人（owner）。クローズ率＝完了 ÷ 割当"),
    "v_stalled_tbl": table("滞留タスク", "ds_stalled", None, "/app/rp_companion/workspace?investigation=$row.ID.value$"),
    "v_quality": table("RP の品質（RP リンター）", "ds_quality", "RP 管理者が RP リンターを開いたときの判定結果", "/app/rp_companion/linter"),
}
W = 1440
layout_items = [
    ("v_title", 0, 0, W, 50),
    ("v_open", 0, 50, 240, 110), ("v_rp", 240, 50, 240, 110), ("v_norp", 480, 50, 240, 110),
    ("v_done", 720, 50, 240, 110), ("v_stalled", 960, 50, 240, 110), ("v_avg", 1200, 50, 240, 110),
    ("v_progress", 0, 160, W, 340),
    ("v_owner", 0, 500, 900, 300), ("v_stalled_tbl", 900, 500, 540, 300),
    ("v_quality", 0, 800, W, 320),
]
definition = {
    "title": "マネージャー：進捗・滞留",
    "description": "RP Companion – SOC マネージャー向けの進捗・滞留・担当者別の状況",
    "inputs": {"input_tr": {"type": "input.timerange", "title": "期間（この期間に更新があった Investigation が対象）", "options": {"token": "tr", "defaultValue": "-1y@d,now"}}},
    "dataSources": ds,
    "visualizations": viz,
    "layout": {
        "type": "grid",
        "globalInputs": ["input_tr"],
        "options": {"width": W},
        "structure": [{"item": k, "type": "block", "position": {"x": x, "y": y, "w": w, "h": h}} for k, x, y, w, h in layout_items],
    },
}
xml = '<dashboard version="2">\n  <label>マネージャー</label>\n  <description>進捗・滞留・担当者別の状況</description>\n  <definition><![CDATA[\n' + json.dumps(definition, ensure_ascii=False, indent=2) + '\n  ]]></definition>\n  <meta type="hiddenElements"><![CDATA[{"hideEdit": false, "hideOpenInSearch": false, "hideExport": false}]]></meta>\n</dashboard>\n'
open('app/rp_companion/default/data/ui/views/manager.xml', 'w').write(xml)
print('ok', len(xml))
