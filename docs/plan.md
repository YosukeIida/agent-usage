# 計画

## 目的

複数の機体で動くClaude Code・Codexの利用量（トークン数と費用）を，今月・直近30日・直近90日の期間で合算して見る．セッションの時間帯は，cc-calendarのような週のカレンダーで見る．後で，秘書のVMのOpenClaw（Codexのモデルとローカルのモデル）の利用量も足せる形にする．

## 完成の定義

次の4つがそろった状態を完成とする．

- Mac StudioとMacBook AirのClaude Code・Codexの新しい利用量が，OTelでD1に届いている
- 両機体の，OTelを有効にする前の分が，codexbarの採取から取り込まれている
- 本番のダッシュボードで，今月・直近30日・直近90日の表示と，週のカレンダーが見られる（確認はagentがuserのChromeで行う．GitHubの同意の画面などで止まったときだけuserが行う）
- OTelとcodexbarの照合の結果が，docsに記録されている

## 現在の進捗

Mac Studioでは[受信と認証](phase-1.md)，[OTelの送信](phase-2.md)，[過去分の取り込み](phase-3.md)，[ダッシュボードとカレンダーの本番確認](phase-4.md)を終えた．手元でAccessの検証を外さず，閲覧のログインを通した本番で画面の値をAPIと照合した．残る作業は[フェーズ5の照合](phase-5.md)とMacBook Airへの反映である．前提が崩れた場合とCloudflareやGitHubのOAuthの再同意が必要な場合は，作業を止めて報告する．

## 決めたこと（2026-12-04，user）

### D1 Workersのplan：Freeで始める

Codexの1回の送信は1.0〜1.6MBである．大半は内部の診断のmetricで，利用量は1ターンあたり6〜12個のdatapointにすぎないが，WorkerはJSONの全体をparseする必要がある．Workers FreeのCPU時間の上限は1要求10msである．ただし，Freeでも10msを超えた要求が打ち切られなかった観測がある（2026-10，EmDash）．D1の書き込みの行数（Freeは1日10万行）は，1要求あたり約10行の見積もりでは足りる見込みである．

- 合否は，CPU時間の値ではなく，実際に打ち切られたか（Workers Logsの`outcome`が`exceededCpu`）で決める
- 合成試験または実際のCodexの要求で打ち切りが起きたら，止まらずにCodexのOTelを止め，Codexの合計は毎晩のcodexbarの取り込みだけにする．Codexのカレンダーは出ず，完成の定義からCodexの新しいOTelを外す．そのことを報告し，Paidの契約で戻すかは後でuserが決める

打ち切りの後も受信済みのCodexの行は残す．フェーズ5では停止後を「未照合（OTel停止）」とし，フェーズ7ではClaude CodeのOTelを確認する．停止したツールの警告を抑制することは，この分岐に入った場合の作業とする．

### D2 deployの設定：publicのrepoに入れる

`cloudflare.config.ts`とWorkerの変数に，D1のdatabase ID，custom domainの名前，Accessのteam domain，2つのappのaudを書き，publicのrepoに入れる．どれも秘密ではない．D1のIDとaudは，Cloudflareの認証が無ければ使えない．domainは，dotfiles（public）が既に同じdomainの他のsubdomainを出している．

service tokenの名前・値・client IDと実機の名前は公開しない．識別につながらない設定状況は公開できる．

### D3 ダッシュボードに入れる人：userのGitHubのアカウント

閲覧を許すのは所有者のGitHubのアカウントだけである．GitHubのprimaryメールはghのscopeから読めないため，既存のメール1件のpolicyでログインを試し，拒否された場合は所有者のChromeに表示されたアドレスを許可する．Workerでも同じアドレスを照合する．本番での閲覧は確認済みである．

## goの範囲

goの後，agentは次の操作を聞かずに行う．

- 合成の試験データをD1に書き，確かめた後に消す（機体名`synthetic-test`の行だけ）
- Mac Studioでの`darwin-switch`の実行と，launchdのjobの手動の実行
- 実装と計測のために，Codex・Claude Codeをhcの端末で起動する
- フェーズ5の再開を，このセッションに予約する（`CronCreate`）
- userのChrome（GitHubでログイン済み）で本番のダッシュボードを開いて確かめる．GitHubの同意の画面・パスワード・2段階認証が出たら，そこでuserに渡す

次の操作はgoの範囲に入れない．

- 起動済みのClaude Code・Codexのセッションと，Codexのdaemonの再起動．設定は，次に起動したセッションから効く
- MacBook Airの操作（フェーズ7でuserが行う）
- Workers Paidの契約
- 合成の試験データ以外のD1の行の削除

実装はCodex（`cx personal`）が担い，Claudeが指示とレビュー，Cloudflare Access・agenixの操作，照合を担当する．Claude Codeの再ログイン（U3）が必要になったらuserが行う．

## MacBook Airの過去分を保存する（U2）

Claude Codeは既定で30日を過ぎた記録を消すため，反映前にMacBook Airで採取しておく．

```sh
d=~/.local/share/agent-usage/backfill; mkdir -p "$d"
for p in claude codex; do codexbar cost --provider "$p" --format json --days 365 > "$d/$(date +%F)_$(scutil --get LocalHostName)_$(date +%z)_$p.json"; done
ls -la "$d"
```

保存した採取は，フェーズ7で`darwin-switch`を実行した後，launchdのjobが自動で取り込む．

## フェーズ5 照合

**goal**：OTelがcodexbarと同じ値を出せるかをツールごとに確かめ，差と原因を記録する．期限を区切り，合格しなくても記録して終える．

フェーズ3の毎晩の取り込みが動いていることを前提にする．対象は，設定反映日の翌日から7日間のうち，そのツールの利用がある日（最大3日）である．ある日を比べられるのは，その日が終わり，翌朝の毎晩の取り込みが成功した後なので，最初の確認は設定反映日の翌々日の10時ごろになる．セッションが閉じていたらuserの「照合を進めて」で再開する．予約した確認は，そのたびに比べられる日を比べ，3日分がそろうか，7日間の最後の日の翌朝の取り込みが終わるまで（最長で設定反映日の8日後）毎日くり返す．（日・機体・ツール）ごとに，OTelの4つの種別とcodexbarの日別の内訳を比べ，モデル別の合計も比べる．Codexは，価格表の計算値と`reported_cost_usd`も比べる．

差は（OTel − codexbar）÷ codexbarで求め，codexbarが0の日は「OTelのみ」と記録する．`reported_cost_usd`が届いていない日は，費用の比較を未照合とする．

| 結果 | 扱い |
|---|---|
| 合計（4つの種別の和）の差が±1%以内 | OTelの経路は動いていると判断し，記録する．種別ごとの差も記録する（Codexのcodexbarの記録にはcache_writeが無いので，種別ごとの差は合否に使わない） |
| OTelが少ない | 起動済みで再起動していないセッションが残っていないかを確かめる．codexbarの合計がOTelより1%を超えて大きければ，I6でcodexbarが選ばれる |
| OTelがcodexbarより1%を超えて多い | 原因を調べて記録する（codexbar側の記録の不完全さの報告がある．prior-art.md） |
| 価格表の計算値と`reported_cost_usd`が10%を超えて違う | 価格表を公式のページで確かめ直す |
| 7日の間に利用の無いツール | 「未照合（利用なし）」と記録する |
| 設定反映日の8日後の確認で，利用のある日の採取がまだ取り込まれていない | 毎晩の取り込みを`launchctl kickstart`で1回だけ実行し直す．それでも取り込めなければ，その日を「未照合（採取失敗）」と記録して終える |

終わりの条件：設定反映日の8日後の確認までに，対象の日をすべて比べるか「未照合」とし，ツールごとに「合格」「未合格」「未照合（利用なし・採取失敗）」のどれかをdocsに記録した．未合格の日には，差，原因の仮説，I6がどちらの出所を選んだか，選ばれた値に残る差を記録する．未合格でも完成を妨げない．

Codexのcodexbarではinputがキャッシュを含む日がある．合計の照合にはモデル別の合計を使い，D1に取り込まれた4種別の和との差を記録する（[12月6日の照合](phase-5.md)）．前日のD1書き込みが50,000行を超えたら，Claude Codeの送信間隔を5分にする．

## フェーズ7 MacBook Airに広げる

**goal**：MacBook AirのClaude Code・Codexの利用量も届き，過去分も取り込まれた状態にする．

- user：MacBook Airを起動し，dotfilesとdotfiles-privateをpullして`darwin-switch`を実行する（コマンドはagentが渡す）
- 自動：launchdのjobが登録時に動き，U2で保存した採取を取り込み，続けてU2の日から今日まで（28日まで）を採取して取り込む
- agent：MacBook Airの機体名のOTelの行とcodexbarの行が届いたことを確かめる．MacBook AirへのSSHの経路があれば，agentがlogも読む

U2の採取が無い場合は，フェーズ7の時点の採取だけになり，Claudeは30日より前の分が欠ける．

終わりの条件：ダッシュボードに2台の機体が出て，MacBook AirのClaude CodeとCodexのOTelの行がある．MacBook Airの毎晩の取り込みのlogに欠測の範囲が無いかを確かめ，あればdocsに記録した．

## 未確定の点と，決めてある扱い

| 点 | 確かめる時期 | 決めてある扱い |
|---|---|---|
| D1の容量（Freeは1DB 500MB） | 1日の`activity`の行数から1年の増え方を見積もる | 見積もりで3年以内に上限の50%に届くなら，古い`activity`を消すCron Triggerを足す．日別の合計（`daily`）は消さない |
| CodexのTUIがdaemonを経由する条件 | Codexを更新したときに，起動IDの無い利用量の割合で | I17．割合が大きくなったらE4として扱う |
| OTelとcodexbarの差の大きさ | フェーズ5 | フェーズ5の表 |
| MacBook AirへのSSHの経路 | フェーズ7 | 無くても，launchdが自動で取り込むので，userの`darwin-switch`だけで済む |

## 完成の後に足すもの

| # | 内容 | 未確定の点 |
|---|---|---|
| E1 | 秘書のVMのOpenClaw（Codexのモデル・ローカルのモデル） | OpenClawのexporterはprotobufだけなので，Workerにprotobufの受信を足すか，`sessions.usage`を定期に読むスクリプトにするか．omlxの呼び出しが利用量を記録しているか．VMのcodexbarのCodexの集計と二重にならないか．VMのタイムゾーン |
| E2 | Claude Codeのevent（`api_request`）で，カレンダーを要求単位に細かくする | 送信量と，本文を送らない設定の管理 |
| E3 | 各機体にOTel Collectorを置き，Claude CodeとCodexのOTelをWorkerとGrafanaの両方に送る．送信量が上限に近づいたときに，機体の側でまとめて要求を減らす役も持たせる | 各機体（Mac Studio・MacBook Air）に常駐のプロセス（launchd）を増やすか．Grafanaの置き場所（Grafana Cloudか自前か）と，deltaのmetricをcumulativeに変換するか（Prometheus系はcumulativeを前提とする） |
| E4 | Codexのカレンダーをスレッド単位にする | CodexのOTelのlogのeventにあるスレッドのIDを使うか，daemonを経由する分が増えたらshimに`--no-daemon`を入れるか．どちらもuserの判断が必要 |
