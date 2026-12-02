# RP Companion for Splunk Enterprise Security

Splunk Enterprise Security（ES 8.6 以降）の Response Plan を、アナリストが迷わず進められる形で
表示するコンパニオン App です。RP をフローとして見せ、次にやるタスクを常に表示し、
対応の記録を構造化して素早く残せるようにします。

> 状態：開発初期（v0.5.x）。タスクの開始・完了・再開・担当変更とタスクノートを App から ES に書き込めます。
> 記録の正は ES で、どちらの画面で操作しても同じ履歴が残ります。

## できること

- **ワークスペース**（Investigation 単位）
  - 状況ペイン：RP の概要、履歴の横向きタイムライン、フェーズカードと選択フェーズの横向きフロー
    （並行・条件付き・他チーム待ち）
  - 作業ペイン：Next Action（手順・完了条件・関連サーチ・SOAR アクション）と記録欄（幅調整可）
  - 担当 Investigation 一覧、ES のアナリストキューのファインディングから「RP Companion で開く」
- **タスクのメタデータ**を App の KV に保存（推奨ロール、目安時間、並行グループ、条件、待ち、
  手順、完了条件、記録項目）。ES の RP は変更しません
- **RP リンター**（案A）：RP テンプレートをルールと辞書で判定（フェーズの誤配置、条件の埋没、前提順序、
  完了条件、順序、複合タスク、ロール、SOAR アクション、関連サーチ、目安時間）。品質スコア（A〜D）と
  修正案の差分レビュー（採用・編集して採用・却下）。メタデータの修正案は App の KV に保存。辞書は
  `rpc_lint_dictionary.conf` で調整可能
- **全体フロー図**：フェーズごとのレーンに、並行・条件・待ち・分岐・前提タスクと対応状況を表示し、
  リンターの指摘をタスクに重ねて表示（ワークスペースからオーバーレイで、RP リンターからテンプレート単位で）
- **マネージャー画面**（Dashboard Studio）：対応中の Investigation、RP の適用状況、完了・滞留タスク、
  Investigation ごとの進捗、担当者別の状況、RP の品質。Mission Control の履歴（`mc_history`）から集計
- **設定／診断**：ES・AI Toolkit・Cloud Connect・SOAR ペアリング・Second Opinion Triage の検出と、
  ログイン中ユーザーの権限チェック

- **App からのタスク操作**：開始・完了・再開・担当・タスクノートを、ES の Response タブと同じ API で ES に記録。
  関連サーチ、SOAR アクション、Playbook もタスクから実行可能（SOAR の権限が必要）
- **AI 支援**（AI Toolkit の `| ai`、任意）：RP の要約、Investigation に沿ったタスク解説、次の作業のおすすめと理由。
  ボタンを押すまで何も送らず、回答には AI 生成の表示と送信内容を付け、App の KV に保存して再利用
- **Second Opinion Triage 連携**（任意）：Investigation の Finding に対するトリアージ提案（判定・確信度・Urgency・
  エスカレーション・戦術・説明・対応ガイド）を表示

## 既知の問題

- **Gemini を使う AI Toolkit の接続では AI 機能が失敗します。** エラーは `Error in 'ai' command: 'messages'` です（AI Toolkit 6.1.0 で確認。AI Toolkit の内部で、LLM へ送る前に失敗しています）。設定／診断の「AITK の接続名」で動作する接続（OpenAI など）を選び、「接続テスト」で確認してください。空欄の場合は AI Toolkit の既定の接続が使われるため、既定が Gemini の接続だと同じエラーになります。

## 表示言語

画面は英語と日本語に対応しています。各画面右上の「English / 日本語」で切り替えます。選択はブラウザーに保存され（既定は英語）、Splunk Web も URL のロケール（`/en-US/`、`/ja-JP/`）で同じ言語になります。

## 必要な環境

- Splunk Enterprise Security 8.6 以降（Mission Control 公開 API）
- 利用者に `mc_history`・`mc_investigations` の検索権限
- 任意：AI Toolkit（Tier 1）、SOAR ペアリング（Tier 2）、
  [Second Opinion Triage](https://github.com/hidefujimori/hf-second-opinion-triage)

## ビルド

README.md の「Build」を参照してください。

## ライセンス

Apache License 2.0（[LICENSE](LICENSE)、[NOTICE](NOTICE)）
