# フェーズ3 過去分の取り込みと毎晩の取り込みの確認

Mac Studioで，毎晩の取り込み（`agent-usage-sync`）を手で実行した．`backfill/`の保存済みの採取（Claude CodeとCodexの2ファイル）を取り込んで`imported/`に移し，続けて直近14日分を採取して取り込んだ．

## 終わりの条件

| 条件 | 結果 |
|---|---|
| `launchctl kickstart`でjobを手で1回実行し，成功のlogが出る | `darwin-switch`でjobを登録した後，`launchctl kickstart`で実行し，終了コード0で終わった．最初の実行は`agent-usage-import`がPATHに無く失敗したので，wrapperのPATHに自分の`bin`を足して直した（dotfiles-private） |
| D1の各日の値が採取の値と一致する | `cf d1 query`で読んだcodexbarの日別の値は，Claude Codeの39日分，Codexの49日分とも，採取の値と全件一致した．差のある日は0日で，合計も一致した |
| APIの3つの期間の合計がD1から計算した値と一致する | 未確認．`/api/*`は閲覧のappのログイン（Chrome）でしか呼べないので，フェーズ4の本番の画面の確認で，画面・API・D1の3つを突き合わせる |
| jobをもう1回実行しても値が変わらない | 2回目の実行の後も，両ツールの日別の値は変わらなかった |

## 会話の記録の同期

Mac Studioの`~/.claude/projects`と`~/.codex/sessions`は，機体の外と同期していない．同期の道具（Syncthing・Resilio・Dropbox・Unison）は動いておらず，どちらのディレクトリもiCloud Driveが同期する場所（`~/Library/Mobile Documents`・デスクトップ・書類）の外にある．`CODEX_HOME`ごとの`sessions`は`~/.codex/sessions`へのsymlinkで，同じ機体の中で1つを共有している．codexbarの採取は機体ごとに足すので，二重に数えない．
