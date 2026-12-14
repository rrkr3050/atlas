# 開発マップ：API と設定

アプリ直下から次のコマンドで起動します。Python 3.11 以上を使用してください。

```sh
python -m pip install -r backend/requirements.txt
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --no-proxy-headers
```

画面をビルドしてある場合は同じアドレスで静的ファイルも配信します。Vite 開発サーバーは 5173 番ポートを使用します。LAN・インターネット向けの認証はありません。外部公開やポート転送は行わず、信頼できるローカル環境で単一ワーカーとして起動してください。

## 自分のコードを登録する

1. アプリ直下に `workspace.local.json` を作る（`examples/workspace.example.json` をコピーしても可）。別ファイルを指定する場合は環境変数 `ARCH_CANVAS_CONFIG` に設定ファイルのパスを入れます。
2. `repositories` に **信頼するリポジトリだけ** を列挙してください。相対パスの基準は設定ファイルのあるフォルダです。JSON 内の Windows パスには `C:/...` が使えます。
3. 各リポジトリに `arch.yaml` または `nodes.json` を置きます。両方あれば YAML 優先です。定義がないリポジトリを自動でスキャンすることはありません。設定の変更も定義の変更も次の API リクエストから読み直します。表示を更新するには画面で再読込してください。
4. 下例のように、最初はプレビューとコピーだけで対象範囲を確認してください。デモ内のファイルパスは架空です。デモを1つだけコピーする場合、他のアプリに依存するエッジを削除してください。

```json
{"repositories":["C:/dev/my-app"]}
```

### 最小の arch.yaml

```yaml
nodes:
  - id: my-app
    kind: app
    label: 自分のアプリ
    paths: [src]
  - id: my-app.gui
    kind: layer
    parentId: my-app
    layerType: gui
    label: GUI
    paths: [src/views]
  - id: my-app.timeline
    kind: feature
    parentId: my-app.gui
    label: タイムライン
    description: 新着を上に表示する
    paths: [src/views/Timeline.tsx]
    targets: [my-app.events]
  - id: my-app.events
    kind: external
    label: 共有API
```

JSON も同じ構造です。IDはグラフ全体で一意にします。先頭は英数字、残りは英数字または `_ : / . -` です。日本語は label・description・paths で使えます。各ファイルには必ず app が必要です。外部ノードは親なし、参照専用。親子関係は同じリポジトリ内の app → layer → feature に限定します。paths にはリポジトリ起点の相対パスだけを指定し、絶対パス・親フォルダ参照・外部へのシンボリックリンクは拒否します。存在しないパスは新規ファイルの候補になり得るため、グラフ取得時に警告とし、起動自体は止めません。

依存関係は各ノードの `targets` か、トップレベルの `edges: [{source: my-app.timeline, target: my-app.events, label: 取得}]` で指定。異なるリポジトリをまたぐエッジも可能です。エッジは入力元 → 出力先。上位のノード選択時は、その配下と外部をまたぐ依存もプロンプトに入ります。

## 実行時の注意

- `workspace.local.json` はローカルの信頼済み設定です。リポジトリの構成定義では実行ファイルを指定できません。設定変更はコード変更と同様にレビューしてください。
- `orca.enabled` の既定値は false です。実行時は手動で有効化し、標準の [Orca CLI](https://orca.dev/docs/cli/reference) が有効か、対象リポジトリが登録済みか、指定プロバイダーを使えるかを確認します。例の `claude` は利用可能なプロバイダーに置き換えてください。GUI の実行操作は外部のエージェントに依頼と対象情報を渡し、そのエージェントが実ファイルを変更することがあります。パス指定はプロンプト上の制約で、OS のアクセス制御ではありません。
- 先頭はネイティブ実行ファイルの絶対パスか PATH 上のコマンド名です。`.cmd` や `.bat` は使用不可。引数はシェルを介さず配列のまま渡します。シェルやコード文字列を評価する引数にプロンプトを渡さないでください。
- 単独の引数として `{worktree}` → `path:<リポジトリ絶対パス>`、`{repo}` → 絶対パス、`{prompt}` → 確認済み全文、`{promptFile}` → 一時UTF-8ファイルのパスを使用できます。`{prompt}` と `{promptFile}` のどちらも指定しなければ、標準入力へUTF-8で渡します。ファイルはCLI終了時に消去するため、CLI自身が終了前に読み込む方式が必要です。引数渡しの内容はOSのプロセス一覧に載り得ます。機密は含めないでください。
- 各プロセスは選んだアプリのリポジトリ直下を作業ディレクトリとします。CLI 呼び出し中は同じリポジトリへの二重送信を拒否しますが、CLI終了後にOrca側のタスクが続く場合があります。タイムアウトや通信断があったら再送前にOrca側の状態を確認してください。結果は最大50件、各64KiB分をサーバーのメモリ内に保持します。サーバー再起動後の再取得はできません。
- 送られるのは構成メタデータと入力した依頼で、バックエンドは対象のソースファイルの本文を読みません。各リポジトリの定義も信頼できるか見直してください。

## API とテスト

- GET `/api/health`、GET `/api/graph`
- POST `/api/prompt`: JSON `{"nodeId":"my-app.gui","message":"配色の確認"}` → `{prompt}`
- POST `/api/dispatch`: 上記に `execute: false` を追加してプレビュー。実行時には `execute: true` と `expectedPrompt` に確認したプロンプト全文が必要です。不一致なら409になります。
- GET `/api/jobs/{jobId}`: `running` / `succeeded` / `failed` / `timed_out`。判定はCLI呼び出しに対するもので、コード変更が正しいことを保証しません。

```sh
python -m pip install -r backend/requirements-dev.txt
python -m unittest discover -s backend/tests -v
```

テストでは一時フォルダと疑似CLIを使います。実際のOrcaや有料プロバイダーに依頼は送りません。
