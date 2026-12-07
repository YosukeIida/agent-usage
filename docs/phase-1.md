# フェーズ1のローカル実装と本番確認

最小Workerのcommitは`0ee336f`．Node 22.23.4で型検査とローカルの回帰テストを通した．合成OTLPは20件とも1,600,000バイトで，SHA-256はすべて異なった．

取り込みの入力は[import.ts](../src/import.ts)，照会の応答は[api.ts](../src/api.ts)，費用の換算条件は[価格の出典](prices.md)にある．

## 合成のCodex OTLPを作る

```sh
node scripts/synthetic-codex.mjs phase1-01 > /tmp/codex-phase1-01.json
```

実際のhistogramの解析負荷に近づけるため，利用量以外の診断metricも合成した．本番のCPU試験では20通を個別に生成し，応答の`cf-ray`でinvocation eventと対応づけた．再送の検査には同一ファイルと同一機体名を使った．

`seen_requests`は機体名の列を持たない．合成データ確認後にこの表から試験分だけを消す場合は，送信に使った機体名，改行，保存したbodyの順で連結したバイト列のSHA-256をキーに用いる．

## Service tokenの更新

- 期限前にZero TrustのService Tokensから対象のtokenをrefreshする．APIを使う場合は`POST /accounts/{account_id}/access/service_tokens/{service_token_id}/refresh`．Client IDとClient Secretは引き続き使えるため，更新された期限を非公開の運用記録に記載する．[Cloudflareの手順](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/#renew-service-tokens)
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

FreeのCPU時間の上限は1要求10msであるが，13〜22msの要求も打ち切られなかった．実際のCodexの要求を使った計測は[フェーズ2](phase-2.md)に記録した．
