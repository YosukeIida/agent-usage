# 先行事例

2026-12-04に調べた，coding agentの利用量を集計するツールと，その利用者の声・構造上の評価をまとめる．利用者の声はGitHubのissueとHacker Newsに偏っている．各ツールは実際に動かしては確かめていない．

## ローカルの記録を読むツール

| ツール | 方式 | 言語・license・成熟度 | 利用者の声 | 構造上の評価と，借りるもの |
|---|---|---|---|---|
| [ccusage](https://github.com/ccusage/ccusage) | 実行のたびにローカルの記録を読む．保存しない | Rust，MIT，約2万stars，週数回のrelease | 称賛：定額プランでAPI換算の何倍使ったかが分かる（[HN](https://news.ycombinator.com/item?id=44611097)）．苦情：Codexのsubagentで91倍の過大計上（#950），UTCで日を区切り「今日」が$0（#778）．要望：複数の機体の合算（[#222](https://github.com/ccusage/ccusage/issues/222)，2026-10に作者が再び開いた） | 重複除去（`message.id`と`requestId`のhash）と価格表の更新が最も厚い．価格が無いモデルを0と区別する印（`missingPricing`）を借りる |
| [cc-calendar](https://github.com/atinfinity/cc-calendar) | `~/.claude/projects`の会話の記録を読み，localhostに週・日・月・年の表示を出す | Python，MIT，17 stars，2026-10開始 | 第三者のissueは無い | カレンダーの手本．15分の無操作でセッションを分ける描き方，費用を要求の時刻で日に配分する方式，継続したセッションに写った前の履歴を除く処理を借りる．価格表に無いモデルを$0で合計する点は避ける |
| [CodexBar](https://github.com/steipete/CodexBar) | macOSのメニューバーとCLI．`codexbar cost`がローカルの記録を日別に集計する | Swift，MIT，約2.4万stars | 苦情：肥大化と遅さ（#1364，37 reactions），API換算を請求額と誤解（#549），cached inputの二重課金で2.7〜4.6倍（#1796）．作者は「日別の合計では，機体の間で写した記録の重複を除けない」として合算を見送った（[#3036](https://github.com/steipete/CodexBar/issues/3036)） | 過去分の取り込み元．粒度は日で，日の区切りは各機体のタイムゾーン．`projects[].path`を出すので，取り込む前に落とす |
| [Claude-Code-Usage-Monitor](https://github.com/Maciek-roboblog/Claude-Code-Usage-Monitor) | 端末のリアルタイムの表示 | Python，MIT，約8,800 stars | 「トークンではなく金額しか気にしない」（[HN](https://news.ycombinator.com/item?id=44317508)），「プランの何%を使ったかを1行で」（[HN](https://news.ycombinator.com/item?id=44317332)）．v4で「Claudeの30日の削除を越えて残る」保存庫を足した | 保存はサーバ側に必要，という判断の裏付け |
| [splitrail](https://github.com/Piebald-AI/splitrail) | localhostの表示（今日・24時間・7日・30日・90日・全期間）と，Splitrail Cloudへの送信 | Rust，MIT，232 stars | 苦情：Cloudへの送信が遅い（#95），TLSの検証を切っている（#93） | メッセージごとのhashで再送を二重にしない方式と，projectのpathを送らずhashだけを送る方式を借りる．`otel export`で過去分を送ると，送った日に載る |
| [sniffly](https://github.com/chiphuyen/sniffly) | localhostの表示と，共有リンク | Python，MIT，約16か月更新なし | 「なぜClaude CodeのOTelではなくローカルのJSONを読むのか」（[HN](https://news.ycombinator.com/item?id=45082576)） | 共有機能はプライバシーの事故の起点になる |

## 複数の機体を集めるツール

| ツール | 方式 | 言語・license・成熟度 | 利用者の声・不具合 | 構造上の評価と，借りるもの |
|---|---|---|---|---|
| [ccunified-dashboard](https://github.com/IAmForeverAloneToo/ccunified-dashboard) | 各機体のGoのagentがccusageの日別の合計を15〜60分ごとに送り，CloudflareのWorker（Hono）とD1に保存する．期間は今日・7日・30日・90日・1年・全期間 | TypeScript・Go，MIT，0 stars，2026-10開始．配布はWindowsとLinux（x86-64）だけ | 第三者のissueは無い | 計画に最も近い．機体の日・ツールの行を1 transactionで置き換える方式，記録が消えた日をダッシュボードから消さない規則，タイムゾーンをダッシュボードで1つに固定する規則を借りる．macOSの配布が無く，セッションの粒度も無い |
| [aiusage](https://github.com/juliantanx/aiusage) | 各機体のローカルのSQLiteをGitHub・S3・R2経由で同期する．OpenClawにも対応 | TypeScript，MIT，148 stars | 他の機体から取り込んだ記録を自分の分として送り直し，何重にも数えた（1.5.13以前）．`clean --before`でcloudの全データを消した（#100） | ファイルで同期する方式の故障の見本．行に来歴（自分の分か取り込んだ分か）を持たせる修正は参考になる |
| [aitrack](https://github.com/bircni/aitrack) | 利用者のgit repoに機体ごとのJSONを置く．同じ日は多い側を採る | Rust，MIT，4 stars | ― | 3日送信の無い機体に`(stale)`を付ける表示と，帰属できない分を`(unattributed)`と明示する方式を借りる．「多い側を採る」は，修正で値が減る場合に誤る |
| [tokmon](https://github.com/ttthree/tokmon)・[ccusage-hub](https://github.com/CingyQ/ccusage-hub) | privateのGitHub repo，またはSSHで生の記録を中央の機体へ集める | TypeScript・shell，MIT，0 stars | ― | 生の記録を集めれば重複を正しく除けるが，会話の本文も集めることになる |
| [toki-sync](https://github.com/korjwl1/toki-sync) | 各機体のdaemonが記録を監視し，自前のサーバへ送る | Rust，MIT，4 stars | 重複除去のkeyが衝突し，Codexの638件が1件に潰れた（toki #11） | 重複除去を強くしすぎると過少に数える例 |
| [toard](https://github.com/devy1540/toard) | 各機体のshimが送り，PostgreSQLに保存する．OTLPの受信から記録の読み取りへ移った | Next.js，MIT，archive済み | 移行の記録（[design-usage-pull.md](https://github.com/devy1540/toard/blob/main/docs/design-usage-pull.md)）：telemetryの環境変数は起動時に一度だけ読まれ，起動済みのプロセスは再起動まで計測されない．DesktopとIDEはshimを通らない．OTLPと記録の読み取りを同時に動かすと二重に数えた | 計画と同じ構成で起きた問題の記録として最も重要．ツールごとに，どちらの経路で数えるかを1つに決める関門をサーバに置いた |
| [TokenMaxing](https://tokenmaxing.app) | デスクトップアプリがローカルの記録を読み，SaaSへ送る | OSSかは未確認 | 「同期済みの履歴は，ローカルの記録が消えても残る」を売りにする | データが第三者に渡る |

## OTelで集めるツール

| 対象 | 方式 | 言語・license・成熟度 | 利用者の声・不具合 | 構造上の評価と，借りるもの |
|---|---|---|---|---|
| [Claude Codeのmonitoring](https://code.claude.com/docs/en/monitoring-usage) | 組み込みのOTelのexport．metricのtemporalityの既定はdelta．`OTEL_RESOURCE_ATTRIBUTES`のキーはdatapointにも付く（2.1.161以降） | 公式 | exportが何も出さずに止まる退行が繰り返し起きている（claude-code #50567・#91165・#66401）．同じ`session.id`の複数のプロセスが別々の値を送る（#56317，open）．Desktop Appはprojectのsettingsの`OTEL_RESOURCE_ATTRIBUTES`を読まない（#93338） | delta・datapointへの属性の複製・`claude_code.cost.usage`をそのまま使う．exportの停止に気づくため，最後の受信時刻を画面に出す |
| [Claude CodeのAnalytics](https://code.claude.com/docs/en/analytics) | claude.aiのTeam・Enterprise向けの集計画面 | 公式 | 利用者別のトークンと費用はOTelで取るよう文書が案内している．個人のPro・Maxは対象外 | 個人のプランでは使えない |
| [anthropics/claude-code-monitoring-guide](https://github.com/anthropics/claude-code-monitoring-guide) | DockerのCollectorとPrometheus | LICENSEのファイル無し | ― | Prometheusの構成の参考 |
| [ColeMurray/claude-code-otel](https://github.com/ColeMurray/claude-code-otel) | DockerのOTel Collector・Prometheus・Loki・Grafana | MIT，526 stars，2025-06から更新なし | 日・月の費用を集計できない（#19）．セッション数のパネルが常に0（PR #11．counterのseriesが約5分で捨てられる） | まれにしか増えないcounterとdeltaは，Prometheusと相性が悪い．パネルの構成の参考にとどめる |
| [cc-monitor-worker](https://github.com/Suntory-N-Water/cc-monitor-worker) | CloudflareのWorker（Hono）とD1で，Claude CodeのOTLP JSON（logsとmetrics）を受ける | LICENSEのファイル無し，0 stars | 記事のテーブル名と現在のschemaが合わない | 最も近い前例．D1のbound parameter（1文100個）に合わせて行を分ける処理を借りる．一意のkeyの列がNULLを許すため再送で二重に数えうる点，datapointごとにawaitする点，生のデータを期限なく保存する点は避ける．histogramを読まないのでCodexには使えない |
| [fiberplane/otel-worker](https://github.com/fiberplane/otel-worker) | RustのOTLP/HTTPの受け口をWorkerに置き，traceをD1に保存する | MIT・Apache-2.0，archive済み | ― | metricには使えない．Workerの上でprotobufを復号できる前例として，OpenClawの対応の参考になる |
| Grafana Cloud | Claude Codeのintegration（`http/protobuf`，cumulativeが必須） | 商用 | Mimirはdeltaを受けると400を返す（codex #38655） | 無料の保存期間は14日 |
| AWS CloudWatch Coding Agent Insights | Claude Code・Codex・CopilotのOTLPのmetricを受ける | 商用 | 文書は「Codexの版によってはheaderの値の中の環境変数を展開しない」と注記している | Codexの利用者の属性を`OTEL_RESOURCE_ATTRIBUTES`で付ける手順は，この計画と同じ |
| [DXのCodexコネクタ](https://docs.getdx.com/connectors/codex-otel/) | Codexのmetricだけを受ける．`protocol = "json"`とdeltaが必須 | 商用 | ― | Codexの側の設計が最も近い |
| [CodexのOTel](https://github.com/openai/codex/tree/main/codex-rs/otel) | `[otel] metrics_exporter`にOTLP/HTTPのURL（`/v1/metrics`まで書く）．既定の送信先はStatsig | 公式 | `exporter`だけを設定してmetricが届かない（codex #33668）．送信はbest-effortで再送しない（`opentelemetry-otlp` 0.31.0のソースで確認） | `token_type = total`を捨て，histogramの`sum`を読む．`codex.turn.cost_microusd`（OpenAIのturn-cost APIの見積もり）は検算に使う |
| [OpenClawのdiagnostics-otel](https://docs.openclaw.ai/gateway/opentelemetry) | OTLP/HTTPのprotobufだけを送る．`openclaw.tokens`・`openclaw.cost.usd` | MIT | ― | `total`と`prompt`を含むので，足すと二重に数える．temporalityはcumulativeの可能性がある（未確認）．完成の後に，protobufの受信か別の経路で足す |

## 繰り返し出る需要

1.全機体の合計（ccusage #222，CodexBar #2845・#3036）
2. 30日を越える長期の履歴・使い始めてからの合計（CodexBar #1708，Usage-Monitorの保存庫）
3. API換算とサブスクリプションの料金の比較（HN，cc-calendar，CodexBar #549）
4.期間の表示：当月の累計，週，今日・7日・30日・90日・全期間，前の期間との比較
5. project・ブランチ別，モデル別，subagentを含めること
6.軽さ（CodexBar #1364，「1行で」の要望）

## 繰り返し出る故障

1.記録の重複による過大計上：Claude Codeの1つの応答がcontent blockごとの行に分かれる（toki #9），継続したセッションに前の履歴が写る，Codexのfork・subagentで親の履歴が写る（ccusage #950，CodexBar #2037，toardの約19.5億トークンの取り消し）
2.重複除去が強すぎることによる過少計上（toki #11）
3.機体の間の重複：日別の合計を足すと，写した記録の重複を除けない（CodexBar #3036）
4.履歴の消失：Claude Codeは既定で30日より古い記録を消す．設定を無視して消えた報告もある（[claude-code #41458](https://github.com/anthropics/claude-code/issues/41458)）
5.価格のずれ：新しいモデルが$0になる，Codexのcached inputの二重課金
6.タイムゾーン：UTCで日を区切る，DSTの扱い
7.送信の滞留と，サーバの停止

## 計画への反映

| 教訓 | この計画での扱い |
|---|---|
| 機体×ツールごとに，数える経路を1つにする（toard，CodexBar #3036） | 出所の選択I6．（日・機体・ツール）ごとに，OTelとcodexbarの一方だけを使う．選択は読むときに行うので，OTelが遅れて届いても選び直される |
| 起動済みのプロセスは，設定を変えても再起動まで送らない（toard） | その分はcodexbarの合計に入り，I6でcodexbarが選ばれる．OTelの開始日を集計の規則に使わない |
| サーバに届いた日は消さない（ccunified，aitrack） | 取り込みは（日・機体・ツール）ごとの置き換え（I10）で，日を消す操作を作らない．毎晩の取り込みは28日より前を採取せず，記録が消えた後の採取で古い日を上書きしない（I12）．古い採取の送り直しは，採取の時刻で飛ばす（I10） |
| 「多い側を採る」は，修正で値が減る場合に誤る（aitrack） | I6はcodexbarが1%を超えて多いときだけcodexbarを採る．codexbarの過大計上の不具合は，この規則では除けない．フェーズ5の照合で差を記録する |
| 日別の合計を機体の間で足すのは，範囲が重ならないときだけ（CodexBar #3036） | OTelは各機体が自分の分を送るので重ならない．取り込みの前に，機体の間で記録を写していないことを確かめる |
| タイムゾーンを1つに固定する（ccunified） | 日と5分枠はAsia/Tokyo（I5） |
| 価格の無いモデルを0と区別する（ccusage，CodexBar） | 費用を空にし，「価格未登録」と出す |
| Codexのinputからcachedを引く（CodexBar #1796） | I4 |
| API換算であり請求額ではないと示す（CodexBar #549） | ダッシュボードに明記する |
| 送信の止まった機体を示す（aitrack，ccunified） | `last_seen`の表と警告 |
| projectのpathを送らない（splitrail，ccunified） | 取り込みスクリプトがpathを落とす．OTelではgitのtopの名前だけを送る |
| 合計のトークン数より費用とoutputを見せる（CodexBar #602） | ダッシュボードの要件 |
| 再送を二重にしない（splitrail） | I1（機体名と要求のbodyのhash）．datapointの属性をkeyにする方式は，同じ属性の複数のプロセスの値を1つに潰すので採らない（claude-code #56317） |
| deltaだけを受け，cumulativeを和として扱わない（claude-code #81991，Grafana） | I2 |
| D1に書けてから2xxを返す．失敗は503（OpenTelemetry JSは503で再送し，500では再送しない） | I13 |
| `OTEL_*`をshellでexportしない（Codexの既定の送信先へtokenが漏れうる） | architecture.mdの送る側の設定 |
| Codexの`total`と，OpenClawの`total`・`prompt`を足さない | I3，完成の後のE1 |
