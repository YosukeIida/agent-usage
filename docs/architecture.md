# 構成と設計

複数の機体で動く coding agent（Claude Code・Codex、後に OpenClaw）の利用量を、Cloudflare の Worker と D1 に集め、1 つのダッシュボードで見るための設計である。

## 用語

| 語 | 意味 |
|---|---|
| 機体 | 利用量を送る計算機（Mac、VM）。D1 では `machine` 列の値で区別する |
| ツール | 利用量を出す agent の種類（`claude`・`codex`）。D1 では `tool` 列 |
| 種別 | トークンの種類と費用（`input`・`cache_read`・`cache_write`・`output`・`reasoning`・`cost_usd`・`total`）。D1 では `kind` 列 |
| 出所 | 行の元になった記録（`otel`・`codexbar`）。D1 では `source` 列 |
| 日 | Asia/Tokyo の暦日（`YYYY-MM-DD`） |
| 5分枠 | Asia/Tokyo の 5 分刻みの時間枠。開始時刻（`YYYY-MM-DDTHH:MM`）で表す |
| 起動ID | agent を起動するたびに shim が作る UUID。Codex のセッションの代わりに使う |

## 方式

Claude Code と Codex が OpenTelemetry（OTLP/HTTP JSON）で送る delta の metric を、Worker が受け取り、日別の合計と 5分枠の行に足し込む。OTel を有効にする前の分は、各機体の CodexBar（`codexbar cost --format json`）の日別の記録から一度だけ取り込む。

```
機体（Mac）
├─ Claude Code ──OTLP/HTTP JSON（60秒ごと）──┐
├─ Codex ───────OTLP/HTTP JSON（60秒ごと）──┤
└─ 取り込みスクリプト（codexbar → 日別の行）──┤
                                            ▼
Cloudflare Access（service token の認証）
                                            ▼
Worker（/v1/metrics・/v1/import/codexbar・/api/*・ダッシュボード）
                                            ▼
D1（daily・activity・seen_requests）
                                            ▲
Cloudflare Access（GitHub か OTP のログイン）── ブラウザ
```

### 採らなかった案と理由

| 案 | 採らなかった理由 |
|---|---|
| 各機体の codexbar の日別の合計を定期的に送る（A） | 合計の正確さと単純さでは優れるが、セッション・5分単位の内訳と、その時点の値が取れない。user が OTel を選んだ。codexbar の経路は、過去分の取り込みと欠けの修復に使う |
| OTel を Proxmox の CT に送り、Grafana で見る（C） | 保存期間を延ばす設定と、常駐する Collector・時系列 DB・Grafana の保守が要る。user が置き場所に Cloudflare を選んだ |
| Grafana Cloud Free に送る | metric が 14 日で消え、90 日の表示を満たさない |
| Workers Analytics Engine に保存する | データが 3 か月で消え、90 日を超える履歴が残らない |
| 既存のツール（ccunified-dashboard ほか）をそのまま使う | 詳細は prior-art.md。macOS の配布が無い、license が無い、node を基本の環境に要求する、などの理由で、そのままは使えない |
| 受け取った OTLP をそのまま保存し、表示のときに集計する | D1 の容量（Free は 1 DB 500MB）を Codex の送信量（1 回 約1MB の観測）が圧迫する。受け取った時点で集計する |
| 各機体に OTel Collector を置き、まとめてから送る | 常駐するプロセスが増える。いまの規模では Worker が直接受けて足りる。送信量が上限に近づいたときの対処として残す |

## 観測した事実（2026-12-04、Mac Studio、Claude Code 2.1.333・Codex CLI 0.172.0）

手元に立てた受け口に、`claude -p` と `codex exec` を 1 回ずつ送らせて採取した。生の採取データは個人の情報（メールアドレス・ホスト名）を含むので repo に入れない。テストには合成データを使う。

| 項目 | Claude Code | Codex |
|---|---|---|
| 送信先の path | `/v1/metrics`（`OTEL_EXPORTER_OTLP_ENDPOINT` に足す） | `metrics_exporter` に書いた URL そのもの |
| 形式 | JSON、`aggregationTemporality` = 1（delta） | JSON、delta |
| 1 回の大きさ | 2〜9KB | 約1MB（`codex exec` の終了時の送信で 2 回観測。74 個の metric を送り、511 区間の histogram が大きい。対話のセッションの定期の送信の大きさは未計測） |
| 利用量の metric | `claude_code.token.usage`（属性 `type` = input・output・cacheRead・cacheCreation、`model`）、`claude_code.cost.usage`（`model`） | `codex.turn.token_usage`（histogram、属性 `token_type` = total・input・cached_input・cache_write_input・output・reasoning_output、`model`） |
| セッションの識別 | 属性 `session.id` | 無い |
| `OTEL_RESOURCE_ATTRIBUTES` | resource と各 datapoint の属性に入る | resource の属性に入る |
| 送信の header（`OTEL_EXPORTER_OTLP_HEADERS`・`headers`） | 届く | 届く |
| header を出すスクリプト | settings の `otelHeadersHelper` に置いたスクリプトの JSON が届く | `otel.headers_helper` に置いたスクリプトの JSON が届く（2 回目の観測でも 1 回 約1MB） |
| 時間の metric | `claude_code.active_time.total`（`type` = user・cli） | 無い |

Codex の `input` は `cached_input` を含み、`output` は `reasoning_output` を含む。codexbar の出力でも、合計 = `input` + `output` であることを確かめた。

## 送る側の設定

| 対象 | 置き場所 | 内容 |
|---|---|---|
| Claude Code | dotfiles の `claude/settings.json` の `env` | `CLAUDE_CODE_ENABLE_TELEMETRY=1`、`OTEL_METRICS_EXPORTER=otlp`、`OTEL_EXPORTER_OTLP_PROTOCOL=http/json`、`OTEL_EXPORTER_OTLP_ENDPOINT=https://usage.<domain>` |
| Claude Code の認証 | 同じ settings.json の `otelHeadersHelper` | header を出すスクリプトを指す。起動時と 29 分ごとに実行される |
| Codex | dotfiles の `codex/config.toml` の `[otel]` | `metrics_exporter` に OTLP/HTTP JSON の URL（`https://usage.<domain>/v1/metrics`）。`exporter`（log）と `trace_exporter` は none |
| Codex の認証 | 同じ `[otel]` の `headers_helper` | header を出すスクリプトの絶対 path。Codex は `CODEX_HOME` で実行し、既定で 29 分ごとに実行し直す |
| header を出すスクリプト | dotfiles | agenix が復号した service token と、機体名（`scutil --get LocalHostName`）を JSON で出す |
| project と起動ID | agent-switch の claude・codex の shim | 起動したディレクトリの git の top の名前と UUID を `OTEL_RESOURCE_ATTRIBUTES` に足す |

機体名を header で送るのは、shim を通らない起動（Desktop App など）でも機体を識別するためである。機体ごとに別の service token を発行し、Worker が token から機体を引く方式も考えたが、機体ごとの secret と、token と機体名の対応表が増える。持ち主 1 人の機体だけを扱うので、1 つの token と header にした。

`OTEL_*` の環境変数は shell で export しない。Codex の SDK は `OTEL_EXPORTER_OTLP_HEADERS` を読み、既定の送信先（Statsig）への経路でもこの変数を見るので、Worker の token が OpenAI 側へ送られうる。Claude Code の値は settings.json の `env` に、Codex の値は config.toml に書く。shim が渡すのは、claude・codex のプロセスへの `OTEL_RESOURCE_ATTRIBUTES` だけである。

機体の側で動くスクリプト（header を出すスクリプト、取り込みスクリプト、点検スクリプト）は、この repo の `client/` に置く。dotfiles は、この repo を flake input（`flake = false`）として読み、スクリプトを PATH に置き、点検の launchd の job を宣言する。スクリプトの正本を 1 か所にし、版を flake.lock で固定するためである。

## 受け取る側

### Cloudflare の資源

| 資源 | 設定 |
|---|---|
| Worker `agent-usage` | custom domain `usage.<domain>`。`workers_dev = false`、`preview_urls = false`（Access を迂回する URL を作らない） |
| Access の app（閲覧） | `usage.<domain>`。user のメールアドレスだけを GitHub か OTP のログインで許可する |
| Access の app（受け口） | `usage.<domain>/v1`。service token `agent-usage-ingest` だけを許可する（Service Auth） |
| D1 `agent-usage` | 下の schema |
| Cron Trigger | 毎日 1 回、古い `seen_requests` と `activity` を消す |

Worker は、すべての要求で `Cf-Access-Jwt-Assertion` を検証する（署名・`aud`・期限）。Access の設定を誤っても、Worker が要求を通さないためである。

### D1 の schema

```sql
-- 日別の合計。出所ごとに行を分け、読むときに出所の優先の規則で選ぶ。
CREATE TABLE daily (
  day      TEXT NOT NULL,             -- Asia/Tokyo の暦日
  machine  TEXT NOT NULL,
  tool     TEXT NOT NULL,             -- claude | codex
  model    TEXT NOT NULL,
  source   TEXT NOT NULL CHECK (source IN ('otel', 'codexbar')),
  kind     TEXT NOT NULL,             -- otel: input|cache_read|cache_write|output|reasoning|cost_usd
                                      -- codexbar: total|cost_usd
  value    REAL NOT NULL,
  PRIMARY KEY (day, machine, tool, model, source, kind)
) WITHOUT ROWID;

-- 5分枠の行。カレンダーの表示に使う。OTel の分だけを入れる。
CREATE TABLE activity (
  bucket       TEXT NOT NULL,         -- Asia/Tokyo の 5分枠の開始
  machine      TEXT NOT NULL,
  tool         TEXT NOT NULL,
  project      TEXT NOT NULL,         -- 不明なら ''
  session_key  TEXT NOT NULL,         -- Claude は session.id、Codex は起動ID、不明なら ''
  kind         TEXT NOT NULL,         -- tokens | cost_usd | active_user_s | active_cli_s
  value        REAL NOT NULL,
  PRIMARY KEY (bucket, machine, tool, project, session_key, kind)
) WITHOUT ROWID;

-- 機体×ツールごとの最後に受け取った時刻。送信が止まった機体を画面で示す。
CREATE TABLE last_seen (
  machine      TEXT NOT NULL,
  tool         TEXT NOT NULL,
  received_at  INTEGER NOT NULL,      -- Unix 秒
  PRIMARY KEY (machine, tool)
) WITHOUT ROWID;

-- 同じ要求の再送を二重に足さないための記録。
CREATE TABLE seen_requests (
  hash         TEXT PRIMARY KEY,      -- 要求の body の SHA-256
  received_at  INTEGER NOT NULL
);
```

価格表は D1 に置かず、repo の JSON にして Worker に組み込む。Codex の費用は、API が日別・モデル別のトークン数を返すときに、この価格表から計算する。

### 不変条件

| ID | 条件 | 実装の位置 |
|---|---|---|
| I1 | 同じ要求の body は 1 回しか足さない | `seen_requests` への INSERT と足し込みを、1 つの D1 batch（transaction）で行う。既にあれば何もせず 200 を返す |
| I2 | delta の値だけを足す | `aggregationTemporality` が 1 でない metric は足さず、要求を 400 で断る |
| I3 | Codex の `total` は保存しない | 変換の関数で捨てる |
| I4 | 合計のトークン数は `input` + `cache_read` + `cache_write` + `output` で、4 つは互いに重ならない | Claude はそのまま保存する（`input` はキャッシュの読み書きを含まない）。Codex は `cached_input` と `cache_write_input` が `input` の内数なので、`input` − `cached_input` − `cache_write_input` を `input`、`cached_input` を `cache_read`、`cache_write_input` を `cache_write` として保存する（`codex-rs/codex-api/src/sse/responses.rs` のテストの fixture が input=100・cached=40・cache_write=60・total=110・output=10）。`reasoning` は `output` の内数として保存し、合計に足さない |
| I5 | 日と 5分枠は datapoint の `timeUnixNano` を Asia/Tokyo に直して決める | 変換の関数 |
| I6 | 同じ（日・機体・ツール）に codexbar の行があれば、その日はcodexbar の行だけを使う | 読む SQL |
| I7 | 個人の情報を保存しない | メールアドレス・account の ID・organization の ID・host の ID は読まない。project は git の top の名前だけで、path は受け取らない |
| I8 | 知らない metric は足さない | 対象の metric 名の一覧に無いものは数えるだけにする |
| I9 | 機体名の無い要求は断る | header `X-Agent-Usage-Machine` が無ければ 400 |
| I10 | codexbar の取り込みは上書きで、何度流しても同じ結果になる | `INSERT ... ON CONFLICT DO UPDATE SET value = excluded.value` |
| I11 | OTel の足し込みは加算 | `ON CONFLICT DO UPDATE SET value = value + excluded.value` |
| I12 | 毎晩の点検は、codexbar の値が OTel の値より 1% を超えて大きい（日・機体・ツール）だけを取り込む | 点検スクリプト。OTel のほうが多い日は置き換えず、記録だけ残す |
| I13 | D1 への書き込みが成功してから 2xx を返し、失敗したら 503 を返す | Claude Code の exporter（OpenTelemetry JS）は 429・502・503・504 で再送し、500 では再送しない。Codex の exporter は再送しない（`opentelemetry-otlp` 0.31.0）。再送された body は I1 で 1 回分にする |
| I14 | 1 要求の datapoint は、メモリで（日・機体・ツール・モデル・種別）と（5分枠・…）ごとに集約してから、1 つの batch で書く | D1 の 1 文の bound parameter は 100 個、Free の 1 回の起動の query は 50 個までである。表は `WITHOUT ROWID` にし、主キーのほかに index を作らない（index のある列への書き込みは行数が 1 増えて数えられる） |
| I15 | Codex の `codex.turn.cost_microusd` が届いたら、`kind = 'reported_cost_usd'` として別に保存し、価格表の計算値と足さない | Codex の app-server が OpenAI の turn-cost API を 150 秒ごとに問い合わせて送る値で、届かないことがある。検算にだけ使う |

### 境界条件

| 条件 | 扱い |
|---|---|
| 「今月」の範囲 | Asia/Tokyo の暦月の 1 日から今日まで |
| 「直近30日」「直近90日」 | 今日を含めて 30 日・90 日 |
| 日をまたぐ datapoint（開始が前日、終わりが当日） | 終わりの時刻の日に入れる。誤差は送信の間隔（60 秒）以内 |
| 利用の無い日 | 0 として表示する |
| OTel を有効にした日 | その日の分は、翌日に codexbar から取り込み、I6 で codexbar の値を使う |
| OTel が欠けた日 | その日だけ codexbar から取り込み直す。Claude は Claude Code が記録を消すまで（既定 30 日）、Codex はそれより前まで直せる |
| 同じ要求の再送 | I1 で二重に足さない |
| 価格表に無いモデル | 費用を空にし、画面に「価格未登録」と出す |
| 機体の時計のずれ | 受け取った時刻より 1 日以上先の datapoint は足さず、数える |
| Codex の 1 回 約1MB の要求 | Workers Free の CPU 上限（10ms）を超えうる。plan.md の判断 D1 で扱う |
| 1 つの要求に複数の日の datapoint | datapoint ごとに日を決める |
| Claude Code の `/clear` | `session.id` が替わるので、カレンダーでは別のセッションとして描く |
| 同じ `session.id` を持つ複数のプロセス（claude-code #56317） | 値を加算するので、どちらの分も数える。body が違うので I1 では潰れない |
| 何もしていない Codex | Rust の SDK は集計の無い回の送信を飛ばす（`periodic_reader.rs`、0.31.0） |

### 回帰の確認

テストは vitest と `@cloudflare/vitest-pool-workers`（Miniflare の D1）で、合成の OTLP JSON を使う。

- Claude の要求 1 件から、日別の行と 5分枠の行が期待どおりにできる
- Codex の要求から、`total` が捨てられ、`input` が `cached_input` を引いた値になる
- 同じ body を 2 回送ると、値が 1 回分のままである
- cumulative の metric を含む要求が 400 で断られ、何も書かれない
- 日本時間の 0 時をまたぐ datapoint が正しい日に入る
- codexbar の行と OTel の行が同じ日にあるとき、API が codexbar の値を返す
- codexbar の取り込みを 2 回流しても値が変わらない
- Codex の費用が価格表どおりに計算され、価格表に無いモデルは空になる
- `Cf-Access-Jwt-Assertion` が無い、署名が違う、`aud` が違う要求が 403 になる

## API とダッシュボード

| path | 認証 | 内容 |
|---|---|---|
| `POST /v1/metrics` | service token | OTLP/HTTP JSON を受けて足し込む |
| `POST /v1/import/codexbar` | service token | 取り込みスクリプトが作った日別の行を上書きする |
| `GET /v1/daily?machine=&day=` | service token | 点検スクリプト用。その機体・日の OTel のツール別のトークン数 |
| `GET /api/summary?range=month\|30d\|90d&group=machine\|tool\|model` | ログイン | 日ごとの合計と、期間の合計（トークン・費用） |
| `GET /api/activity?from=&to=` | ログイン | 5分枠の行（カレンダー用） |
| `GET /` ほか | ログイン | ダッシュボード（Workers Static Assets） |

ダッシュボードには、先行事例の利用者の声（prior-art.md）から次を入れる。

- 費用は API の料金で換算した推計であり、請求額ではないと明記する
- 費用と output のトークン数を主に見せる。cache の読み込みが合計の大半を占め、合計のトークン数だけでは費用と食い違って見えるためである
- codexbar から取り込んだ日に印を付ける
- 機体×ツールごとの最後の受信時刻を出し、1 日以上届いていなければ警告する
- 価格表に無いモデルは、費用を 0 ではなく「価格未登録」と出す

## 技術の選定

- **Worker**：TypeScript と Hono。Cloudflare Workers で標準的に使われ、先行の ccunified-dashboard・cc-monitor-worker も採用している
- **DB**：D1。保存期間の期限が無く、Worker から binding で使える
- **画面**：Workers Static Assets に置く HTML と TypeScript。グラフは cdnjs の Chart.js（版を固定）
- **テスト**：vitest と `@cloudflare/vitest-pool-workers`
- **開発環境**：repo の nix devshell（node・wrangler）。基本の環境に node を置かない方針に合わせる
- **取り込みスクリプト**：bash・jq・curl。codexbar の出力から project の path を落としてから送る
