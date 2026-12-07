# 機体側の送信スクリプト

macOSで`agent-usage-headers`，`agent-usage-import`，`agent-usage-sync`をPATHに置く．取り込みにはjqとcurl，毎晩の同期にはCodexBarのCLIも必要である．

- `agent-usage-headers`は`AGENT_USAGE_TOKEN_FILE`で指定したファイルを読む．既定は`~/.config/agent-usage/token.env`．ファイルには`AGENT_USAGE_CLIENT_ID=値`と`AGENT_USAGE_CLIENT_SECRET=値`を1行ずつ，引用符を付けずに書く．標準出力は認証情報を含むJSONなので，Claude Codeの`otelHeadersHelper`とCodexの`headers_helper`に渡す．

保存済みの採取は`YYYY-MM-DD_<機体名>_+0900_<claude|codex>.json`の名前で`~/.local/share/agent-usage/backfill/`に置く．手動で1件取り込むには`agent-usage-import <採取ファイル>`を使う．
