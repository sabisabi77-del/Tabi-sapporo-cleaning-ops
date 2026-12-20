# tabitabiLife 札幌23室 清掃システム — 独立デプロイ手順（Render 24時間稼働）

バリ（BoBos 1 / Echo）とは**完全に独立したアプリ・URL・データベース・LINE Bot**として運用します。

## 初期ログインパスコード（Renderの Environment でいつでも変更可能）
- **総合管理者（Koji / Miri）**: `tabee2026`（全機能・LINE設定・報酬CSV閲覧可）
- **現場リーダー**: `manager2026`（清掃予定・写真検品・AI採点のみ／報酬・LINE設定は非表示）
- **現場清掃員**: `clean2026`（スマホ完了報告モードのみ）

---

## デプロイ手順（3ステップ）

### 1. GitHub に日本専用プライベートリポジトリを作成
1. GitHub で新しい **Private** リポジトリを作成（例：`Tabi-sapporo-cleaning-ops`）
2. `02-sapporo-cleaning-upload` フォルダ内のファイル・フォルダをすべてドラッグ＆ドロップして Commit

### 2. Render で新規 Blueprint デプロイ
1. Render 管理画面 → **New +** → **Blueprint**
2. 作成した `Tabi-sapporo-cleaning-ops` を選択 → **Apply**
3. `tabee-sapporo-cleaning-ops` が自動起動します（Starter 24時間稼働 + 1GB永続ディスク `/var/data`）

### 3. 日本専用の LINE公式アカウントを新規作成して接続
> **重要**: バリ用の `BoBos Ops AI` (`@756yrtoz`) とは**別のLINE公式アカウント**（例：`tabitabiLife 札幌清掃AI`）を作成してください。
1. 新しいLINE公式アカウントを作成し、Messaging API を有効化
2. Webhook URL に `https://<あなたの札幌Render URL>/api/line/webhook` を設定 → **Webhookの利用をオン**
3. 札幌アプリの「LINE接続＆メンバー登録」タブ（総合管理者ログイン時のみ表示）に `Channel secret` と `Channel access token` を保存
4. 札幌清掃チームのグループLINEに新しいBotを招待（初期状態は `owner_only` のため、グループへ勝手に返信・通知はされません）
