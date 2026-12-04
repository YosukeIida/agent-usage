# 計画

## 目的

複数の機体で動く Claude Code・Codex の利用量（トークン数と費用）を、今月・直近30日・直近90日の期間で合算して見る。セッションの時間帯は、cc-calendar のような週のカレンダーで見る。後で、秘書の VM の OpenClaw（Codex のモデルとローカルのモデル）の利用量も足せる形にする。

## 完成の定義

Mac Studio と MacBook Air の Claude Code・Codex の利用量が、ダッシュボードの今月・直近30日・直近90日の表示と、週のカレンダーに出ている。OTel を有効にする前の分は、codexbar の記録から取り込まれている。

agent が確かめられる範囲（フェーズ1〜6）と、user の操作が要る範囲（フェーズ7 の一部）を分けて書く。

## go の前に決めること

### D1 Workers の plan

Codex は 1 回の送信が約1MB である（`codex exec` の終了時の送信で 2 回観測）。Workers Free の CPU 時間の上限は 1 要求 10ms で、Cloudflare の文書は「大きな payload を parse する処理は 10〜20ms かかる」と書いている。上限を続けて超えると要求は打ち切られ、その送信の Codex の利用量は失われる。

- **(a) Workers Paid（$5/月）を先に契約する（推奨）**：CPU は 1 要求 30 秒、D1 の書き込みは月 5,000 万行、1 DB 10GB になる。`activity` の行も期限なく残せる。
- **(b) Free で始める**：deploy した後に CPU 時間を観測し、上限を超えるなら、Codex だけを codexbar の夜間の取り込み（各機体の launchd）に切り替える。その場合、Codex のカレンダーは出ない。`activity` の行は 400 日で消す（1 DB 500MB の上限のため）。

### D2 deploy の設定を public の repo に入れるか

`wrangler.jsonc` には、D1 の database ID と custom domain の名前を書く必要がある。

- **(a) public の repo に入れる（推奨）**：どちらも秘密ではない。D1 の ID は Cloudflare の認証が無ければ使えない。domain は、dotfiles（public）で既に他のサービスの名前を出している。
- **(b) dotfiles-private に置き、deploy の時に写す**：手順が 1 つ増える。

秘密（service token）と機体名は、どちらの場合も repo に入れない。

### D3 ダッシュボードに入れる人

Access のログイン（GitHub か OTP）で、許可するメールアドレスを決める。Cloudflare の account には、既存の再利用できる policy がある。

## go の前の user の作業

| # | 作業 | 理由 |
|---|---|---|
| U1 | `wrangler login` の同意を押す（agent が起動し、ブラウザに出る許可の画面で user が押す） | wrangler の OAuth が期限切れで、更新に失敗した |
| U2 | MacBook Air で、今日のうちに過去分を保存する（下のコマンド） | Claude Code は古い会話の記録を消すので、取り込める範囲が日々減る |
| U3 | Mac Studio の Claude Code に再ログインする（`claude auth login`、2026-12-05〜08 の前） | サインインの期限が近く、実装を担う Claude Code が止まる |
| U4 | D1 で (a) を選んだら、Cloudflare のダッシュボードで Workers Paid を契約する | 有料の plan は API で契約できない |

U2 のコマンド（MacBook Air の端末で実行する）:

```sh
d=~/.local/share/agent-usage/backfill; mkdir -p "$d"
for p in claude codex; do codexbar cost --provider "$p" --format json --days 365 > "$d/$(date +%F)_$(scutil --get LocalHostName)_$p.json"; done
ls -la "$d"
```

## フェーズ

各フェーズは、前のフェーズが動く状態で終わってから始める。実装（コード・テスト・migration・deploy）は Codex（`cx personal`、hc の端末）が行い、Claude が指示・レビュー・Cloudflare Access と agenix の操作・照合を行う。

### フェーズ1 受け口の最小版を deploy する

**goal**：合成の OTLP の要求を service token 付きで送ると、D1 に日別の行と 5分枠の行ができ、service token の無い要求は Access で止まる状態にする。

- repo の土台：nix の devshell（node・wrangler）、TypeScript・Hono・vitest・`@cloudflare/vitest-pool-workers`
- D1 の schema の migration（architecture.md の schema）
- `/v1/metrics`：Claude Code と Codex の OTLP JSON を変換し、不変条件 I1〜I11 を守って足し込む
- `Cf-Access-Jwt-Assertion` の検証
- `wrangler.jsonc`：custom domain、`workers_dev = false`、`preview_urls = false`、Cron Trigger
- Access：閲覧の app、受け口の app、service token（Claude が Cloudflare の API で作る）
- service token を agenix に入れる（Claude）

**終わりの条件**
- architecture.md の「回帰の確認」のテストがすべて通る
- 合成の要求を service token 付きで送ると 200 が返り、D1 に期待どおりの行ができる
- service token の無い要求が Worker に届かない
- `*.workers.dev` の URL で Worker に届かない

### フェーズ2 Mac Studio から送り始める

**goal**：Mac Studio の Claude Code と Codex の利用量が、dotfiles の設定だけで Worker に届き、D1 に入る状態にする。

- dotfiles：header を出すスクリプト（agenix が復号した service token と機体名を JSON で出す）、`claude/settings.json` の `env` と `otelHeadersHelper`、`codex/config.toml` の `[otel]`、agent-switch の shim での project と起動ID
- dotfiles-private：agenix の secret の宣言と配置
- `darwin-switch` で反映し、機体×ツールごとに OTel の開始日（T0）を記録する

**計測と分岐**（どの分岐も user の判断を要しない）

| 計測 | 分岐 |
|---|---|
| 対話のセッションが、何もしていない間も送るか | 送るなら、`OTEL_METRIC_EXPORT_INTERVAL` を 300000（5分）に延ばす |
| Worker の 1 要求の CPU 時間（Workers の observability） | D1 で (b) を選び、Codex の要求が上限を超えるなら、Codex を codexbar の夜間の取り込みに切り替える |
| Codex の対話のセッションが app-server の常駐プロセスにつながるとき、どのプロセスが送り、どの project が付くか | 常駐プロセスが送るなら、Codex の `activity` の project は空にし、そのことを文書に書く |
| D1 の 1 日の書き込み行数 | D1 で (b) を選び、上限の 50% を超えるなら、送信の間隔を延ばす |

**終わりの条件**
- D1 に、Mac Studio の機体名で、Claude Code と Codex の OTel の行がある
- 上の計測の結果を docs に記録した

### フェーズ3 過去分の取り込みと毎晩の点検

**goal**：OTel を有効にした日（E）までの全期間の利用量が codexbar の記録から D1 に入り、E より後も、OTel が取りこぼした日は毎晩の点検で codexbar の値に置き換わる状態にする。

- 取り込みスクリプト（bash・jq・curl）：`codexbar cost --format json` から、日・ツール・モデルごとのトークン総数と費用だけを取り出し、project の path を落として、`/v1/import/codexbar` に送る。E の日が終わった後に、E までの全期間を 1 回送る
- 点検スクリプト：毎晩、前日の codexbar の値と D1 の OTel の値をツールごとに比べ、codexbar の値が OTel の値より 1% を超えて大きい日だけ、その日を取り込む（不変条件 I12）。各機体の launchd が実行する
- 機体の間で会話の記録を写していないことを確かめる（写していれば二重に数える）

点検を置く理由は 2 つある。1 つ目は、起動済みの Claude Code・Codex が再起動するまで OTel を送らないことである（toard の記録）。長く開いたままのセッションがある間は OTel が少なく出るが、その日は点検で codexbar の値に置き換わる。2 つ目は、Worker の停止などで OTel が欠けた日を、人手を介さずに直すためである。

**終わりの条件**
- E より前の各日の API の値が、codexbar の値と一致する
- 取り込みを 2 回流しても値が変わらない
- 点検スクリプトを手で 1 回実行し、置き換えの判定と記録が期待どおりに動く

### フェーズ4 ダッシュボード（合計の表示）

**goal**：ブラウザで今月・直近30日・直近90日を切り替え、日ごとの棒グラフと、機体・ツール・モデル別の合計（トークン数・費用）を見られる状態にする。

- architecture.md の「API とダッシュボード」の要件（推計の明記、費用と output の強調、取り込んだ日の印、最後の受信時刻、価格未登録の表示）
- Codex の費用は、価格表（repo の JSON）から API が計算する

**終わりの条件**
- `wrangler dev` の画面で、3 つの期間と 3 つの分け方を agent がブラウザで操作し、表示の値が API の値と一致する
- 本番の画面の確認は、ログインが要るので user が行う（完成の条件には入れない）

### フェーズ5 照合

**goal**：OTel が codexbar と同じ値を出せることを、ツールごとに少なくとも丸 1 日で確かめ、差と原因を記録する。

点検スクリプトの記録を読み、次のように扱う。

| 結果 | 対応 |
|---|---|
| トークン数の差が ±1% 以内の日がある | OTel の経路は動いていると判断し、記録する |
| OTel が少ない日が続く | 長く開いたままのセッションが残っていないかを確かめる。user が再起動してもよいが、待てば自然に解消する |
| OTel が codexbar より 1% を超えて多い | 置き換えずに記録し、原因を調べる（codexbar 側の記録の不完全さの報告がある。prior-art.md） |
| 原因を直せず、OTel が少ない状態が続く | 点検が毎晩 codexbar の値に置き換えるので、合計は正しく保たれる。OTel はカレンダーにだけ効く状態として記録する |

**終わりの条件**：ツールごとに、差が ±1% 以内の日が 1 日以上あり、照合の結果を docs に記録した。

### フェーズ6 カレンダー

**goal**：週の表示で、機体ごとにセッションの活動を 5分枠の帯で、project ごとに色を分けて見られる状態にする。

- Claude は `session.id` ごと、Codex は起動ID ごとに帯を描く
- 15 分以上活動の無い所で帯を分ける（cc-calendar の既定に合わせる）

**終わりの条件**：`wrangler dev` の画面で、活動のある週を開き、帯が `activity` の行と一致することを agent がブラウザで確かめた。

### フェーズ7 MacBook Air に広げる

**goal**：MacBook Air の Claude Code・Codex の利用量も届き、過去分も取り込まれた状態にする。

- user：MacBook Air を起動し、dotfiles を pull して `darwin-switch` を実行する
- agent：MacBook Air の行が届くことを確かめ、U2 で保存した記録と、その時点の codexbar の記録から過去分を取り込む（MacBook Air への SSH の経路があれば agent が実行し、無ければ user にコマンドを渡す）

**終わりの条件**：ダッシュボードに、2 台の機体が出ている。

## 完成の後に足すもの

| # | 内容 | 未確定の点 |
|---|---|---|
| E1 | 秘書の VM の OpenClaw（Codex のモデル・ローカルのモデル） | OpenClaw の exporter は protobuf だけなので、Worker に protobuf の受信を足すか、`sessions.usage` を定期に読むスクリプトにするか。omlx の呼び出しが利用量を記録しているか。VM の codexbar の Codex の集計と二重にならないか。VM のタイムゾーン |
| E2 | Claude Code の event（`api_request`）で、カレンダーを要求単位に細かくする | 送信量と、本文を送らない設定の管理 |
| E3 | 送信量が増えたときの OTel Collector | 常駐のプロセスを増やすか |
