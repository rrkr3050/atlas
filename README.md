# 開発マップ / Dev Atlas

複数のアプリを構成図で眺め、選んだアプリ・レイヤー・機能の情報を添えて Orca に実装を依頼するローカルアプリです。React Flow + TypeScript と FastAPI で動きます。

## まず使う（Windows）

1. ZIP を展開し、`start.ps1` があるフォルダで PowerShell を開きます。Python 3.11 以上が必要です。
2. `powershell -NoProfile -ExecutionPolicy Bypass -File .\start.ps1` を実行します。このコマンドの実行プロセスだけでスクリプトを許可します。会社や学校の運用でスクリプトが制限されている場合は、下の手動手順を使ってください。
3. [http://127.0.0.1:8000/](http://127.0.0.1:8000/) を開きます。終了はターミナルで Ctrl+C。

初回起動で Python の依存をインストールします。ZIP にはビルド済みの画面が入っているため、試すだけなら Node.js は不要です。画面を作り直す場合は Node.js 22.12 以上を入れ、`start.ps1 -Rebuild` を使ってください。macOS/Linux は `sh start.sh`、画面も再ビルドする場合は `sh start.sh --rebuild`。

### スクリプトを使わず起動

```powershell
py -3 -m venv .venv
& .\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
& .\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --no-proxy-headers
```

## 使い方

- 全体 → アプリのレイヤー → 機能へ。キャンバスで対象を選び、画面の階層ボタンやキャンバスのズームで掘り下げます。右側のパンくずが、依頼を送る実際の対象です。
- 依頼欄は普段どおり書けば OK。関連パス・依存関係・スコープをサーバーが最新の定義から補い、Orca へ渡す全文を確認・コピーできます。設定前には実行されません。
- 起動直後の `allinone`・レシピ・AC Ranking は架空の構成例です。実際のコードを読み取った結果ではありません。

## 自分のプロジェクトを登録

1. `examples/workspace.example.json` をプロジェクト直下の `workspace.local.json` にコピーします。
2. `repositories` に登録したいリポジトリの絶対パスを入れます。Windows の JSON では `C:/Users/名前/dev/allinone` のように `/` が便利です。
3. 各リポジトリのルートに `arch.yaml` または `nodes.json` を置きます。`examples/` の構成例をコピーして、ID・親子関係・関連パス・依存エッジを実物に合わせて変更します。ノード ID は登録全体で重複させず、依存エッジには参照先のノード ID を指定します。
4. アプリを再起動してから、画面の再読み込みで表示を確認します。対象の定義だけを直した場合は、画面から再読込します。

構成図は定義ファイルが正本です。ソースを自動解析して常時更新する機能はありません。実装後に Orca へ「変更した設計に合わせて、このリポジトリの arch.yaml も更新」と頼めば、変更を一緒にレビューできます。

## Orca を起動する

1. Orca デスクトップで対象リポジトリを開き、使うエージェントを有効にします。PowerShell または Orca のシェルで `orca agent installed` を実行し、実際のエージェント ID を確認してください。
2. `workspace.local.json` の `orca.argv` を確認します。例は公式 CLI の `orca agent launch --agent claude --worktree … --prompt … --json` を使用し、Codex は選びません。`claude` は例なので、使うエージェントに置き換えてください。起動するターミナルで `orca` が見つからなければ、ネイティブの Orca CLI までのフルパスを引数の先頭に書きます。
3. `orca.enabled` を `true` にしてサーバーを再起動し、対象プロジェクトとプレビューを確認して、画面から明示的に Orca へ送ります。`{worktree}` と `{prompt}` はアプリ側が補います。

CLI が成功した状態は「Orca への引き渡し成功」です。依頼した実装の完了ではありません。実行エージェントの権限・利用枠は Orca 側のままです。ローカル限定で起動し、ネットワークに公開しないでください。図のファイルパスと説明はプロンプトの参考情報であり、Orca をファイル単位で隔離する権限制限ではありません。

[Orca 公式 CLI 仕様](https://orca.dev/docs/cli/reference)

## 開発

`frontend/` で `npm ci` と `npm run build`。開発サーバーは `npm run dev`。バックエンドは別ターミナルから起動します。テストの詳細と設定の例は `backend/` と `examples/` を参照。


- フロントエンド: `npm test`（`frontend/` 内）。
- バックエンド: `python -m pip install -r backend/requirements-dev.txt` の後、`python -m unittest discover -s backend/tests -v`（プロジェクト直下）。
- ブラウザ動作: デモ設定でサーバーを起動し、Playwright を入れて `python tests/browser_smoke.py`。Orca は実行しません。
