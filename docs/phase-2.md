# フェーズ2 Mac Studioからの送信の計測

設定反映日は，Mac StudioのClaude CodeとCodexとも2026-12-05である．dotfilesの`claude/settings.json`・`codex/config.toml`・agent-switchのshimと，dotfiles-privateのagenixの配置・launchdのjobを`darwin-switch`で反映した．反映の前から動いているセッションは，再起動するまで送らない．

## 終わりの条件

| 条件 | 結果 |
|---|---|
| D1に，Mac Studioの機体名で，Claude CodeとCodexのOTelの行がある | `daily`・`activity`・`last_seen`に，両ツールの行ができた |
| shimが付けた属性が届く | shimを通した`codex exec`と`claude -p`の行に，起動ID（Claude Codeは`session.id`）とproject（`agent-usage`）が付いた．`--no-daemon`付きの起動は行っていない．既定の起動のCodexでも属性が届いたので（次の行），`--no-daemon`での確認は省いた |
| 既定の起動のCodexのセッションの行 | hcの端末でshimを通して既定の起動（`--no-daemon`無し）をしたCodexの行に，起動IDとprojectが付いた（5分枠2つ） |

## 計測と選んだ分岐

| 計測 | 結果 | 選んだ分岐 |
|---|---|---|
| Claude Codeの対話のセッションの無操作の間の送信 | 起動の約1分後に1回（1,947 bytes），1回使った後に1回（16,657 bytes）送り，その後は60秒の周期で3周期以上送らなかった | 送信の間隔は既定（60秒）のままにする |
| Workerの1要求のCPU時間と打ち切り | 実際のCodexの要求（180KB〜1.5MB）は`outcome`が`ok`で，CPU時間は5〜13msであった．2026-12-04 21時から2026-12-05 2時（JST）の`/v1/metrics`の42件（フェーズ1の合成の要求を含む）は，すべて`ok`・200で，CPU時間の最大は22msであった | CodexのOTelを止めない |
| Codexの利用量のうち，起動IDが付かない分の割合 | 2026-12-05 2時18分（JST）の時点で，Codexの`activity`の3行はすべて起動IDが付いていた．計測のために起動したセッションだけの値で，標本は小さい | 変更しない．フェーズ5の確認で，反映の前から動いていたセッションを起動し直した後の割合を読み直す |
| D1の1日の書き込み行数 | 最初の計測時点では1日分がそろっていなかった．2026-12-05 2時18分（JST）までの24時間の`rows_written`は3,023行で，大半は過去分の取り込み（フェーズ3）と合成の試験の分である．1要求の書き込みは約9行（phase-1.md） | 2026-12-05（JST）の0時から23時58分の`rows_written`は10,508行で，Freeの上限（10万行）の50%を下回った．この日は過去分の取り込みと合成の試験を含み，Claude Codeを8セッション並べた利用もあった．フェーズ5の確認で，前日（JST）の`rows_written`を`cf d1 insights databases`で読み続け，50,000行を超えたら，Claude Codeの送信の間隔を5分にする |
| Claude Codeのlogsの要求 | 2026-12-04 21時から2026-12-05 2時24分（JST）のWorkers Logsをpathごとに数えると，`/v1/metrics` 44件・`/v1/import/codexbar` 31件・`/api/summary` 1件・`/favicon.ico` 1件で，`/v1/logs`への要求は0件であった | 計画の前提のまま進める |
| 復号したservice tokenの読み取り | 対話のプロセス（`claude -p`・`codex exec`の`otelHeadersHelper`・`headers_helper`）の送信が200になった．launchdのjobも`launchctl kickstart`で取り込みを終えた | agenixの`owner`・`mode`は変えない |
