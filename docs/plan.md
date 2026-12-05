# 計画

## 目的

複数の機体で動くClaude Code・Codexの利用量（トークン数と費用）を，今月・直近30日・直近90日の期間で合算して見る．セッションの時間帯は，cc-calendarのような週のカレンダーで見る．後で，秘書のVMのOpenClaw（Codexのモデルとローカルのモデル）の利用量も足せる形にする．

## 完成の定義

次の4つがそろった状態を完成とする．

- Mac StudioとMacBook AirのClaude Code・Codexの新しい利用量が，OTelでD1に届いている
- 両機体の，OTelを有効にする前の分が，codexbarの採取から取り込まれている
- 本番のダッシュボードで，今月・直近30日・直近90日の表示と，週のカレンダーが見られる（確認はagentがuserのChromeで行う．GitHubの同意の画面などで止まったときだけuserが行う）
- OTelとcodexbarの照合の結果が，docsに記録されている

## goの後，userの判断なしで完成まで進められるか

フェーズ1〜6は，goの後にuserの判断なしで進められる．ただし，すべてがgoの当日に終わるわけではない．フェーズの依存は，1→2→3→4→6の順で，5は3の後に観測の期間を経て，他のフェーズと別に終わる．D1〜D3を決めたので，goの後にuserの判断が必要になる点は無い．

| 範囲 | フェーズ | 終わる時期 | 前提 |
|---|---|---|---|
| agentが続けて進める | 1・2・3・4・6 | goの当日 | U1が済んでいる |
| 丸1日分の記録が必要 | 5 | 設定反映日の翌々日から，最長で設定反映日の8日後 | goの日に，このセッションへ毎日10時ごろの確認を予約する（`CronCreate`．セッションの中だけで有効で，フェーズ5が終われば消す）．セッションが閉じていれば，userが「照合を進めて」と送る（判断は不要） |
| userの操作が必要 | 7 | userがMacBook Airを起動し，`darwin-switch`を実行した後 | U2が済んでいる |

判断ではなく操作をuserに頼む場面は，フェーズ1で本番の閲覧のappに初めてログインするとき（同意の画面などが出た場合だけ），フェーズ5でセッションが閉じていたとき，フェーズ7の3つである．

途中で止まって報告するのは，次のときだけである．計測の結果で分かれる点（フェーズ2の表）は，分岐を先に決めてあるので止まらない．

- 計画の前提が崩れたとき（例：Accessで受け口のappを分けられない，CodexのOTelがWorkerに届かない）
- CloudflareやGitHubのOAuthの再同意を求められたとき

## 決めたこと（2026-12-04，user）

### D1 Workersのplan：Freeで始める

Codexの1回の送信は1.0〜1.6MBである．大半は内部の診断のmetricで，利用量は1ターンあたり6〜12個のdatapointにすぎないが，WorkerはJSONの全体をparseする必要がある．Workers FreeのCPU時間の上限は1要求10msである．ただし，Freeでも10msを超えた要求が打ち切られなかった観測がある（2026-10，EmDash）．D1の書き込みの行数（Freeは1日10万行）は，1要求あたり約10行の見積もりでは足りる見込みである．

- 合否は，CPU時間の値ではなく，実際に打ち切られたか（Workers Logsの`outcome`が`exceededCpu`）で決める
- フェーズ1で，1.6MB相当の合成のCodexの要求（bodyを1件ずつ変えたもの）を本番に20回送り，打ち切りが0回なら合格とする．フェーズ2でも，実際のCodexの要求の打ち切りを見続ける
- どちらかで打ち切りが起きたら，止まらずにCodexのOTelを止め，Codexの合計は毎晩のcodexbarの取り込みだけにする．Codexのカレンダーは出ず，完成の定義からCodexの新しいOTelを外す．そのことを報告し，Paidの契約で戻すかは後でuserが決める
- 打ち切りの分岐に入ったときの終わりの条件：フェーズ1は20件の結果（HTTPの状態・加算の有無・`outcome`）を記録すれば合格とする．フェーズ2・7はClaude CodeのOTelの行だけを必須とする．フェーズ5のCodexは，止めた日の後を「未照合（OTel停止）」とする．フェーズ6はClaudeの帯で確かめる
- 止める前に届いたCodexのOTelの行は消さない．止めた後の日はOTelの行が無く，止めた日はOTelの値がcodexbarより小さいので，どちらもI6でcodexbarが選ばれる．最後の受信時刻の警告は，止めたツールでは出さないようにWorkerの変数で指定する

### D2 deployの設定：publicのrepoに入れる

`cloudflare.config.ts`とWorkerの変数に，D1のdatabase ID，custom domainの名前，Accessのteam domain，2つのappのaudを書き，publicのrepoに入れる．どれも秘密ではない．D1のIDとaudは，Cloudflareの認証が無ければ使えない．domainは，dotfiles（public）が既に同じdomainの他のsubdomainを出している．

service tokenの値・client IDと機体名は，repoに入れない．この計画の文書には，cf CLIが未ログインであること，Claude Codeのサインインの期限，Mac Studioのタイムゾーンの設定の変更日など，accountや機体の状態も書いてある．秘密でも機体を特定する情報でもないので，文書はそのまま公開する．

### D3 ダッシュボードに入れる人：userのGitHubのアカウント

AccessのGitHubのログインで，userのGitHubのアカウントのメールアドレスだけを許可する．GitHubのprimaryのメールアドレスは`gh`のscopeでは読めないので，フェーズ1で次のように決める．

1. 閲覧のappに，既存の再利用できるpolicyのうち，userのエンジニアリングの用途のメールアドレス1件を許可するものを付けて作る（policyの名前は所有者のprivateな記録にある）
2. agentがuserのChromeで閲覧のappを開き，GitHubでログインする
3. 入れればそのまま使う．断られたら，Accessの拒否の画面に出るメールアドレス（GitHubがAccessに渡したもの）を許可する新しいpolicyを作り，閲覧のappに付け替える
4. 決めたメールアドレスを，Workerのsecret（`cf workers secrets update`）にも入れる
5. 閲覧のログインの後に，`/api/summary`が200を返すことを確かめる

拒否の画面のアドレスは，userのChromeで，userのGitHubのアカウントがAccessに渡したものである．

## goの範囲

goの後，agentは次の操作を聞かずに行う．

- GitHubで`YosukeIida/agent-usage`をpublicで作り，pushする
- CloudflareでD1を作り，Workerをdeployし，custom domain・Accessの2つのapp・policy・service token（期限1年）・Workerのsecretを作る
- 合成の試験データをD1に書き，確かめた後に消す（機体名`synthetic-test`の行だけ）
- codexbarの新しい採取で，同じ（日・機体・ツール）の`source = 'codexbar'`の行を，同じtransactionの中で置き換える（I10．OTelの行は消さない）
- Mac Studioの2026-12-03の採取のファイルの名前に，機体のタイムゾーン（`+0900`）を足す．採取した時点のタイムゾーンがAsia/Tokyoであったことは，`/etc/localtime`がAsia/Tokyoを指し，最後に変わったのが採取より前の2026-11-10であることで確かめた
- dotfilesとdotfiles-privateの変更（settings.json・config.toml・shim・launchd・agenixのsecret・flake inputの追加とflake.lockの更新）のcommitとpush
- Mac Studioでの`darwin-switch`の実行と，launchdのjobの手動の実行
- 実装と計測のために，Codex・Claude Codeをhcの端末で起動する
- フェーズ5の再開を，このセッションに予約する（`CronCreate`）
- userのChrome（GitHubでログイン済み）で本番のダッシュボードを開いて確かめる．GitHubの同意の画面・パスワード・2段階認証が出たら，そこでuserに渡す

次の操作はgoの範囲に入れない．

- 起動済みのClaude Code・Codexのセッションと，Codexのdaemonの再起動．設定は，次に起動したセッションから効く
- MacBook Airの操作（フェーズ7でuserが行う）
- Workers Paidの契約
- 合成の試験データ以外のD1の行の削除

## goの前のuserの作業

| # | 作業 | 理由 |
|---|---|---|
| U1 | `cf auth login`の同意を押す（agentが版を固定したcf（`npm exec --package=cf@1.0.0-rc.7`）をscopeを絞って起動し，ブラウザに出る許可の画面でuserが押す．agentはログインの後に`cf auth whoami`でaccountとscopeを確かめる） | この機体のcfは未ログインである |
| U2 | MacBook Airで，今日のうちに過去分を保存する（下のコマンド） | Claude Codeは30日より古い会話の記録を消すので，取り込める範囲が日々減る |
| U3 | Mac StudioのClaude Codeに再ログインする（`claude auth login`，2026-12-05〜08の前） | サインインの期限が近く，実装を担うClaude Codeが止まる |
| U5 | Chromeで，GitHubでログインする既存のAccessのappを一度開き，ログインした状態にしておく（済んでいれば不要） | フェーズ4・6の本番の確認を，agentが同意の画面で止まらずに行うため |

U2のコマンド（MacBook Airの端末で実行する）：

```sh
d=~/.local/share/agent-usage/backfill; mkdir -p "$d"
for p in claude codex; do codexbar cost --provider "$p" --format json --days 365 > "$d/$(date +%F)_$(scutil --get LocalHostName)_$(date +%z)_$p.json"; done
ls -la "$d"
```

保存した採取は，フェーズ7で`darwin-switch`を実行した後，launchdのjobが自動で取り込む．

## フェーズ

各フェーズは，依存する前のフェーズ（1→2→3→4→6，5は3の後）が動く状態で終わってから始める．実装（コード・テスト・migration・deploy）はCodex（`cx personal`，hcの端末）が行い，Claudeが指示・レビュー・Cloudflare Accessとagenixの操作・照合を行う．

### フェーズ1 受け口と取り込みのAPIをdeployする

**goal**：合成のOTLPの要求と合成のcodexbarの採取をservice token付きで送ると，本番のD1に期待どおりの行ができ，pathごとの認証の分離がWorkerとAccessの両方で効いている状態にする．

作業

- repoの土台：nixのdevshell（node 22），devDependenciesのcf・Vite・`@cloudflare/vite-plugin`・TypeScript・Hono・vitest・`@cloudflare/vitest-plugin`．cfとvite-pluginはrcなので版を固定する
- 最初に，fetchとscheduledだけを持つ最小のWorkerを`cf build`・`cf deploy`で本番のcustom domainに出し，Cron Triggerが登録されることまで確かめる（rcの道具が通しで動くことの確認）．実データを扱う版は，D1のmigration・Accessの2つのapp・secretの値がそろってからdeployする
- D1のschemaのmigration（architecture.mdのschema）．本番は`cf d1 migrations apply <ID> --dir migrations`で当て，テストは同じSQLを`applyD1Migrations`で当てる
- `/v1/metrics`・`/v1/import/codexbar`・`/api/summary`・`/api/activity`と，不変条件I1〜I18のすべて
- JWTの検証（pathごとのaud・issuer・主体）
- `cloudflare.config.ts`：custom domain（`domains`），`workersDev: false`，`previewUrls: false`，Cron Trigger（`triggers.scheduled`），Workers Logs（`observability`，標本は100%）
- Access：閲覧のapp，受け口のapp，service token（ClaudeがCloudflareのAPIで作る）
- service tokenをagenixに入れ，期限の日付をdotfiles-privateに記録する（Claude）
- 閲覧を許すメールアドレス（D3）とservice tokenのclient IDを，`cf workers secrets update`で入れる
- service tokenの更新の手順書：期限の前は`refresh`で延ばす（agenixもAccessもWorkerも変えない）．secretが漏れたときは`rotate`でsecretを作り直し，agenixを差し替えて両機体に反映する（client IDは変わらないので，AccessのpolicyとWorkerの照合先は変えない）
- 1.6MB相当の合成のCodexの要求を作るスクリプト（個人の情報を含まない）

終わりの条件

- architecture.mdの「回帰の確認」のテストがすべて通る
- 本番で，合成のOTLPの要求と合成の採取をservice token付きで送ると200が返り，D1に期待どおりの行ができる．確かめた後，その行を消す
- 本番で，service tokenの無い要求がWorkerに届かない（Accessのログインに転送される）
- 本番で，service tokenで`/api/summary`を呼ぶと403になる
- `*.workers.dev`とpreview URLでWorkerに届かない
- 1.6MB相当の合成のCodexの要求を，bodyを1件ずつ変えて20回送り，20回とも新しく足されたことと，CPU時間（Workers Logs）・D1の書き込み行数を記録した．各要求は，応答の`cf-ray`でWorkers Logsのinvocationのeventと1件ずつ対応づけ，HTTPの状態・加算の有無・`outcome`を記録する．eventが見つからない要求は未計測とし，打ち切り0件の判定に数えない（その分を送り直す）．同じbodyの再送の試験は，これと分けて行う
- agentがuserのChromeで本番の閲覧のappを開き，ログインを通れることを確かめた．同意の画面・パスワード・2段階認証が出たら，その場でuserにログインの操作を頼む（判断ではなく操作）．ここで通しておくと，フェーズ4・6の本番の確認で止まらない

### フェーズ2 Mac Studioから送り始める

**goal**：Mac StudioのClaude CodeとCodexの利用量が，dotfilesの設定だけでWorkerに届き，D1に入る状態にする．

作業

- dotfiles：flake inputにこのrepoを足し，`client/`のスクリプトをPATHに置く．`claude/settings.json`の`env`と`otelHeadersHelper`，`codex/config.toml`の`[otel]`，agent-switchのshimでのprojectと起動ID
- dotfiles-private：agenixのsecretの宣言と配置
- `darwin-switch`で反映し，機体×ツールごとに設定反映日を記録する
- 計測のために，新しいClaude CodeとCodexのセッションをhcの端末で起動する

計測と分岐（どの分岐もuserの判断を要しない）

| 計測 | 分岐 |
|---|---|
| Claude Codeの対話のセッションが，起動直後の無操作と，1回使った後の無操作で，要求を送るか（それぞれ3周期以上） | 無操作の間も送り続けるなら，`OTEL_METRIC_EXPORT_INTERVAL`を300000（5分）にする |
| Workerの1要求のCPU時間と打ち切りの有無（Workers Logs），D1の書き込み行数 | Codexの要求が打ち切られたら，D1の決定のとおりCodexのOTelを止めて進める |
| Codexの利用量のうち，shimの起動IDが付かない分の割合 | 付かない分は，日別の合計に入り，カレンダーでは機体ごとの帯で描く（I17）．`--no-daemon`は入れない（E4） |
| D1の1日の書き込み行数 | Freeの上限（10万行）の50%を超えるなら，Claude Codeの送信の間隔を5分にする |
| Claude Codeのlogsの要求が届いていないか（`OTEL_LOGS_EXPORTER=none`を最初から設定する） | 届いていたら，計画の前提が崩れたとして止まる |
| 復号したservice tokenを，userの対話のプロセスとlaunchdのjobが読めるか | 読めなければ，agenixの`owner`・`mode`を直す |

終わりの条件

- D1に，Mac Studioの機体名で，Claude CodeとCodexのOTelの行がある
- shimが付けた属性が届くことを確かめるため，gitのrepoの中で，shimを通して`--no-daemon`付きで起動したCodexのセッションの5分枠の行に，起動IDとprojectが付いている
- 既定の起動（`--no-daemon`無し）のCodexのセッションの行が，起動IDがあれば起動単位で，無ければI17のとおり`session_key`が`''`で入っている（どちらでも合格）
- 上の計測の結果と，選んだ分岐をdocsに記録した

### フェーズ3 過去分の取り込みと毎晩の取り込み

**goal**：OTelを有効にする前の全期間の利用量がcodexbarの採取からD1に入り，その後も毎晩の取り込みで，直近のcodexbarの値がD1にそろっている状態にする．

作業

- 取り込みスクリプト（`client/agent-usage-import`）：codexbarの採取から，日ごとの内訳とモデル別の合計・費用だけを取り出し（projectのpathは落とす），7日ずつ（413なら1日ずつ）`/v1/import/codexbar`に送る．名前に`+0900`の無い保存済みの採取と，タイムゾーンが+0900でない機体での採取は送らずに止まる
- 毎晩の取り込み（`client/agent-usage-sync`）：architecture.mdの「毎晩の取り込みの手順」のとおり．`backfill/`の未取り込みの採取を古い順に取り込み，続けて，前回の成功の日から今日まで（14日以上28日以下）を採取して取り込む
- dotfilesのlaunchd（毎日4時と`RunAtLoad`）
- Mac Studioの2026-12-03の採取（`backfill/`に保存済み）を，最初の実行で取り込む
- 機体の間で会話の記録（`~/.claude/projects`・`~/.codex/sessions`）を同期していないことを確かめる．同期していれば，日別の合計を足すと二重に数える

終わりの条件

- `launchctl kickstart`でjobを手で1回実行し，成功のlogが出る
- D1を直接読み（`cf d1 query`），設定反映日より前の全期間の各日の値が，採取の値と一致する．APIの3つの期間の合計も，D1から計算した値と一致する
- jobをもう1回実行しても値が変わらない

### フェーズ4 ダッシュボード（合計の表示）

**goal**：ブラウザで今月・直近30日・直近90日を切り替え，日ごとの棒グラフと，機体・ツール・モデル別の合計（トークン数・費用）を見られる状態にする．

作業

- architecture.mdの「APIとダッシュボード」の要件（推計の明記，費用とoutputの強調，codexbarが選ばれた日の印と「内訳なし」，費用の算出元，最後の受信時刻，価格未登録の表示）
- 価格表（repoのJSON）．各モデルの価格と，参照した公式の価格のページと日付を書く

終わりの条件

- 本番の画面を，userのChrome（GitHubでログイン済み）でagentが開き，3つの期間と3つの分け方を操作して，表示の値がAPIの値と一致することを確かめる．画面の確認を本番で行うのは，手元の`cf dev`ではAccessのJWTを通せず，検証を外す仕組みをコードに入れないためである．同じChromeから`/v1/metrics`へのPOSTがAccessで止まる（閲覧のログインでは書き込めない）ことも確かめる．同意の画面などで止まった場合は，本番の確認をuserに頼む（完成の定義の3つ目）

### フェーズ5 照合

**goal**：OTelがcodexbarと同じ値を出せるかをツールごとに確かめ，差と原因を記録する．期限を区切り，合格しなくても記録して終える．

フェーズ3の毎晩の取り込みが動いていることを前提にする．対象は，設定反映日の翌日から7日間のうち，そのツールの利用がある日（最大3日）である．ある日を比べられるのは，その日が終わり，翌朝の毎晩の取り込みが成功した後なので，最初の確認は設定反映日の翌々日の10時ごろになる．予約した確認は，そのたびに比べられる日を比べ，3日分がそろうか，7日間の最後の日の翌朝の取り込みが終わるまで（最長で設定反映日の8日後）毎日くり返す．（日・機体・ツール）ごとに，OTelの4つの種別とcodexbarの日別の内訳を比べ，モデル別の合計も比べる．Codexは，価格表の計算値と`reported_cost_usd`（I15）も比べる．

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

### フェーズ6 カレンダー

**goal**：週の表示で，機体ごとにセッションの活動を5分枠の帯で，projectごとに色を分けて見られる状態にする．

- Claudeは`session.id`ごと，Codexは起動IDごとに帯を描く．セッション不明のCodexの分は，機体ごとの1本の帯にする
- 15分以上活動の無い所で帯を分ける（cc-calendarの既定に合わせる）

終わりの条件：本番の画面で，活動のある週を開き，帯が`activity`の行と一致することをagentがuserのChromeで確かめた．同意の画面などで止まったときは，フェーズ4と同じ扱いにする．

### フェーズ7 MacBook Airに広げる

**goal**：MacBook AirのClaude Code・Codexの利用量も届き，過去分も取り込まれた状態にする．

- user：MacBook Airを起動し，dotfilesとdotfiles-privateをpullして`darwin-switch`を実行する（コマンドはagentが渡す）
- 自動：launchdのjobが登録時に動き，U2で保存した採取を取り込み，続けてU2の日から今日まで（28日まで）を採取して取り込む
- agent：MacBook Airの機体名のOTelの行とcodexbarの行が届いたことを確かめる．MacBook AirへのSSHの経路があれば，agentがlogも読む

U2の採取が無い場合は，フェーズ7の時点の採取だけになり，Claudeは30日より前の分が欠ける．

終わりの条件：ダッシュボードに2台の機体が出て，MacBook AirのClaude CodeとCodexのOTelの行がある．MacBook Airの毎晩の取り込みのlogに欠測の範囲（I12）が無いかを確かめ，あればdocsに記録した．

## 未確定の点と，決めてある扱い

| 点 | 確かめる時期 | 決めてある扱い |
|---|---|---|
| Claude Codeの対話のセッションの，無操作の間の送信 | フェーズ2 | フェーズ2の表の分岐 |
| Codexの要求が打ち切られるか | フェーズ1・2 | D1の決定と，フェーズ2の表の分岐 |
| D1の容量（Freeは1DB 500MB） | フェーズ2で，1日の`activity`の行数から1年の増え方を見積もる | 見積もりで3年以内に上限の50%に届くなら，古い`activity`を消すCron Triggerを足す．日別の合計（`daily`）は消さない |
| CodexのTUIがdaemonを経由する条件 | フェーズ2．その後はCodexを更新したときに，起動IDの無い利用量の割合で | I17．割合が大きくなったらE4として扱う |
| service tokenのJWTに`common_name`があるか | フェーズ1 | 無ければ，JWTの中でservice tokenを識別するclaimに替える．pathごとのaudの照合は変えない |
| OTelとcodexbarの差の大きさ | フェーズ5 | フェーズ5の表 |
| cf（1.0.0-rc.7）と`@cloudflare/vite-plugin`（2.0のrc）で，build・deploy・custom domain・Cron Triggerが通るか | フェーズ1の最初 | rcの不具合で進めなくなったら，wranglerに切り替える．`wrangler.jsonc`に同じWorkerの名前・D1のID・custom domain・Cron Triggerを書き，buildはwranglerのbundlerにする．wranglerのログインにはuserの同意が必要なので，U1と同じ操作を頼み，切り替えたことを報告する |
| cfのログインのscopeを`--scopes`で絞れるか | U1 | 絞って断られたら既定で要求し，許可の画面で不要なscopeを外す |
| MacBook AirへのSSHの経路 | フェーズ7 | 無くても，launchdが自動で取り込むので，userの`darwin-switch`だけで済む |

## 完成の後に足すもの

| # | 内容 | 未確定の点 |
|---|---|---|
| E1 | 秘書のVMのOpenClaw（Codexのモデル・ローカルのモデル） | OpenClawのexporterはprotobufだけなので，Workerにprotobufの受信を足すか，`sessions.usage`を定期に読むスクリプトにするか．omlxの呼び出しが利用量を記録しているか．VMのcodexbarのCodexの集計と二重にならないか．VMのタイムゾーン |
| E2 | Claude Codeのevent（`api_request`）で，カレンダーを要求単位に細かくする | 送信量と，本文を送らない設定の管理 |
| E3 | 各機体にOTel Collectorを置き，Claude CodeとCodexのOTelをWorkerとGrafanaの両方に送る．送信量が上限に近づいたときに，機体の側でまとめて要求を減らす役も持たせる | 各機体（Mac Studio・MacBook Air）に常駐のプロセス（launchd）を増やすか．Grafanaの置き場所（Grafana Cloudか自前か）と，deltaのmetricをcumulativeに変換するか（Prometheus系はcumulativeを前提とする） |
| E4 | Codexのカレンダーをスレッド単位にする | CodexのOTelのlogのeventにあるスレッドのIDを使うか，daemonを経由する分が増えたらshimに`--no-daemon`を入れるか．どちらもuserの判断が必要 |
