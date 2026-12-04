# 機体側の送信スクリプト

macOS で `agent-usage-headers`、`agent-usage-import`、`agent-usage-sync` を PATH に置く。取り込みには jq と curl、毎晩の同期には CodexBar の CLI も必要である。

- `agent-usage-headers` は `AGENT_USAGE_TOKEN_FILE` で指定したファイルを読む。既定は `~/.config/agent-usage/token.env`。ファイルには `AGENT_USAGE_CLIENT_ID=値` と `AGENT_USAGE_CLIENT_SECRET=値` を1行ずつ、引用符を付けずに書く。標準出力は認証情報を含む JSON なので、Claude Code の `otelHeadersHelper` と Codex の `headers_helper` に渡す。
- `agent-usage-import <採取ファイル>` は `YYYY-MM-DD_<機体名>_+0900_<claude|codex>.json` を受け取る。採取時刻には JSON の `updatedAt` を使い、機体名はヘッダーヘルパーから取得する。
- `agent-usage-sync` は `~/.local/share/agent-usage/backfill/` の採取を古い順に送り、全要求が成功したファイルを `imported/` に移す。続いて CodexBar から採取して送信し、ツールごとの成功日を `~/.local/state/agent-usage/` に保存する。採取日数は開始日と当日を含めて数える。

`bash test/client.test.sh` は合成の採取とローカルの応答を使い、ヘッダー、データの変換、413時の再送、同期状態を検証する。
