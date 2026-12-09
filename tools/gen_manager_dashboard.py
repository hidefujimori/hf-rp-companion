# Generates the manager dashboards (Dashboard Studio) in Japanese and English:
#   app/rp_companion/default/data/ui/views/manager_ja.xml and manager_en.xml
# The "manager" view is a small page that opens the one matching the UI language.
# Run from the repository root: python3 tools/gen_manager_dashboard.py
import json
import re
Q = {
 "ds_inv": "`rpc_investigations` | where is_closed=0",
 "ds_tasks": "`rpc_task_state(2)`",
 "ds_progress": """`rpc_investigations`
| where is_closed=0
| join type=left max=1 investigation_guid [ search `rpc_task_state(2)` | stats sum(eval(if(status="Ended",1,0))) as done sum(eval(if(status="Started",1,0))) as active sum(stalled) as stalled by investigation_guid ]
| lookup rpc_plan_meta_lookup plan_id as rp_plan_id OUTPUT plan_name task_count lint_grade
| eval task_total=coalesce(tonumber(mvindex(task_count, 0)), 0)+coalesce(tonumber(mvindex(task_count, 1)), 0)+coalesce(tonumber(mvindex(task_count, 2)), 0)+coalesce(tonumber(mvindex(task_count, 3)), 0)+coalesce(tonumber(mvindex(task_count, 4)), 0)+coalesce(tonumber(mvindex(task_count, 5)), 0)
| eval task_count=if(task_total>0, task_total, null()), plan_name=mvjoin(plan_name, " / "), lint_grade=mvjoin(lint_grade, " / ")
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
# English text for the dashboard (Japanese -> English). Column names in the searches are
# translated by tq() with the same table.
EN = {
 "（不明）": "(unknown)", "未適用": "Not applied",
 "名前": "Name", "担当": "Owner", "状態": "Status", "RP 品質": "RP quality", "完了/全体": "Done/Total", "進捗": "Progress",
 "対応中": "In progress", "滞留": "Stalled", "更新": "Updated", "経過": "Elapsed", "目安": "Target", " 分": " min", "タスク": "Task",
 "担当者": "Owner", "担当 Investigation": "Investigations", "うち High 以上": "High or above", "うち RP 未適用": "Without RP",
 "割当タスク": "Assigned tasks", "完了": "Done", "クローズ率": "Close rate", "平均所要（分）": "Avg time (min)",
 "評価": "Grade", "点": "Score", "高": "High", "中": "Medium", "低": "Low", "タスク数": "Tasks", "判定日時": "Checked",
 "[English](manager?lang=en) ｜ 日本語": "English ｜ [日本語](manager?lang=ja)",
 "**Response Plan の進捗と滞留**　Mission Control の履歴（`mc_history`）から集計しています。行をクリックするとワークスペースを開きます。滞留＝目安時間 × 2 を超えて対応中のタスク（目安時間は RP Companion のメタデータ）。": "**Response plan progress and stalls**　Aggregated from Mission Control history (`mc_history`). Click a row to open the workspace. Stalled = a task in progress for more than twice its target time (target times come from RP Companion metadata).",
 "対応中の Investigation": "Open investigations", "RP 適用済み": "With RP", "RP 未適用（要対応）": "Without RP (action needed)",
 "完了タスク": "Tasks done", "滞留タスク": "Stalled tasks", "平均タスク所要": "Avg task time", "分": "min",
 "Investigation ごとの進捗": "Progress by investigation", "未完了の Investigation（Urgency 順）": "Open investigations (by urgency)",
 "担当者別の状況": "By owner", "割当タスク＝ES でタスクを開始した人（owner）。クローズ率＝完了 ÷ 割当": "Assigned tasks = tasks the person started in ES (owner). Close rate = done ÷ assigned",
 "RP の品質（RP リンター）": "Response plan quality (RP linter)", "RP 管理者が RP リンターを開いたときの判定結果": "Results from the last time an RP admin opened the RP linter",
 "マネージャー：進捗・滞留": "Manager: progress and stalls", "RP Companion – SOC マネージャー向けの進捗・滞留・担当者別の状況": "RP Companion – progress, stalls and owner workload for SOC managers",
 "期間（この期間に更新があった Investigation が対象）": "Period (investigations updated in this period)",
 "マネージャー": "Manager", "進捗・滞留・担当者別の状況": "Progress, stalls and workload by owner",
}

JA = r'[ぁ-んァ-ヶー一-龥（）／]'

def tq(q):
    # Translate Japanese column names and literals in SPL, longest first.
    for ja in sorted(EN, key=len, reverse=True):
        en = EN[ja]
        q = q.replace('"' + ja + '"', '"' + en + '"')
        bare = en if re.fullmatch(r'[A-Za-z_]+', en) else '"' + en + '"'
        q = re.sub(r'(?<!' + JA + r')(?<!")' + re.escape(ja) + r'(?!")(?!' + JA + r')', lambda m: bare, q)
    return q

def build(lang):
    T = (lambda s: EN.get(s, s)) if lang == 'en' else (lambda s: s)
    QL = {k: tq(v) if lang == 'en' else v for k, v in Q.items()}

    def search(q, chain=None):
        if chain:
            return {"type": "ds.chain", "options": {"extend": chain, "query": q}}
        return {"type": "ds.search", "options": {"query": q, "queryParameters": {"earliest": "$tr.earliest$", "latest": "$tr.latest$"}}}

    ds = {
        "ds_inv": search(QL["ds_inv"]),
        "ds_tasks": search(QL["ds_tasks"]),
        "ds_kpi_open": search("| stats count", "ds_inv"),
        "ds_kpi_rp": search('| where rp_count>0 | stats count', "ds_inv"),
        "ds_kpi_norp": search('| where rp_count=0 | stats count', "ds_inv"),
        "ds_kpi_done": search('| where status="Ended" | stats count', "ds_tasks"),
        "ds_kpi_stalled": search('| where stalled=1 | stats count', "ds_tasks"),
        "ds_kpi_avg": search('| where status="Ended" | stats avg(total_time_taken) as avg | eval avg=round(coalesce(avg,0)/60, 1)', "ds_tasks"),
        "ds_progress": search(QL["ds_progress"]),
        "ds_stalled": search(QL["ds_stalled"]),
        "ds_owner": search(QL["ds_owner"]),
        "ds_quality": {"type": "ds.search", "options": {"query": QL["ds_quality"]}},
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
        "v_title": {"type": "splunk.markdown", "options": {"markdown": (T("[English](manager?lang=en) ｜ 日本語") + "　　" + T("**Response Plan の進捗と滞留**　Mission Control の履歴（`mc_history`）から集計しています。行をクリックするとワークスペースを開きます。滞留＝目安時間 × 2 を超えて対応中のタスク（目安時間は RP Companion のメタデータ）。"))}},
        "v_open": single(T("対応中の Investigation"), "ds_kpi_open"),
        "v_rp": single(T("RP 適用済み"), "ds_kpi_rp"),
        "v_norp": single(T("RP 未適用（要対応）"), "ds_kpi_norp", color="#b26b00"),
        "v_done": single(T("完了タスク"), "ds_kpi_done"),
        "v_stalled": single(T("滞留タスク"), "ds_kpi_stalled", color="#c62828"),
        "v_avg": single(T("平均タスク所要"), "ds_kpi_avg", unit=T("分")),
        "v_progress": table(T("Investigation ごとの進捗"), "ds_progress", T("未完了の Investigation（Urgency 順）"), "/app/rp_companion/workspace?investigation=$row.ID.value$"),
        "v_owner": table(T("担当者別の状況"), "ds_owner", T("割当タスク＝ES でタスクを開始した人（owner）。クローズ率＝完了 ÷ 割当")),
        "v_stalled_tbl": table(T("滞留タスク"), "ds_stalled", None, "/app/rp_companion/workspace?investigation=$row.ID.value$"),
        "v_quality": table(T("RP の品質（RP リンター）"), "ds_quality", T("RP 管理者が RP リンターを開いたときの判定結果"), "/app/rp_companion/linter"),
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
        "title": T("マネージャー：進捗・滞留"),
        "description": T("RP Companion – SOC マネージャー向けの進捗・滞留・担当者別の状況"),
        "inputs": {"input_tr": {"type": "input.timerange", "title": T("期間（この期間に更新があった Investigation が対象）"), "options": {"token": "tr", "defaultValue": "-1y@d,now"}}},
        "dataSources": ds,
        "visualizations": viz,
        "layout": {
            "type": "grid",
            "globalInputs": ["input_tr"],
            "options": {"width": W},
            "structure": [{"item": k, "type": "block", "position": {"x": x, "y": y, "w": w, "h": h}} for k, x, y, w, h in layout_items],
        },
    }
    xml = '<dashboard version="2">\n  <label>' + T("マネージャー") + '</label>\n  <description>' + T("進捗・滞留・担当者別の状況") + '</description>\n  <definition><![CDATA[\n' + json.dumps(definition, ensure_ascii=False, indent=2) + '\n  ]]></definition>\n  <meta type="hiddenElements"><![CDATA[{"hideEdit": false, "hideOpenInSearch": false, "hideExport": false}]]></meta>\n</dashboard>\n'
    open(f'app/rp_companion/default/data/ui/views/manager_{lang}.xml', 'w').write(xml)
    print('ok', lang, len(xml))


for _lang in ('ja', 'en'):
    build(_lang)
