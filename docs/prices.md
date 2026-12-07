# Codexの費用推計に使う価格

2026-12-05にOpenAIの公式ページを確認した．`src/prices.json`の単位は100万テキストトークンあたりのUSDである．Standardの短いコンテキスト向けの単価を使い，キャッシュ書き込みには30分保持の単価を使う．集計済みの日別トークン数からは保持時間，コンテキスト長，処理方式を判別できないため，一律にこの条件で換算する．価格表を更新すると，過去のOTelの利用量も更新後の単価で換算される．

単価は[価格表](../src/prices.json)に置く．確認した公式ページは次のとおりである．

[gpt-6.2-sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol)，[gpt-6.1-sol](https://developers.openai.com/api/docs/models/gpt-6.1-sol)，[gpt-6.1-terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra)，[gpt-6-luna](https://developers.openai.com/api/docs/models/gpt-6-luna)，[gpt-6.2-astra](https://developers.openai.com/api/docs/models/gpt-6.2-astra)，[gpt-5.6-sol](https://developers.openai.com/api/docs/models/gpt-5.6-sol)，[gpt-5.6-luna](https://developers.openai.com/api/docs/models/gpt-5.6-luna)，[gpt-6-astra](https://developers.openai.com/api/docs/models/gpt-6-astra)．

GPT-5.6 Lunaを除く7モデルは，キャッシュ書き込みの単価が公開されている．GPT-5.6 Lunaのキャッシュ書き込みの単価はページに無く，他のモデルと同じく入力単価の1.25倍とした（推定）．書き込み単価が公表されないモデルを追加する場合は，単価を推測せず価格未登録として扱う．`codex-auto-review`は公式の価格を確認できなかったため登録していない．[OpenAI APIの料金一覧](https://developers.openai.com/api/docs/pricing)
