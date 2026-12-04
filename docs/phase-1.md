# フェーズ1のローカル実装と本番確認

最小 Worker のコミットは `0ee336f`。空の静的ページ、404 を返す fetch handler、空の scheduled handler を含む。最小版と API 実装版の `cf build` が生成した `.cloudflare/output/v1/workers/default/worker.config.json` では、ルーティングは `domains: ["usage.iodine2.net"]`、Cron は `0 19 * * *`（毎日 04:00 JST）。`workersDev` と `previewUrls` はともに `false`。Workers Logs と observability は有効で、標本化率はともに 1。Worker のアプリケーションログには要求の body や header を書かない。

Node 22.23.4 で `npm run typecheck` が成功し、Miniflare の D1 に本番と同じ migration を適用した回帰テストは32件すべて成功した。合成 OTLP は20件を生成し、各1,600,000 bytesで SHA-256 がすべて異なることを確認した。本番での Access、D1、CPU 時間、Workers Logs の invocation event は未確認である。

## 本番に設定する secret

| 名前 | 値 |
|---|---|
| `ACCESS_SERVICE_CLIENT_ID` | 受け口の service token の Client ID |
| `ACCESS_VIEW_EMAILS` | 閲覧を許可したメールアドレス。複数の場合はカンマ区切り |

API 実装版の D1 には `migrations/0001_initial.sql` を適用する。本番で確認する項目は、2つの Access app の認証、実物の service JWT の `common_name`、合成データの加算と再送、Cron の登録、workers.dev と preview URL の無効化、Workers Logs の CPU 時間・outcome と D1 の書き込み行数である。

## API の形式

`/v1/metrics` は OTLP/HTTP JSON を受ける。`/v1/import/codexbar` は以下の形を受ける。両方の POST で機体名は `X-Agent-Usage-Machine` に指定する。`captured_at` は採取時の Unix 秒で、`days` は最大7日。同じ鍵の新しい採取が入っている日は応答の `skipped_days` に入る。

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

`/api/summary` は `range` の既定値を `month`、`group` の既定値を `machine` とする。`days` は日ごとの全体値、`period` は期間の全体値、`daily_groups` と `totals` は指定した軸で集約した日別値と期間値である。`sources` に採用した出所、`last_seen` に最終受信時刻を返す。費用は USD で、`cost_sources` に算出元を返す。Codex の価格表の実データはフェーズ4で登録する。現在の未登録モデルの費用は `null` となり、トークン数は `unpriced_tokens` に入る。

`/api/activity` の `from` と `to` は JST の `YYYY-MM-DDTHH:MM`。区間は `from` を含み `to` を含まない。

## 合成の Codex OTLP を作る

```sh
node scripts/synthetic-codex.mjs phase1-01 > /tmp/codex-phase1-01.json
```

引数を変えると要求ごとの識別子が変わる。出力は 1,600,000 bytes。実測に合わせて histogram 47個と sum 27個を置き、最大514 bucketの histogram datapoint を272個の構成に追加して大きさを調整する。1要求は入力 50、キャッシュ読み込み 40、キャッシュ書き込み 10、出力 20 の計120トークンを加算する。本番の CPU 試験では20通分のファイルを生成し、各応答の `cf-ray` で invocation event に対応づける。再送試験には、生成済みの同一ファイルと同一の機体名を使う。

`seen_requests` は機体名の列を持たない。合成データ確認後にこの表から試験分だけを消す場合は、送信に使った機体名、改行、保存した body の順で連結したバイト列の SHA-256 をキーに用いる。

## Service token の更新

- 期限前に Zero Trust の Service Tokens から対象の `agent-usage-ingest` を refresh する。API を使う場合は `POST /accounts/{account_id}/access/service_tokens/{service_token_id}/refresh`。Client ID と Client Secret は引き続き使えるため、更新された期限を非公開の運用記録に記載する。[Cloudflare の手順](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/#renew-service-tokens)
- 漏えい時は対象を rotate し、古い Client Secret を即時失効させる。API を使う場合は `POST /accounts/{account_id}/access/service_tokens/{service_token_id}/rotate`。新しい Client Secret を agenix で差し替え、両機体に反映した後、各機体の送信を確認する。Client ID は同じなので、Access policy と Worker の照合先は引き続き使える。[Cloudflare の手順](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/#rotate-service-token-secrets)
