# 構成と設計

複数の機体で動くcoding agent（Claude Code・Codex，後にOpenClaw）の利用量を，CloudflareのWorkerとD1に集め，1つのダッシュボードで見るための設計である．

## 用語

| 語 | 意味 |
|---|---|
| 機体 | 利用量を送る計算機（Mac，VM）．D1では`machine`列の値で区別する |
| ツール | 利用量を出すagentの種類（`claude`・`codex`）．D1では`tool`列 |
| 種別 | トークンの種類と費用．D1では`kind`列 |
| 出所 | 行の元になった記録（`otel`・`codexbar`）．D1では`source`列 |
| 日 | Asia/Tokyoの暦日 |
| 5分枠 | Asia/Tokyoの5分刻みの時間枠．開始時刻で表す |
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
| 毎晩の点検で，codexbarがOTelより多い日だけを取り込む | 取り込んだ後にOTelが遅れて届いても表示がcodexbarのまま固定され，点検を逃した日も拾えない．毎晩の採取を無条件に送り，出所の選択を読むときに行う形にした |
| CodexのTUIを`--no-daemon`で起動させ，常にTUIのプロセスから送らせる | 2026-12-04の観測では，daemonが動いていてもTUIが自分で送った．userのCodexの動きを変えずに済むので，起動IDの無い利用量を「セッション不明」として扱う形にした |
| 画面のファイル（Static Assets）もWorkerでJWTを検証する（`run_worker_first`） | 画面のファイルはpublicのrepoと同じ内容で，秘密を含まない．データを返す`/api/*`と，書き込む`/v1/*`だけをWorkerで検証する |

## 観測した事実

### OTLP（2026-12-04，Mac Studio，Claude Code 2.1.333・Codex CLI 0.172.0）

手元に立てた受け口に，`claude -p`・`codex exec`・CodexのTUIを送らせて採取した．生の採取データは個人の情報（メールアドレス・ホスト名）を含むのでrepoに入れない．テストには合成データを使う．

| 項目 | Claude Code | Codex |
|---|---|---|
| 送信先のpath | `/v1/metrics`（`OTEL_EXPORTER_OTLP_ENDPOINT`に足される） | `metrics_exporter`に書いたURLそのもの |
| 形式 | JSON，`aggregationTemporality` = 1（delta）．時刻（`timeUnixNano`）は文字列 | JSON，delta．時刻は文字列 |
| 1回の大きさ | 2〜9KB | 1.0〜1.6MB（`codex exec`の終了時に2回，TUIで2回観測）．74個のmetricの大半は内部の診断で，利用量のdatapointは1ターンあたり6〜12個 |
| 利用量の記録 | トークン数と費用はSum | トークン数はhistogramのsum．値が0のdatapointも送る |
| 利用量のdatapointのその他の属性 | `session.id`ほか | `originator`・`session_source`・`app.version`・`auth_mode`ほか．セッションのIDは無い |
| `OTEL_RESOURCE_ATTRIBUTES` | resourceと各datapointの属性に入る | resourceの属性に入る |
| 送信のheader | `otelHeadersHelper`に置いたスクリプトのJSONが届く | `otel.headers_helper`に置いたスクリプトのJSONが届く |
| 時間のmetric | `claude_code.active_time.total`（`type` = user・cli） | 無い |

Codexの`input`は`cached_input`と`cache_write_input`を含み，`output`は`reasoning_output`を含む（`total` = `input` + `output`）．`cache_write_input`が`input`の内数であることは，Codexのソース（`codex-rs/codex-api/src/sse/responses.rs`のテストのfixture：input=100・cached=40・cache_write=60・output=10・total=110）で確かめた．

### Codexのdaemon（2026-12-04，Mac Studio）

personalの`CODEX_HOME`では，managed daemon（`codex app-server --managed-daemon`，0.174.0）が常駐していた．`codex --help`は`--no-daemon`を「shared background serverが動いていても使わない」と説明しており，既定のTUIは条件を満たすとdaemonにつなぐ．daemonにつないだ場合，利用量はdaemonのプロセスが記録し，resourceの属性はdaemonの環境から読まれる（Codexのソース rust-v0.172.0）．

既定のTUIと`--no-daemon`のTUIを，`OTEL_RESOURCE_ATTRIBUTES`に別々の目印を付けて1回ずつ起動した．どちらも，TUIのプロセス（0.172.0）が自分の目印付きで利用量を送った．この時点のMac Studioでは，TUIはdaemonを経由していない．CLIの版がdaemonとそろったときなど，条件によってdaemonを経由しうる．

### codexbarの採取（2026-12-03，Mac Studio）

| 項目 | Claude | Codex |
|---|---|---|
| 日別の内訳 | `inputTokens`・`outputTokens`・`cacheReadTokens`・`cacheCreationTokens`・`totalTokens`・`totalCost` | `inputTokens`・`outputTokens`・`cacheReadTokens`・`totalTokens`・`totalCost`（`cacheCreationTokens`は無い） |
| 合計の関係 | `totalTokens` = input + output + cacheRead + cacheCreation | 2026-10-03以前の日は`totalTokens` = input + cacheRead + outputで，`inputTokens`はキャッシュを含まない．2026-10-04以後の日は`totalTokens` = input + outputで，`inputTokens`がcacheReadを含む（2026-12-07に，取り込んだ53日分で確かめた） |
| モデル別 | `modelBreakdowns[]`の`modelName`・`totalTokens`・`cost`だけで，内訳は無い | 同じ |
| 日の区切り | 機体のタイムゾーン | 同じ |

Claudeでは，codexbarの日別の内訳はOTelを正規化した4つの種別とそれぞれ対応する．Codexでは，codexbarに`cacheCreationTokens`が無く，キャッシュ書き込みが`inputTokens`に含まれるかは確かめていない．このため，OTelとcodexbarは合計で比べ，種別ごとの差は記録だけにする．codexbarの値にはOTelの正規化を当てない．

`inputTokens`の意味が日によって変わるので，取り込みは`inputTokens`を使わない．日別のinputは，モデル別の`totalTokens`の和からcacheRead・cacheCreation・outputを引いて求める．この値は，Claudeの74日分とCodexの53日分のすべてで，キャッシュを含まないinputになった（2026-12-08，本番のD1）．

## 送る側の設定

Claude Codeの設定はdotfilesの`claude/settings.json`，Codexの設定は`codex/config.toml`に置く．ヘッダーヘルパーは起動時と既定で29分ごとに実行される．Codexでは`CODEX_HOME`を作業ディレクトリにするため，ヘルパーを絶対パスで指定する．

機体名をheaderで送るのは，shimを通らない起動（Desktop Appなど）でも機体を識別するためである．機体ごとに別のservice tokenを発行し，Workerがtokenから機体を引く方式も考えたが，機体ごとのsecretと，tokenと機体名の対応表が増える．持ち主1人の機体だけを扱うので，1つのtokenとheaderにした．

`OTEL_*`の環境変数はshellでexportしない．CodexのSDKは`OTEL_EXPORTER_OTLP_HEADERS`を読み，既定の送信先（Statsig）への経路でもこの変数を見るので，WorkerのtokenがOpenAI側へ送られうる．Claude Codeの値はsettings.jsonの`env`に，Codexの値はconfig.tomlに書く．shimが渡すのは，claude・codexのプロセスへの`OTEL_RESOURCE_ATTRIBUTES`だけである．

機体側のスクリプトは[client](../client/README.md)を正本とし，dotfiles-privateのflake inputで版を固定する．各機体でのPATHへの配置とlaunchdのjob登録もdotfiles-privateが担う．毎晩の再採取の上限を28日としたのは，Claude Codeが既定で30日を過ぎた記録を消すためである．

## 受け取る側

閲覧用のAccess appは所有者のメールアドレスにGitHubかOTPでのログインを許す．より具体的な`/v1`のappは有効期間1年のservice tokenを使う．[更新と漏えい時の手順](phase-1.md#service-tokenの更新)を参照する．Accessを迂回するURLを作らず，APIではpathごとにaudと主体を照合する．これにより閲覧のログインと書き込みの権限を分ける．

[D1の定義](../migrations/0001_initial.sql)で，codexbarのモデル`*`は全モデルの日別内訳を表す．モデル別に得られるのは合計と費用だけである．

### 集計の判断

- 同一機体からの再送は7日間，元のbodyのバイト列で識別する．Claude Codeのexporterが再送時にも同じバイト列を使うかは未確認である．Codexのexporterは観測時の版では再送しないため，欠けは毎晩の採取で補う．
- OTelではdeltaだけを数える．入力，キャッシュの読み書き，出力を重複なく数えるため，Codexのtotalは検算に使い，reasoningは出力の内数とする．日の境界と5分枠は日本時間の区間終了時刻で決める．長いターンでは利用時刻と記録時刻が離れる．
- I6（出所の選択）：同じ日・機体・ツールについて，OTelが無いか，codexbarの合計がOTelより1%を超えて大きいときは，採取があればcodexbarを使う．それ以外はOTelを使う．選択は読むたびに行う．
- 設定反映前から動いているセッションは再起動までOTelを送らず，カレンダーには現れない．日別の合計は採取のある範囲でしか補えない．[初回照合](phase-5.md)で分かったCodexのinputの重複は，合計と出所の選択に影響する．
- 古い採取が同時に届いても新しい採取を上書きしないよう，日ごとの時刻比較と置換を同じtransactionに含める．同じ機体・ツールが同じ秒に2回採取することは想定していない．
- 個人を識別する属性やプロジェクトの絶対パスは保存しない．Codexが報告する費用は届かないことがあり，[価格表](prices.md)による推計との照合にだけ使う．
- D1 Freeには1起動50クエリと1文100パラメータの上限がある．1日だけでも書き切れないほどのモデル数は想定していない．

### カレンダーと費用の読み方

Claude Codeは`/clear`でセッションが替わる．同じ`session.id`を複数プロセスが使う場合（claude-code #56317）は両方の利用を数える．CodexはTUI内でスレッドを切り替えても起動IDが同じで，同じ帯になる．daemonなど起動IDの無い分は機体ごとの帯にまとめる（I17）．

[先行事例](prior-art.md)をもとに，費用の推計と出力トークン数を主に表示する．キャッシュの読み込みがトークンの大半を占めるため，合計トークン数と費用は必ずしも比例しない．

## 技術の選定

Workerには先行事例でも使われたHonoを，履歴には保存期限がなくWorkerから直接使えるD1を選んだ．Cloudflareがcf正式版の後はwranglerを保守だけにすると告知したため，cfを選んだ．導入時点ではcfとVite pluginがrcであり，版を固定する．Accessの操作は公式MCPに任せてcfのOAuth scopeを広げない．Nodeは開発時だけrepoのNix devshellから使う．
