# 接続部分と必要な権限

作って動かすまでに通る接続部分と、それぞれに必要な権限・確認の方法をまとめる。この repo は public なので、実際の account の中身（既存の資源・ID・token の名前）は書かない。確認の結果は、所有者の private な記録に置く。

| # | 接続部分 | 必要な権限・前提 | 確認の方法 | 誰が持つ |
|---|---|---|---|---|
| C1 | GitHub の repo の作成と push | `gh` の token の `repo` scope | `gh auth status` | agent |
| C2 | Worker の deploy・D1 の作成と migration・custom domain | wrangler の OAuth の `workers_scripts:write`・`d1:write`・`workers_routes:write`・`zone:read`・`ssl_certs:write`・`account:read` | devshell の中で `wrangler whoami` | 最初の `wrangler login` の同意は user、以後は agent |
| C3 | Access の app・policy・service token の作成 | Cloudflare API の `Access: Apps and Policies Write`・`Access: Service Tokens Write`（Cloudflare の公式 MCP の OAuth で可） | API の spec の検索と、読み取りの要求 | agent |
| C4 | Access のログイン | Zero Trust の組織と、IdP（GitHub か OTP）が設定済み | `GET /accounts/{id}/access/identity_providers` | 既存 |
| C5 | custom domain の zone | 使う domain の zone が Cloudflare で active | `GET /zones?name=<domain>` | 既存 |
| C6 | Workers の plan | Free は CPU 10ms／要求、D1 の書き込み 10 万行／日。Codex の 1 回 約1MB の要求を受けるには Paid が必要になりうる | Cloudflare の limits の文書と、deploy 後の CPU 時間の観測 | 契約の変更は user（API では有料の plan を作れない） |
| C7 | service token を各機体に配る | agenix の recipients に全機体の鍵がある。暗号化は既存の機体で行う | dotfiles の `secrets/secrets.nix` | agent |
| C8 | 各機体への反映 | `darwin-switch`（`sudo darwin-rebuild`）。agent が実行するには NOPASSWD が必要 | `sudo -n -l` | Mac Studio は agent、MacBook Air は user（SSH の経路が未確認） |
| C9 | Claude Code の送信の設定 | dotfiles の `claude/settings.json` を書き換えて push できる | ― | agent |
| C10 | Codex の送信の設定 | dotfiles の `codex/config.toml`（全 `CODEX_HOME` が共有する） | ― | agent |
| C11 | project と起動ID の付与 | dotfiles の agent-switch の shim | ― | agent |
| C12 | 実装を担う Codex | `cx personal` の account で、hc の端末として起動する | 起動後の画面の表示 | agent |
| C13 | 実装を担う Claude Code のログイン | Claude Code のサインインの期限 | `claude -p` の警告 | 再ログインは user |
