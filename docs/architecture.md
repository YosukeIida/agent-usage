# 構成と設計

複数の機体で動くcoding agent（Claude Code・Codex，後にOpenClaw）の利用量を，CloudflareのWorkerとD1に集め，1つのダッシュボードで見るための設計である．

## 用語

| 語 | 意味 |
|---|---|
| 機体 | 利用量を送る計算機（Mac，VM）．D1では`machine`列の値で区別する |
| ツール | 利用量を出すagentの種類（`claude`・`codex`）．D1では`tool`列 |
| 種別 | トークンの種類と費用．D1では`kind`列．値の一覧はschemaの節に書く |
| 出所 | 行の元になった記録（`otel`・`codexbar`）．D1では`source`列 |
| 日 | Asia/Tokyoの暦日（`YYYY-MM-DD`） |
| 5分枠 | Asia/Tokyoの5分刻みの時間枠．開始時刻（`YYYY-MM-DDTHH:MM`）で表す |
| 起動ID | shimがagentを起動するたびに作るUUID．Codexの利用量の属性にはセッションのIDが無いので，起動IDをセッションの代わりに使う |
| 採取 | `codexbar cost --format json`の1回の出力．日ごとの合計・内訳と，モデル別の合計を持つ |
| 出所の選択 | 同じ（日・機体・ツール）にOTelとcodexbarの両方の行があるとき，表示にどちらを使うかを，読むときに決める規則（I6） |
| 設定反映日 | 機体×ツールごとに，OTelの設定を`darwin-switch`で反映した日．記録として残すが，集計の規則には使わない |

## 方式

Claude CodeとCodexがOpenTelemetry（OTLP/HTTP JSON）で送るdeltaのmetricを，Workerが受け取り，日別の合計と5分枠の行に足し込む．各機体のlaunchdは，毎晩，CodexBarの直近14〜28日の採取をWorkerに送る．OTelを有効にする前の分は，同じ受け口に全期間の採取を一度送る．OTelとcodexbarの両方がある日は，読むときにどちらを使うかを決める．

```
機体（Mac）
├─ Claude Code ──OTLP/HTTP JSON（60秒ごと）──────┐
├─ Codex ───────OTLP/HTTP JSON（定期と終了時）───┤
└─ launchd ─────codexbarの直近の採取（毎晩）─────┤
                                                ▼
Cloudflare Access（/v1：service tokenの認証）
                                                ▼
Worker（/v1/metrics・/v1/import/codexbar・/api/*・画面）
                                                ▼
D1（daily・activity・last_seen・codexbar_captures・seen_requests）
                                                ▲
Cloudflare Access（/：GitHubかOTPのログイン）── ブラウザ
```

### 採らなかった案と理由

| 案 | 採らなかった理由 |
|---|---|
| 各機体のcodexbarの日別の合計だけを定期的に送る（A） | 合計の正確さと単純さでは優れるが，セッション・5分単位の内訳が取れない．userがOTelを選んだ．codexbarの経路は，過去分の取り込みと欠けの補正に使う |
| OTelをProxmoxのCTに送り，Grafanaで見る（C） | 保存期間を延ばす設定と，常駐するCollector・時系列DB・Grafanaの保守が必要になる．userが置き場所にCloudflareを選んだ |
| Grafana Cloud Freeに送る | metricが14日で消え，90日の表示を満たさない |
| Workers Analytics Engineに保存する | データが3か月で消え，90日を超える履歴が残らない |
| 既存のツール（ccunified-dashboardほか）をそのまま使う | 詳細はprior-art.md．macOSの配布が無い，licenseが無い，nodeを基本の環境に要求する，などの理由で，そのままは使えない |
| 受け取ったOTLPをそのまま保存し，表示のときに集計する | D1の容量（Freeは1DB 500MB）をCodexの送信量（1回1.0〜1.6MB）が圧迫する．受け取った時点で集計する |
| 各機体にOTel Collectorを置き，まとめてから送る | 常駐するプロセスが増える．いまの規模ではWorkerが直接受けて足りる．Grafanaにも送りたくなったときと，送信量が上限に近づいたときの対処として残す（E3） |
| 毎晩の点検で，codexbarがOTelより多い日だけを取り込む（前の版の規則） | 取り込んだ後にOTelが遅れて届いても表示がcodexbarのまま固定され，点検を逃した日も拾えない．毎晩の採取を無条件に送り，出所の選択を読むときに行う形にした |
| CodexのTUIを`--no-daemon`で起動させ，常にTUIのプロセスから送らせる | 2026-12-04の観測では，daemonが動いていてもTUIが自分で送った．userのCodexの動きを変えずに済むので，起動IDの無い利用量を「セッション不明」として扱う形にした（I17） |
| 画面のファイル（Static Assets）もWorkerでJWTを検証する（`run_worker_first`） | 画面のファイルはpublicのrepoと同じ内容で，秘密を含まない．データを返す`/api/*`と，書き込む`/v1/*`だけをWorkerで検証する |
| 要求のbodyだけのhashで再送を除く | 機体のheaderだけが違う同じbodyを1つに潰す．hashに機体名を含める（I1） |

## 観測した事実

### OTLP（2026-12-04，Mac Studio，Claude Code 2.1.333・Codex CLI 0.172.0）

手元に立てた受け口に，`claude -p`・`codex exec`・CodexのTUIを送らせて採取した．生の採取データは個人の情報（メールアドレス・ホスト名）を含むのでrepoに入れない．テストには合成データを使う．

| 項目 | Claude Code | Codex |
|---|---|---|
| 送信先のpath | `/v1/metrics`（`OTEL_EXPORTER_OTLP_ENDPOINT`に足される） | `metrics_exporter`に書いたURLそのもの |
| 形式 | JSON，`aggregationTemporality` = 1（delta）．時刻（`timeUnixNano`）は文字列 | JSON，delta．時刻は文字列 |
| 1回の大きさ | 2〜9KB | 1.0〜1.6MB（`codex exec`の終了時に2回，TUIで2回観測）．74個のmetricの大半は内部の診断で，利用量のdatapointは1ターンあたり6〜12個 |
| 利用量のmetric | `claude_code.token.usage`（Sum，値は`asInt`か`asDouble`，属性`type` = input・output・cacheRead・cacheCreation，`model`），`claude_code.cost.usage`（`model`） | `codex.turn.token_usage`（histogramの`sum`，属性`token_type` = total・input・cached_input・cache_write_input・output・reasoning_output，`model`）．値が0のdatapointも送る |
| 利用量のdatapointのその他の属性 | `session.id`ほか | `originator`・`session_source`・`app.version`・`auth_mode`ほか．セッションのIDは無い |
| `OTEL_RESOURCE_ATTRIBUTES` | resourceと各datapointの属性に入る | resourceの属性に入る |
| 送信のheader | `otelHeadersHelper`に置いたスクリプトのJSONが届く | `otel.headers_helper`に置いたスクリプトのJSONが届く |
| 時間のmetric | `claude_code.active_time.total`（`type` = user・cli） | 無い |

Codexの`input`は`cached_input`と`cache_write_input`を含み，`output`は`reasoning_output`を含む（`total` = `input` + `output`）．`cache_write_input`が`input`の内数であることは，Codexのソース（`codex-rs/codex-api/src/sse/responses.rs`のテストのfixture：input=100・cached=40・cache_write=60・output=10・total=110）で確かめた．

### Codexのdaemon（2026-12-04，Mac Studio）

personalの`CODEX_HOME`では，managed daemon（`codex app-server --managed-daemon`，0.174.0）が常駐していた．`codex --help`は`--no-daemon`を「shared background serverが動いていても使わない」と説明しており，既定のTUIは条件を満たすとdaemonにつなぐ．daemonにつないだ場合，利用量はdaemonのプロセスが記録し，resourceの属性はdaemonの環境から読まれる（Codexのソース rust-v0.172.0）．

既定のTUIと`--no-daemon`のTUIを，`OTEL_RESOURCE_ATTRIBUTES`に別々の目印を付けて1回ずつ起動した．どちらも，TUIのプロセス（0.172.0）が自分の目印付きで利用量を送った．この時点のMac Studioでは，TUIはdaemonを経由していない．CLIの版がdaemonとそろったときなど，条件によってdaemonを経由しうる点は残るので，I17で扱う．

### codexbarの採取（2026-12-03，Mac Studio）

| 項目 | Claude | Codex |
|---|---|---|
| 日別の内訳 | `inputTokens`・`outputTokens`・`cacheReadTokens`・`cacheCreationTokens`・`totalTokens`・`totalCost` | `inputTokens`・`outputTokens`・`cacheReadTokens`・`totalTokens`・`totalCost`（`cacheCreationTokens`は無い） |
| 合計の関係 | `totalTokens` = input + output + cacheRead + cacheCreation | 2026-10-03以前の日は`totalTokens` = input + cacheRead + outputで，`inputTokens`はキャッシュを含まない．2026-10-04以後の日は`totalTokens` = input + outputで，`inputTokens`がcacheReadを含む（2026-12-07に，取り込んだ53日分で確かめた） |
| モデル別 | `modelBreakdowns[]`の`modelName`・`totalTokens`・`cost`だけで，内訳は無い | 同じ |
| 日の区切り | 機体のタイムゾーン | 同じ |

Claudeでは，codexbarの日別の内訳はOTelを正規化した4つの種別（I4）とそれぞれ対応する．Codexでは，codexbarに`cacheCreationTokens`が無く，キャッシュ書き込みが`inputTokens`に含まれるかは確かめていない．このため，OTelとcodexbarは合計で比べ，種別ごとの差は記録だけにする．codexbarの値にはOTelの正規化を当てない．

`inputTokens`の意味が日によって変わるので，取り込みは`inputTokens`を使わない．日別のinputは，モデル別の`totalTokens`の和からcacheRead・cacheCreation・outputを引いて求める．この値は，Claudeの74日分とCodexの53日分のすべてで，キャッシュを含まないinputになった（2026-12-08，本番のD1）．

## 送る側の設定

| 対象 | 置き場所 | 内容 |
|---|---|---|
| Claude Code | dotfilesの`claude/settings.json`の`env` | `CLAUDE_CODE_ENABLE_TELEMETRY=1`，`OTEL_METRICS_EXPORTER=otlp`，`OTEL_LOGS_EXPORTER=none`，`OTEL_EXPORTER_OTLP_PROTOCOL=http/json`，`OTEL_EXPORTER_OTLP_ENDPOINT=https://usage.<domain>` |
| Claude Codeの認証 | 同じsettings.jsonの`otelHeadersHelper` | headerを出すスクリプトを指す．起動時と29分ごとに実行される |
| Codex | dotfilesの`codex/config.toml`の`[otel]` | `metrics_exporter`にOTLP/HTTP JSONのURL（`https://usage.<domain>/v1/metrics`）．`exporter`（log）と`trace_exporter`はnone |
| Codexの認証 | 同じ`[otel]`の`headers_helper` | headerを出すスクリプトの絶対path．Codexは`CODEX_HOME`で実行し，既定で29分ごとに実行し直す |
| headerを出すスクリプト | このrepoの`client/` | agenixが復号したservice token（`CF-Access-Client-Id`・`CF-Access-Client-Secret`）と，機体名（`scutil --get LocalHostName`）の`X-Agent-Usage-Machine`をJSONで出す |
| projectと起動ID | agent-switchのclaude・codexのshim | `agent_usage.project`（起動したディレクトリのrepoの名前．worktreeでも本体のrepoの名前になるよう，gitの共通ディレクトリから取る）と`agent_usage.launch_id`（UUID）を`OTEL_RESOURCE_ATTRIBUTES`に足す |
| 毎晩の取り込み | dotfilesのlaunchd（各機体） | `client/agent-usage-sync`が，`backfill/`の未取り込みの採取と，`codexbar cost`の直近の採取を，ツールごとに`/v1/import/codexbar`へ送る（手順は下）．毎日1回と，launchdへの登録時（`RunAtLoad`）に動く．寝ていて時刻を逃した日は，起きた後に動く |

機体名をheaderで送るのは，shimを通らない起動（Desktop Appなど）でも機体を識別するためである．機体ごとに別のservice tokenを発行し，Workerがtokenから機体を引く方式も考えたが，機体ごとのsecretと，tokenと機体名の対応表が増える．持ち主1人の機体だけを扱うので，1つのtokenとheaderにした．

`OTEL_*`の環境変数はshellでexportしない．CodexのSDKは`OTEL_EXPORTER_OTLP_HEADERS`を読み，既定の送信先（Statsig）への経路でもこの変数を見るので，WorkerのtokenがOpenAI側へ送られうる．Claude Codeの値はsettings.jsonの`env`に，Codexの値はconfig.tomlに書く．shimが渡すのは，claude・codexのプロセスへの`OTEL_RESOURCE_ATTRIBUTES`だけである．

Claude Codeのlogsは，最初の反映から`OTEL_LOGS_EXPORTER=none`で止める．Workerにlogsの受け口は無い（届けば404になる）．フェーズ2で，logsの要求が届いていないことを確かめる．

### 毎晩の取り込みの手順

`client/agent-usage-sync`は，ツール（`claude`・`codex`）ごとに独立に次の順で動く．状態はツールごとに持ち，あるツールの成功や失敗が他のツールの範囲を変えない．

1. `backfill/`にあるそのツールの未取り込みの採取を，採取の日の古い順に取り込み，すべての要求が成功したものだけを`backfill/imported/`へ移す
2. 採取の範囲の始まりを決める．そのツールの前回の成功の日（`~/.local/state/agent-usage/last-sync-<ツール>`）があればその日，無ければ`backfill/imported/`にあるそのツールの採取のうち最も新しい採取の日とする．どちらも無ければ（過去分の採取を保存していない機体の初回），365日分を採取して取り込み，成功したら成功の日を書いて終える
3. 採取する日数は，始まりから今日までの日数を14日以上28日以下に収めた値とする．28日は，Claude Codeが会話の記録を消すまでの30日（既定）より短くするための上限である．始まりが28日より前なら，始まりから28日前までの日は採取できないので，その範囲を欠測としてlogに書く
4. `codexbar cost --days <日数>`で採取し，取り込む
5. すべての要求が成功したときだけ，そのツールの前回の成功の日を今日にする．途中で失敗すれば状態を変えないので，次の実行は同じ始まりから採取し直す

採取のファイルの名前には，採取の日と機体のタイムゾーン（`date +%z`）を入れる（例：`2026-12-04_<機体名>_+0900_claude.json`）．取り込みスクリプトは，名前に`+0900`の無い保存済みの採取と，タイムゾーンが+0900でない機体での採取を送らずに止まる．

機体の側で動くスクリプト（headerを出すスクリプト，取り込みスクリプト，毎晩の取り込みのスクリプト）は，このrepoの`client/`に置く．dotfilesは，このrepoをflake input（`flake = false`）として読み，スクリプトをPATHに置き，launchdのjobを宣言する．スクリプトの正本を1か所にし，版をflake.lockで固定するためである．

## 受け取る側

### Cloudflareの資源

| 資源 | 設定 |
|---|---|
| Worker `agent-usage` | custom domain `usage.<domain>`．`workersDev: false`，`previewUrls: false`（Accessを迂回するURLを作らない）．Workers Logsを有効にし，bodyとheaderはlogに出さない |
| Accessのapp（閲覧） | `usage.<domain>`．userのメールアドレスだけを，GitHubかOTPのログインで許可する |
| Accessのapp（受け口） | `usage.<domain>/v1`．service token `agent-usage-ingest`（期限1年）だけを許可する（Service Auth）．Accessは，より具体的なpathのappを優先する．期限の前に`refresh`（同じclient ID・secretのまま期限を延ばすAPI）で延ばす．secretが漏れたときは`rotate`（client IDを変えずにsecretを作り直し，古いsecretを無効にするAPI）を使い，agenixを差し替える．どちらもAccessのpolicyとWorkerの照合先は変わらない |
| D1 `agent-usage` | 下のschema |
| Cron Trigger | 毎日1回，7日より古い`seen_requests`を消す |
| Workerの変数 | Accessのteam domain，2つのappのaud（D2の決定でpublicのrepoに入れる）．service tokenのclient IDと，閲覧を許すメールアドレス（D3）はWorkerのsecret |

### 認証

Workerは，`/v1/*`と`/api/*`の要求で`Cf-Access-Jwt-Assertion`を検証する．pathごとに受け入れるJWTを分ける．

| path | 受け入れるJWT |
|---|---|
| `/v1/*` | aud = 受け口のapp，`common_name` = service tokenのclient ID |
| `/api/*` | aud = 閲覧のapp，`email`が閲覧を許すメールアドレスのどれかと一致する |

どちらも，issuer = `https://<team>.cloudflareaccess.com`，署名はそのteamのJWKS（`/cdn-cgi/access/certs`）で検証し，algはRS256だけを許し，期限（`exp`・`nbf`）を確かめる．pathごとにaudを分けるので，Accessのpathの正規化とWorkerのroutingが食い違っても，閲覧のJWTでは書き込めず，service tokenでは読めない．service tokenのJWTの`common_name`は，フェーズ1で実物のJWTで確かめる．

画面のファイル（Static Assets）はWorkerを通さず，Accessだけで守る．中身はpublicのrepoと同じで，データは`/api/*`からしか返らないためである．

### D1のschema

```sql
-- 日別の合計．出所ごとに行を分け，読むときに出所の選択（I6）でどちらかを使う．
CREATE TABLE daily (
  day      TEXT NOT NULL,             -- Asia/Tokyoの暦日
  machine  TEXT NOT NULL,
  tool     TEXT NOT NULL,             -- claude | codex
  model    TEXT NOT NULL,             -- codexbarの日別の内訳の行は '*'
  source   TEXT NOT NULL CHECK (source IN ('otel', 'codexbar')),
  kind     TEXT NOT NULL,
  value    REAL NOT NULL,
  PRIMARY KEY (day, machine, tool, model, source, kind)
) WITHOUT ROWID;

-- 5分枠の行．カレンダーの表示に使う．OTelの分だけを入れる．
CREATE TABLE activity (
  bucket       TEXT NOT NULL,         -- Asia/Tokyoの5分枠の開始
  machine      TEXT NOT NULL,
  tool         TEXT NOT NULL,
  project      TEXT NOT NULL,         -- 不明なら ''
  session_key  TEXT NOT NULL,         -- Claudeはsession.id，Codexは起動ID，不明なら ''
  kind         TEXT NOT NULL,         -- tokens | cost_usd | active_user_s | active_cli_s
  value        REAL NOT NULL,
  PRIMARY KEY (bucket, machine, tool, project, session_key, kind)
) WITHOUT ROWID;

-- 機体×ツールごとの最後に受け取った時刻．送信が止まった機体を画面で示す．
CREATE TABLE last_seen (
  machine      TEXT NOT NULL,
  tool         TEXT NOT NULL,
  received_at  INTEGER NOT NULL,      -- Unix秒
  PRIMARY KEY (machine, tool)
) WITHOUT ROWID;

-- （日・機体・ツール）ごとに，いま入っているcodexbarの行の採取の時刻．古い採取で新しい採取を上書きしないために使う．
CREATE TABLE codexbar_captures (
  day          TEXT NOT NULL,
  machine      TEXT NOT NULL,
  tool         TEXT NOT NULL,
  captured_at  INTEGER NOT NULL,      -- 採取の時刻（Unix秒）
  PRIMARY KEY (day, machine, tool)
) WITHOUT ROWID;

-- 同じ要求の再送を二重に足さないための記録．
CREATE TABLE seen_requests (
  hash         TEXT NOT NULL PRIMARY KEY,  -- SHA-256(機体名 + 改行 + 要求のbody)
  received_at  INTEGER NOT NULL
) WITHOUT ROWID;
```

`daily`の種別は，出所とモデルの列で次のように決まる．

| 出所 | `model` | 種別 |
|---|---|---|
| `otel` | モデル名 | `input`・`cache_read`・`cache_write`・`output`・`reasoning`（`output`の内数）・`cost_usd`（Claudeだけ）・`reported_cost_usd`（Codexだけ，I15） |
| `codexbar` | `'*'` | `input`・`cache_read`・`cache_write`・`output`（その日の全モデルの内訳） |
| `codexbar` | モデル名 | `total`・`cost_usd` |

価格表はD1に置かず，repoのJSONにしてWorkerに組み込む．CodexのOTelの日の費用は，APIが日別・モデル別のトークン数を返すときに，この価格表から計算する．

### 不変条件

| ID | 条件 | 実装の位置 |
|---|---|---|
| I1 | 7日以内に同じ機体から届いた同じbodyは，1回しか足さない | `seen_requests`への通常の`INSERT`をbatchの先頭に置き，足し込みと同じD1 batch（transaction）で行う．主キーの違反でbatchが巻き戻ったときだけ，重複として200を返す．hashは機体名とbodyから作る．内容が同じでもbytesが違う再送（作り直したJSON）は除けない．Claude Codeが同梱するexporterの再送が同じbytesかは未確認である |
| I2 | 対象のmetricはdeltaの値だけを足す | 対象のmetricの名前で選んでから，`aggregationTemporality`が1でなければ要求を400で断る．対象外のmetricのtemporalityは見ない |
| I3 | Codexの`total`は保存せず，検算に使う | 同じ系列（resource・scope・モデル・区間・`token_type`以外の属性が同じdatapoint）で`total` = `input` + `output`が成り立たなければ，要求を400で断り，logに理由を出す |
| I4 | トークン数は`input`・`cache_read`・`cache_write`・`output`の4つに分け，4つは重ならない | Claudeはそのまま保存する．Codexは同じ系列で`input` − `cached_input` − `cache_write_input`を`input`，`cached_input`を`cache_read`，`cache_write_input`を`cache_write`とする．引いた値が負なら400で断る．`reasoning`は`output`の内数として保存し，合計に足さない |
| I5 | 日と5分枠は，datapointの`timeUnixNano`（区間の終わり）をAsia/Tokyoに直して決める | 区間の利用量はすべて終わりの時刻に入れる（集計の規約）．時刻の文字列は整数として読む |
| I6 | 出所の選択：（日・機体・ツール）ごとに，codexbarの行があり，かつOTelの行が無いか，codexbarの合計がOTelの合計より1%を超えて大きいときだけ，codexbarの行を使う．それ以外はOTelの行を使う | 読むSQL．合計は4つの種別の和で比べる．OTelが遅れて届けば，次に読むときに選び直される |
| I7 | 個人の情報を保存しない | メールアドレス・accountのID・organizationのID・hostのIDは読まない．projectはrepoの名前だけで，pathは受け取らない |
| I8 | 対象外のmetricは足さない | 対象のmetricの名前の一覧に無いものは無視する |
| I9 | 機体名の無い要求は断る | header `X-Agent-Usage-Machine`が無ければ400 |
| I10 | codexbarの取り込みは，（日・機体・ツール）ごとの置き換えで，何度流しても同じ結果になる．古い採取で新しい採取を上書きしない | 採取の時刻の比較・削除・挿入・時刻の更新を，すべて1つのbatch（transaction）の中のSQLの条件で行う．`codexbar_captures`に送られた採取より新しい時刻がある鍵では，削除・挿入・更新の各文が何もしない．比較を先に読んでからbatchを組まないので，2つの採取が同時に届いても，D1が書き込みを順に処理する中で古い方は効かない．時刻が同じなら後に届いた方で置き換える（同じ機体・ツールで同じ秒に2回採取することは無い前提）．飛ばした日を応答で返す |
| I11 | OTelの足し込みは加算 | `ON CONFLICT DO UPDATE SET value = value + excluded.value` |
| I12 | 毎晩の取り込みは，前回の成功の日から今日までを，14日以上28日以下の範囲で無条件に送る | 「毎晩の取り込みの手順」のとおり．28日は，Claude Codeが古い会話の記録を消すまでの30日（既定）より短いので，記録が消えた後の採取で値を減らすことはない．28日より前で採取できなかった範囲は欠測としてlogに書く |
| I13 | D1への書き込みが成功してから200を返し，失敗したら503を返す | 成功の応答はOTLPの仕様どおりJSONの`{}`．Claude Codeのexporter（OpenTelemetry JS）は429・502・503・504で再送する．Codexのexporter（`opentelemetry-otlp` 0.31.0）は再送しないので，Codexの欠けは毎晩の取り込みとI6で補う |
| I14 | 1要求のdatapointは，メモリで鍵ごとに集約してから，1つのbatchで書く | D1の1文のbound parameterは100個，Freeの1回の起動のqueryは50個まで．`daily`は1文14行まで．取り込みは1要求7日までとし，Workerが組み立てた文の数が40を超える要求は413で断る．取り込みスクリプトは413を受けたら1日ずつ送り直す（1日で40文を超えるのはモデルが約250個ある日で，起きない前提とし，起きたら止まってlogに書く）．表は`WITHOUT ROWID`にし，主キーのほかにindexを作らない |
| I15 | Codexの`codex.turn.cost_microusd`は`reported_cost_usd`として保存し，価格表の計算値と足さない | OpenAIのturn-cost APIの見積もりで，届かないことがある．APIには出さず，照合でD1を直接読む |
| I16 | 値が0のdatapointは`activity`の行を作らない | `last_seen`は，受け付けた要求ごとに更新する（生存の確認）．活動の判定と分ける |
| I17 | Codexの`session_key`は，resourceの`agent_usage.launch_id`．無ければ`''`（セッション不明），projectも`''` | daemonが記録した分や，shimを通らない起動の分は，日別の合計には入り，カレンダーでは機体ごとの帯で描く |
| I18 | 受け付ける値と系列を決めておく | 値は有限で0以上の数だけを受け，そうでなければ400で断る．Codexの系列は`input`・`output`・`total`を必須とし，欠ければ400．`cached_input`・`cache_write_input`・`reasoning_output`は省略可能で，欠ければ0とする．Claudeのdatapointは1つずつ独立に扱う |

### 境界条件

| 条件 | 扱い |
|---|---|
| 「今月」の範囲 | Asia/Tokyoの暦月の1日から今日まで |
| 「直近30日」「直近90日」 | 今日を含めて30日・90日 |
| 日をまたぐdatapoint（開始が前日，終わりが当日） | 終わりの時刻の日に入れる（I5）．日と5分枠は，datapointの終わりの時刻による集計であり，個々の利用の時刻ではない．Codexはターンの終わりに記録するので，長いターンほど利用の時刻から離れる |
| 利用の無い日 | 0として表示する |
| OTelを有効にした日 | 特別に扱わない．その日にcodexbarの値のほうが大きければ，I6でcodexbarが選ばれる |
| 起動済みで，設定の反映後も再起動していないセッション | OTelを送らない．その分はcodexbarの合計に入るので，その日のcodexbarの合計がOTelより1%を超えて大きくなれば，I6でcodexbarが選ばれる．カレンダーには出ない |
| OTelが欠けた日 | 毎晩の取り込みの範囲に入り，codexbarの採取があり，その合計がOTelより1%を超えて大きい日だけ，I6で補われる．採取できなかった日（I12の欠測）は補われない．送信の停止には`last_seen`の警告で1日以内に気づける |
| 保存済みの採取と，次の採取の間の日 | 次の採取の範囲は前回の成功の日（初回は保存済みの採取の日）から始まるので，間は空かない．ただし28日より前の分はI12の欠測になる |
| 古い採取を送り直した | I10で，その鍵より新しい採取が入っている日は飛ばされる |
| 同じ要求の再送 | I1で二重に足さない |
| 機体のheaderだけが違う同じbody | 別の要求として足す（hashに機体名を含む） |
| 価格表に無いモデル | 費用を空にし，そのトークン数を`unpriced_tokens`として返す．画面に「価格未登録」と出す |
| 機体の時計のずれ | 受け取った時刻より1日以上先のdatapointは足さない |
| 1つの要求に複数の日のdatapoint | datapointごとに日を決める |
| Claude Codeの`/clear` | `session.id`が替わるので，カレンダーでは別のセッションとして描く |
| 同じ`session.id`を持つ複数のプロセス（claude-code #56317） | 値を加算するので，どちらの分も数える．bodyが違うのでI1では潰れない |
| 同じCodexのTUIの中のスレッドの切り替え（`/new`など） | 起動IDが同じなので，カレンダーでは1つの帯になる |
| codexbarを動かす機体のタイムゾーンが+0900でない | 取り込みスクリプトが送らずに止まる |
| codexbarの採取に，前の採取に無いモデルがある・無くなったモデルがある | I10の置き換えで，最新の採取のモデルの組になる |
| `*.workers.dev`・preview URL | 作らない．フェーズ1で届かないことを確かめる |

### 回帰の確認

テストはvitestと`@cloudflare/vitest-plugin`（`cloudflare.config.ts`を読み，MiniflareのD1を使う）で行う．D1には本番と同じ`migrations/`のSQLを`applyD1Migrations`で当て，合成のOTLP JSONを送る．

- Claudeの要求1件から，日別の行と5分枠の行が期待どおりにできる
- Codexの要求（`cache_write_input`が0でないもの）から，`total`が捨てられ，`input`が`cached_input`と`cache_write_input`を引いた値になる
- Codexの`total`が`input` + `output`と合わない要求と，引いた値が負になる要求が400で断られ，何も書かれない
- 対象外のmetric（cumulativeのものを含む）が混ざった要求で，利用量だけが保存される
- 対象のmetricがcumulativeの要求が400で断られ，何も書かれない
- 同じ機体から同じbodyを2回送ると，値が1回分のままである．同時に2回送っても同じである
- 同じbodyを別の機体のheaderで送ると，2回分になる
- D1の書き込みが失敗すると503が返る．D1のbindingを包み，batchの末尾に失敗する文を足すテスト用の包みで，`seen_requests`の記帳も巻き戻り，同じ要求を送り直すと1回分だけ足されることを確かめる
- 値が負・非有限の要求と，Codexの必須の系列（`input`・`output`・`total`）が欠けた要求が400で断られる．省略可能な系列が欠けた要求は0として受け付ける
- 日本時間の0時をまたぐdatapointが，終わりの時刻の日に入る．1日以上先のdatapointは足されない
- 値が0のdatapointは`activity`の行を作らず，`last_seen`は更新される
- 起動IDの無いCodexの要求は，`session_key`と`project`が`''`になる
- 出所の選択：OTelだけ→OTel，codexbarだけ→codexbar，codexbarがOTelより1%を超えて大きい→codexbar，codexbarがOTelのちょうど1%大きい（OTel 100・codexbar 101）→OTel，その後にOTelが遅れて届いてcodexbarを超えた→OTel
- codexbarの取り込みを2回流しても値が変わらない．モデルが1つ減った採取を流すと，そのモデルの行が消える
- 新しい採取を入れた後に古い採取を送ると，その日は飛ばされ，応答に飛ばした日が入る．新旧の採取を同時に送っても，新しい採取の値が残る
- 文の数が40を超える取り込みの要求が413で断られ，何も書かれない．Freeの上限の近く（7日・文の数40）の要求は通る
- Codexの費用が価格表どおりに計算され，価格表に無いモデルは費用が空で`unpriced_tokens`に入る
- JWTの検証：無い，署名が違う，issuerが違う，期限切れ，`/v1`に閲覧のaud，`/api`に受け口のaud，`/v1`に別の`common_name`，`/api`に許されていないメールアドレスの要求が，それぞれ403になる

## APIとダッシュボード

| path | 認証 | 内容 |
|---|---|---|
| `POST /v1/metrics` | service token | OTLP/HTTP JSONを受けて足し込む |
| `POST /v1/import/codexbar` | service token | 取り込みスクリプトが作った採取（機体・ツール・採取の時刻・日ごとの内訳とモデル別の合計，7日まで）で置き換える．飛ばした日を返す |
| `GET /api/summary?range=month\|30d\|90d&group=machine\|tool\|model` | ログイン | 日ごとと期間の合計（種別ごとのトークン数・費用），（日・機体・ツール）ごとに選ばれた出所，費用の算出元，`unpriced_tokens`，機体×ツールの`last_seen` |
| `GET /api/activity?from=&to=` | ログイン | 5分枠の行（カレンダー用） |
| `GET /` ほか | ログイン（Accessだけ） | ダッシュボード（Workers Static Assets） |

codexbarが選ばれた（日・機体・ツール）では，モデル別の内訳（input・outputなど）が無い．APIは，その部分のモデル別の種別を`null`として返し，日別の全モデルの内訳は返す．費用の算出元は，ClaudeのOTelの日はClaude Codeの報告値，CodexのOTelの日は価格表，codexbarの日はcodexbarの値である．

ダッシュボードには，先行事例の利用者の声（prior-art.md）から次を入れる．

- 費用はAPIの料金を基準にした推計であると明記する
- 費用とoutputのトークン数を主に見せる．cacheの読み込みが合計の大半を占め，合計のトークン数だけでは費用と食い違って見えるためである
- codexbarが選ばれた日に印を付け，モデル別の内訳が無い部分は「内訳なし」と出す
- 費用の算出元（Claude Codeの報告値・価格表・codexbar）を注記する
- 機体×ツールごとの最後の受信時刻を出し，1日以上届いていなければ警告する
- 価格表に無いモデルは，費用を0ではなく「価格未登録」と出し，その期間の合計が一部であることを示す
- カレンダーでは，Claudeは`session.id`ごと，Codexは起動IDごとに帯を描き，セッション不明のCodexの分は機体ごとの1本の帯にまとめる．週は日本時間の月曜始まりとし，最後の活動枠が終わってから15分以上空いたところで帯を分ける．日をまたぐ帯は各日に分けて表示する

## 技術の選定

- **Worker**：TypeScriptとHono．Cloudflare Workersで標準的に使われ，先行のccunified-dashboard・cc-monitor-workerも採用している．JWTの検証はHonoの`Jwt.verifyWithJwks`に署名方式・issuer・audience・期限の検証を指定し，検証済みのclaimで主体を照合する
- **DB**：D1．保存期間の期限が無く，Workerからbindingで使える
- **画面**：Workers Static Assetsに置くHTMLとTypeScript．グラフはcdnjsのChart.js（版を固定）
- **テスト**：vitestと`@cloudflare/vitest-plugin`
- **Cloudflareの操作**：cf（Cloudflareの新しい公式CLI）．設定は`cloudflare.config.ts`，buildはCloudflareのVite pluginで行う．Cloudflareは，cfの正式版の後はwranglerを保守だけにすると告げているので，長く使う構成としてcfを選ぶ．cfとVite pluginの2.0は2026-12-04の時点でrc（release candidate）なので，版を固定する．Accessの操作は，確かめ済みのCloudflareの公式MCPで行い，cfのログインのscopeを広げない
- **開発環境**：repoのnix devshell（node 22）．cfはdevDependenciesに入れる．基本の環境にnodeを置かない方針に合わせる
- **機体の側のスクリプト**：bash・jq・curl．codexbarの出力からprojectのpathを落としてから送る
