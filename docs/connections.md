# 接続部分と必要な権限

作って動かすまでに通る接続部分と，それぞれに必要な権限・確認の方法をまとめる．このrepoはpublicなので，実際のaccountの中身（既存の資源・ID・tokenの名前）は書かない．確認の結果は，所有者のprivateな記録に置く．ただし，D1のID・custom domain・Accessのteam domain・audは，plan.mdのD2の決定で公開する設定値として，repoの設定ファイルに書く．

| # | 接続部分 | 必要な権限・前提 | 確認の方法 | 誰が持つ |
|---|---|---|---|---|
| C1 | GitHubのrepoの作成とpush | `gh`のtokenの`repo` scope | `gh auth status` | agent |
| C2 | Workerのdeploy・D1の作成とmigration・custom domain・secret | cf CLIのOAuthの`account:read`・`user:read`・`workers:write`・`workers_scripts:write`・`d1:write`・`workers_routes:write`・`zone:read`・`ssl_certs:write`・`workers_observability:read`・`workers_observability:write`・`workers_tail:read`．cfは既定で全製品のscopeを求めるので，`cf auth login --scopes`でこの一覧に絞る | devshellの中で`cf auth whoami` | 最初の`cf auth login`の同意はuser，以後はagent |
| C3 | Accessのapp・policy・service tokenの作成 | Cloudflare APIの`Access: Apps and Policies Write`・`Access: Service Tokens Write`（Cloudflareの公式MCPのOAuthで可） | APIのspecの検索と，読み取りの要求．書き込みの権限は，資源を作りうる要求を送って確かめない（空のbodyのPOSTでもservice tokenが作られた）．service tokenの作成と削除が通ること，appの作成が認可を通って入力の検証で断られることは確かめ済み | agent |
| C4 | Accessのログイン | Zero Trustの組織と，IdP（GitHubかOTP）が設定済み | `GET /accounts/{id}/access/identity_providers` | 既存 |
| C5 | custom domainのzone | 使うdomainのzoneがCloudflareでactive | `GET /zones?name=<domain>` | 既存 |
| C6 | Workersのplan | FreeはCPU 10ms／要求，D1の書き込み10万行／日，1回の起動のquery 50個．Codexの1回1.0〜1.6MBの要求を受けるにはPaidが必要になりうる | Cloudflareのlimitsの文書と，deploy後のCPU時間の計測（C14） | 契約の変更はuser（APIでは有料のplanを作れない） |
| C7 | service tokenを各機体に配る | agenixのrecipientsに全機体の鍵がある．暗号化は既存の機体で行う | dotfilesの`secrets/secrets.nix` | agent |
| C8 | 各機体への反映 | `darwin-switch`（`sudo darwin-rebuild`）．agentが実行するにはNOPASSWDが必要 | `sudo -n -l` | Mac Studioはagent，MacBook Airはuser（SSHの経路が未確認） |
| C9 | Claude Codeの送信の設定 | dotfilesの`claude/settings.json`を書き換えてpushできる | ― | agent |
| C10 | Codexの送信の設定 | dotfilesの`codex/config.toml`（全`CODEX_HOME`が共有する） | ― | agent |
| C11 | projectと起動IDの付与 | dotfilesのagent-switchのshim | ― | agent |
| C12 | 実装を担うCodex | `cx personal`のaccountで，hcの端末として起動する | 起動後の画面の表示 | agent |
| C13 | 実装を担うClaude Codeのログイン | Claude Codeのサインインの期限 | `claude -p`の警告 | 再ログインはuser |
| C14 | WorkerのCPU時間とD1の書き込み行数の計測 | Workers Logsを有効にしたWorkerと，cfのOAuth（`cf observability tail --worker`，後からは`cf o11y telemetry query`）．D1の`meta.rows_written` | 合成の要求を送り，logを読む | agent |
| C15 | 復号したservice tokenの読み取り | agenixの復号先のファイルを，userの対話のプロセスとlaunchdのjobが読める（`owner`・`mode`） | `darwin-switch`の後に，headerを出すスクリプトを両方の経路で実行する | agent（Mac Studio），user（MacBook Air） |
| C16 | 本番のダッシュボードの確認 | userのChromeがAccessのGitHubのログインを済ませている．同意の画面・パスワード・2段階認証はuserが行う | agentがChromeで開く | agent，止まればuser |
| C17 | 毎晩の取り込み | 各機体にCodexBarのCLI（`codexbar`）があり，タイムゾーンが+0900 | `codexbar --version`，`date +%z` | agent（Mac Studio），user（MacBook Air） |
