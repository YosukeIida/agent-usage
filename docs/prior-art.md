# 先行事例

2026-12-04 に調べた、coding agent の利用量を集計するツールと、その利用者の声・構造上の評価をまとめる。利用者の声は GitHub の issue と Hacker News に偏っている。各ツールは実際に動かしては確かめていない。

## ローカルの記録を読むツール

| ツール | 方式 | 言語・license・成熟度 | 利用者の声 | 構造上の評価と、借りるもの |
|---|---|---|---|---|
| [ccusage](https://github.com/ccusage/ccusage) | 実行のたびにローカルの記録を読む。保存しない | Rust、MIT、約2万 stars、週数回の release | 称賛：定額プランで API 換算の何倍使ったかが分かる（[HN](https://news.ycombinator.com/item?id=44611097)）。苦情：Codex の subagent で 91 倍の過大計上（#950）、UTC で日を区切り「今日」が $0（#778）。要望：複数の機体の合算（[#222](https://github.com/ccusage/ccusage/issues/222)、2026-10 に作者が再び開いた） | 重複除去（`message.id` と `requestId` の hash）と価格表の更新が最も厚い。価格が無いモデルを 0 と区別する印（`missingPricing`）を借りる |
| [cc-calendar](https://github.com/atinfinity/cc-calendar) | `~/.claude/projects` の会話の記録を読み、localhost に週・日・月・年の表示を出す | Python、MIT、17 stars、2026-10 開始 | 第三者の issue は無い | カレンダーの手本。15 分の無操作でセッションを分ける描き方、費用を要求の時刻で日に配分する方式、継続したセッションに写った前の履歴を除く処理を借りる。価格表に無いモデルを $0 で合計する点は避ける |
| [CodexBar](https://github.com/steipete/CodexBar) | macOS のメニューバーと CLI。`codexbar cost` がローカルの記録を日別に集計する | Swift、MIT、約2.4万 stars | 苦情：肥大化と遅さ（#1364、37 reactions）、API 換算を請求額と誤解（#549）、cached input の二重課金で 2.7〜4.6 倍（#1796）。作者は「日別の合計では、機体の間で写した記録の重複を除けない」として合算を見送った（[#3036](https://github.com/steipete/CodexBar/issues/3036)） | 過去分の取り込み元。粒度は日で、日の区切りは各機体のタイムゾーン。`projects[].path` を出すので、取り込む前に落とす |
| [Claude-Code-Usage-Monitor](https://github.com/Maciek-roboblog/Claude-Code-Usage-Monitor) | 端末のリアルタイムの表示 | Python、MIT、約8,800 stars | 「トークンではなく金額しか気にしない」（[HN](https://news.ycombinator.com/item?id=44317508)）、「プランの何%を使ったかを 1 行で」（[HN](https://news.ycombinator.com/item?id=44317332)）。v4 で「Claude の 30 日の削除を越えて残る」保存庫を足した | 保存はサーバ側に必要、という判断の裏付け |
| [splitrail](https://github.com/Piebald-AI/splitrail) | localhost の表示（今日・24時間・7日・30日・90日・全期間）と、Splitrail Cloud への送信 | Rust、MIT、232 stars | 苦情：Cloud への送信が遅い（#95）、TLS の検証を切っている（#93） | メッセージごとの hash で再送を二重にしない方式と、project の path を送らず hash だけを送る方式を借りる。`otel export` で過去分を送ると、送った日に載る |
| [sniffly](https://github.com/chiphuyen/sniffly) | localhost の表示と、共有リンク | Python、MIT、約16か月更新なし | 「なぜ Claude Code の OTel ではなくローカルの JSON を読むのか」（[HN](https://news.ycombinator.com/item?id=45082576)） | 共有機能はプライバシーの事故の起点になる |

## 複数の機体を集めるツール

| ツール | 方式 | 言語・license・成熟度 | 利用者の声・不具合 | 構造上の評価と、借りるもの |
|---|---|---|---|---|
| [ccunified-dashboard](https://github.com/IAmForeverAloneToo/ccunified-dashboard) | 各機体の Go の agent が ccusage の日別の合計を 15〜60 分ごとに送り、Cloudflare の Worker（Hono）と D1 に保存する。期間は今日・7日・30日・90日・1年・全期間 | TypeScript・Go、MIT、0 stars、2026-10 開始。配布は Windows と Linux（x86-64）だけ | 第三者の issue は無い | 計画に最も近い。機体の日・ツールの行を 1 transaction で置き換える方式、記録が消えた日をダッシュボードから消さない規則、タイムゾーンをダッシュボードで 1 つに固定する規則を借りる。macOS の配布が無く、セッションの粒度も無い |
| [aiusage](https://github.com/juliantanx/aiusage) | 各機体のローカルの SQLite を GitHub・S3・R2 経由で同期する。OpenClaw にも対応 | TypeScript、MIT、148 stars | 他の機体から取り込んだ記録を自分の分として送り直し、何重にも数えた（1.5.13 以前）。`clean --before` で cloud の全データを消した（#100） | ファイルで同期する方式の故障の見本。行に来歴（自分の分か取り込んだ分か）を持たせる修正は参考になる |
| [aitrack](https://github.com/bircni/aitrack) | 利用者の git repo に機体ごとの JSON を置く。同じ日は多い側を採る | Rust、MIT、4 stars | ― | 3 日送信の無い機体に `(stale)` を付ける表示と、帰属できない分を `(unattributed)` と明示する方式を借りる。「多い側を採る」は、修正で値が減る場合に誤る |
| [tokmon](https://github.com/ttthree/tokmon)・[ccusage-hub](https://github.com/CingyQ/ccusage-hub) | private の GitHub repo、または SSH で生の記録を中央の機体へ集める | TypeScript・shell、MIT、0 stars | ― | 生の記録を集めれば重複を正しく除けるが、会話の本文も集めることになる |
| [toki-sync](https://github.com/korjwl1/toki-sync) | 各機体の daemon が記録を監視し、自前のサーバへ送る | Rust、MIT、4 stars | 重複除去の key が衝突し、Codex の 638 件が 1 件に潰れた（toki #11） | 重複除去を強くしすぎると過少に数える例 |
| [toard](https://github.com/devy1540/toard) | 各機体の shim が送り、PostgreSQL に保存する。OTLP の受信から記録の読み取りへ移った | Next.js、MIT、archive 済み | 移行の記録（[design-usage-pull.md](https://github.com/devy1540/toard/blob/main/docs/design-usage-pull.md)）：telemetry の環境変数は起動時に一度だけ読まれ、起動済みのプロセスは再起動まで計測されない。Desktop と IDE は shim を通らない。OTLP と記録の読み取りを同時に動かすと二重に数えた | 計画と同じ構成で起きた問題の記録として最も重要。ツールごとに、どちらの経路で数えるかを 1 つに決める関門をサーバに置いた |
| [TokenMaxing](https://tokenmaxing.app) | デスクトップアプリがローカルの記録を読み、SaaS へ送る | OSS かは未確認 | 「同期済みの履歴は、ローカルの記録が消えても残る」を売りにする | データが第三者に渡る |

## OTel で集めるツール

| 対象 | 方式 | 言語・license・成熟度 | 利用者の声・不具合 | 構造上の評価と、借りるもの |
|---|---|---|---|---|
| [Claude Code の monitoring](https://code.claude.com/docs/en/monitoring-usage) | 組み込みの OTel の export。metric の temporality の既定は delta。`OTEL_RESOURCE_ATTRIBUTES` のキーは datapoint にも付く（2.1.161 以降） | 公式 | export が何も出さずに止まる退行が繰り返し起きている（claude-code #50567・#91165・#66401）。同じ `session.id` の複数のプロセスが別々の値を送る（#56317、open）。Desktop App は project の settings の `OTEL_RESOURCE_ATTRIBUTES` を読まない（#93338） | delta・datapoint への属性の複製・`claude_code.cost.usage` をそのまま使う。export の停止に気づくため、最後の受信時刻を画面に出す |
| [Claude Code の Analytics](https://code.claude.com/docs/en/analytics) | claude.ai の Team・Enterprise 向けの集計画面 | 公式 | 利用者別のトークンと費用は OTel で取るよう文書が案内している。個人の Pro・Max は対象外 | 個人のプランでは使えない |
| [anthropics/claude-code-monitoring-guide](https://github.com/anthropics/claude-code-monitoring-guide) | Docker の Collector と Prometheus | LICENSE のファイル無し | ― | Prometheus の構成の参考 |
| [ColeMurray/claude-code-otel](https://github.com/ColeMurray/claude-code-otel) | Docker の OTel Collector・Prometheus・Loki・Grafana | MIT、526 stars、2025-06 から更新なし | 日・月の費用を集計できない（#19）。セッション数のパネルが常に 0（PR #11。counter の series が約 5 分で捨てられる） | まれにしか増えない counter と delta は、Prometheus と相性が悪い。パネルの構成の参考にとどめる |
| [cc-monitor-worker](https://github.com/Suntory-N-Water/cc-monitor-worker) | Cloudflare の Worker（Hono）と D1 で、Claude Code の OTLP JSON（logs と metrics）を受ける | LICENSE のファイル無し、0 stars | 記事のテーブル名と現在の schema が合わない | 最も近い前例。D1 の bound parameter（1 文 100 個）に合わせて行を分ける処理を借りる。一意の key の列が NULL を許すため再送で二重に数えうる点、datapoint ごとに await する点、生のデータを期限なく保存する点は避ける。histogram を読まないので Codex には使えない |
| [fiberplane/otel-worker](https://github.com/fiberplane/otel-worker) | Rust の OTLP/HTTP の受け口を Worker に置き、trace を D1 に保存する | MIT・Apache-2.0、archive 済み | ― | metric には使えない。Worker の上で protobuf を復号できる前例として、OpenClaw の対応の参考になる |
| Grafana Cloud | Claude Code の integration（`http/protobuf`、cumulative が必須） | 商用 | Mimir は delta を受けると 400 を返す（codex #38655） | 無料の保存期間は 14 日 |
| AWS CloudWatch Coding Agent Insights | Claude Code・Codex・Copilot の OTLP の metric を受ける | 商用 | 文書は「Codex の版によっては header の値の中の環境変数を展開しない」と注記している | Codex の利用者の属性を `OTEL_RESOURCE_ATTRIBUTES` で付ける手順は、この計画と同じ |
| [DX の Codex コネクタ](https://docs.getdx.com/connectors/codex-otel/) | Codex の metric だけを受ける。`protocol = "json"` と delta が必須 | 商用 | ― | Codex の側の設計が最も近い |
| [Codex の OTel](https://github.com/openai/codex/tree/main/codex-rs/otel) | `[otel] metrics_exporter` に OTLP/HTTP の URL（`/v1/metrics` まで書く）。既定の送信先は Statsig | 公式 | `exporter` だけを設定して metric が届かない（codex #33668）。送信は best-effort で再送しない | `token_type = total` を捨て、histogram の `sum` を読む。`codex.turn.cost_microusd`（OpenAI の turn-cost API の見積もり）は検算に使う |
| [OpenClaw の diagnostics-otel](https://docs.openclaw.ai/gateway/opentelemetry) | OTLP/HTTP の protobuf だけを送る。`openclaw.tokens`・`openclaw.cost.usd` | MIT | ― | `total` と `prompt` を含むので、足すと二重に数える。temporality は cumulative の可能性がある（未確認）。完成の後に、protobuf の受信か別の経路で足す |

## 繰り返し出る需要

1. 全機体の合計（ccusage #222、CodexBar #2845・#3036）
2. 30 日を越える長期の履歴・使い始めてからの合計（CodexBar #1708、Usage-Monitor の保存庫）
3. API 換算とサブスクリプションの料金の比較（HN、cc-calendar、CodexBar #549）
4. 期間の表示：当月の累計、週、今日・7日・30日・90日・全期間、前の期間との比較
5. project・ブランチ別、モデル別、subagent を含めること
6. 軽さ（CodexBar #1364、「1 行で」の要望）

## 繰り返し出る故障

1. 記録の重複による過大計上：Claude Code の 1 つの応答が content block ごとの行に分かれる（toki #9）、継続したセッションに前の履歴が写る、Codex の fork・subagent で親の履歴が写る（ccusage #950、CodexBar #2037、toard の約19.5億トークンの取り消し）
2. 重複除去が強すぎることによる過少計上（toki #11）
3. 機体の間の重複：日別の合計を足すと、写した記録の重複を除けない（CodexBar #3036）
4. 履歴の消失：Claude Code は既定で 30 日より古い記録を消す。設定を無視して消えた報告もある（[claude-code #41458](https://github.com/anthropics/claude-code/issues/41458)）
5. 価格のずれ：新しいモデルが $0 になる、Codex の cached input の二重課金
6. タイムゾーン：UTC で日を区切る、DST の扱い
7. 送信の滞留と、サーバの停止

## 計画への反映

| 教訓 | この計画での扱い |
|---|---|
| 機体×ツールごとに、数える経路を 1 つにする（toard、CodexBar #3036） | 出所の優先の規則 I6。codexbar の行がある日は codexbar だけを使う |
| 起動済みのプロセスは、設定を変えても再起動まで送らない（toard） | OTel の開始日 T0 を「照合で初めて合格した日」とし、それまでの日は codexbar から取り込む（plan.md のフェーズ3・5） |
| サーバに届いた日は消さない（ccunified、aitrack） | 取り込みは上書き（I10）で、消す操作を作らない |
| 日別の合計を機体の間で足すのは、範囲が重ならないときだけ（CodexBar #3036） | OTel は各機体が自分の分を送るので重ならない。取り込みの前に、機体の間で記録を写していないことを確かめる |
| タイムゾーンを 1 つに固定する（ccunified） | 日と 5分枠は Asia/Tokyo（I5） |
| 価格の無いモデルを 0 と区別する（ccusage、CodexBar） | 費用を空にし、「価格未登録」と出す |
| Codex の input から cached を引く（CodexBar #1796） | I4 |
| API 換算であり請求額ではないと示す（CodexBar #549） | ダッシュボードに明記する |
| 送信の止まった機体を示す（aitrack、ccunified） | `last_seen` の表と警告 |
| project の path を送らない（splitrail、ccunified） | 取り込みスクリプトが path を落とす。OTel では git の top の名前だけを送る |
| 合計のトークン数より費用と output を見せる（CodexBar #602） | ダッシュボードの要件 |
| 再送を二重にしない（splitrail） | I1（要求の body の hash）。datapoint の属性を key にする方式は、同じ属性の複数のプロセスの値を 1 つに潰すので採らない（claude-code #56317） |
| delta だけを受け、cumulative を和として扱わない（claude-code #81991、Grafana） | I2 |
| D1 に書けてから 2xx を返す。失敗は 503（OpenTelemetry JS は 503 で再送し、500 では再送しない） | I13 |
| `OTEL_*` を shell で export しない（Codex の既定の送信先へ token が漏れうる） | architecture.md の送る側の設定 |
| Codex の `total` と、OpenClaw の `total`・`prompt` を足さない | I3、完成の後の E1 |
