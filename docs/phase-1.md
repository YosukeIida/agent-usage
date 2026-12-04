# フェーズ1のローカル実装と本番確認

最小Workerのコミットは`0ee336f`．空の静的ページ，404を返すfetch handler，空のscheduled handlerを含む．最小版とAPI実装版の`cf build`が生成した`.cloudflare/output/v1/workers/default/worker.config.json`では，ルーティングは`domains: ["usage.iodine2.net"]`，Cronは`0 19 * * *`（毎日04:00 JST）．`workersDev`と`previewUrls`はともに`false`．Workers Logsとobservabilityは有効で，標本化率はともに1．Workerのアプリケーションログには要求のbodyやheaderを書かない．

Node 22.23.4で`npm run typecheck`が成功し，MiniflareのD1に本番と同じmigrationを適用した回帰テストは32件すべて成功した．合成OTLPは20件を生成し，各1,600,000 bytesでSHA-256がすべて異なることを確認した．本番でのAccess，D1，CPU時間，Workers Logsのinvocation eventの確認は，末尾の「本番での確認（2026-12-05）」にある．

## 本番に設定するsecret

| 名前 | 値 |
|---|---|
| `ACCESS_SERVICE_CLIENT_ID` | 受け口のservice tokenのClient ID |
| `ACCESS_VIEW_EMAILS` | 閲覧を許可したメールアドレス．複数の場合はカンマ区切り |

API実装版のD1には`migrations/0001_initial.sql`を適用する．本番で確認する項目は，2つのAccess appの認証，実物のservice JWTの`common_name`，合成データの加算と再送，Cronの登録，workers.devとpreview URLの無効化，Workers LogsのCPU時間・outcomeとD1の書き込み行数である．

## APIの形式

`/v1/metrics`はOTLP/HTTP JSONを受ける．`/v1/import/codexbar`は以下の形を受ける．両方のPOSTで機体名は`X-Agent-Usage-Machine`に指定する．`captured_at`は採取時のUnix秒で，`days`は最大7日．同じ鍵の新しい採取が入っている日は応答の`skipped_days`に入る．

```json
{
  "tool": "claude",
  "captured_at": 1796342400,
  "days": [{
    "day": "2026-12-04",
    "inputTokens": 100,
    "cacheReadTokens": 20,
    "cacheCreationTokens": 10,
    "outputTokens": 5,
    "modelBreakdowns": [{"modelName": "synthetic-model", "totalTokens": 135, "cost": 0.01}]
  }]
}
```

`/api/summary`は`range`の既定値を`month`，`group`の既定値を`machine`とする．`days`は日ごとの全体値，`period`は期間の全体値，`daily_groups`と`totals`は指定した軸で集約した日別値と期間値である．`sources`に採用した出所，`last_seen`に最終受信時刻を返す．費用はUSDで，`cost_sources`に算出元を返す．CodexのOTelの費用には[価格表](prices.md)を使う．未登録モデルを含む集計では，価格が分かる分だけを費用に加える．算出できた費用が無ければ`cost_usd`は`null`となり，価格未登録のトークン数は`unpriced_tokens`に入る．

`/api/activity`の`from`と`to`はJSTの`YYYY-MM-DDTHH:MM`．区間は`from`を含み`to`を含まない．

## 合成のCodex OTLPを作る

```sh
node scripts/synthetic-codex.mjs phase1-01 > /tmp/codex-phase1-01.json
```

引数を変えると要求ごとの識別子が変わる．出力は1,600,000 bytes．実測に合わせてhistogram 47個とsum 27個を置き，最大514 bucketのhistogram datapointを272個の構成に追加して大きさを調整する．1要求は入力50，キャッシュ読み込み40，キャッシュ書き込み10，出力20の計120トークンを加算する．本番のCPU試験では20通分のファイルを生成し，各応答の`cf-ray`でinvocation eventに対応づける．再送試験には，生成済みの同一ファイルと同一の機体名を使う．

`seen_requests`は機体名の列を持たない．合成データ確認後にこの表から試験分だけを消す場合は，送信に使った機体名，改行，保存したbodyの順で連結したバイト列のSHA-256をキーに用いる．

## Service tokenの更新

- 期限前にZero TrustのService Tokensから対象の`agent-usage-ingest`をrefreshする．APIを使う場合は`POST /accounts/{account_id}/access/service_tokens/{service_token_id}/refresh`．Client IDとClient Secretは引き続き使えるため，更新された期限を非公開の運用記録に記載する．[Cloudflareの手順](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/#renew-service-tokens)
- 漏えい時は対象をrotateし，古いClient Secretを即時失効させる．APIを使う場合は`POST /accounts/{account_id}/access/service_tokens/{service_token_id}/rotate`．新しいClient Secretをagenixで差し替え，両機体に反映した後，各機体の送信を確認する．Client IDは同じなので，Access policyとWorkerの照合先は引き続き使える．[Cloudflareの手順](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/#rotate-service-token-secrets)

## 本番での確認（2026-12-05）

| 確認 | 結果 |
|---|---|
| 最小のWorker（`0ee336f`）を`cf deploy`で出す | custom domain `usage.iodine2.net`とCron Trigger `0 19 * * *`が登録された．cf 1.0.0-rc.7とVite plugin 2.0.0-rc.9で，buildからdeployまで通った |
| D1のmigration | `cf d1 migrations apply <ID> --dir migrations`で`0001_initial.sql`を当てた |
| secret | `cf deploy --secrets-file`で2つを入れた．`cf workers secrets list`で，どちらも`secret_text`である |
| service tokenの無い`POST /v1/metrics` | Accessが403（HTMLの拒否の画面）を返し，Workerに届かない |
| service tokenの無い`GET /api/summary`・`GET /` | Accessのログインの画面に302で転送される |
| service tokenでの`GET /api/summary` | 閲覧のappが受け付けず，ログインの画面に302で転送される（403ではないが，Workerに届かない） |
| service tokenでの合成のClaude Codeの要求 | 200．`daily`に3行（input・output・cost_usd），`activity`に2行，`last_seen`に1行ができた．同じbodyを再送しても値は1回分のままであった |
| service tokenでの合成の採取 | 200（`skipped_days`は空）．deployの直後の1回目は，一部で最小のWorkerがまだ応え，404になった |
| service tokenのJWTの`common_name` | Workerの照合（client IDとの一致）を通ったので，`common_name`にclient IDが入っている |
| workers.devとpreview URL | `GET /workers/scripts/agent-usage/subdomain`が`enabled: false`・`previews_enabled: false` |
| 1.6MBの合成のCodexの要求20件 | 20件とも200で，20件分が加算された（input 1,000・cache_read 800・cache_write 200・output 400）．応答の`cf-ray`で，20件ともWorkers Logsのinvocationのeventと対応づいた．`outcome`は20件とも`ok`（打ち切り0件）で，CPU時間は13〜22ms，wall時間は79〜117msであった．D1の決定の合格条件を満たす |
| D1の書き込み行数 | 1要求あたり，`seen_requests` 1行，`daily` 6行，`activity` 1行，`last_seen` 1行の約9行（文から数えた値．`meta.rows_written`は読んでいない） |
| Workers Logsに残るheader | `cf-access-jwt-assertion`と`cookie`の値は`REDACTED`で伏せられている．`CF-Access-Client-Id`・`CF-Access-Client-Secret`はAccessが外すので，Workerに届かず，logにも残らない |
| 合成の行の削除 | `machine = 'synthetic-test'`の行を`daily`・`activity`・`last_seen`・`codexbar_captures`から消し，4つの表が空であることを確かめた．`seen_requests`の試験の分は，7日後にCron Triggerが消す |

FreeのCPU時間の上限は1要求10msであるが，13〜22msの要求は打ち切られなかった．この扱いが変わると，Codexの要求が打ち切られうる．フェーズ2で，実際のCodexの要求の`outcome`を見続ける．
