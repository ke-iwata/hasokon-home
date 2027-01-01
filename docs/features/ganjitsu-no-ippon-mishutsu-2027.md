# 「元日の1本」が出ないまま 2027-01-01 09:00（JST）を越えた。tools の `npm test` が2件落ち、**次に main へ入るマージはテスト環境へデプロイできず、どのタグでリリースしても本番に出ない**。年の定数2つ（年齢早見表の基準年・ふるさと納税の既定の年分）を 2027 に上げる1本を、他の PR より先に入れる

**状態**：提案（2027-01-01 起票。セッション `session_012RoU2FWtE9br1ZUubXQ97d`。定期の企画ルーティン。**このPRは仕様書だけで、コードは触っていない**）。同日の企画レビュー（#703 のコメント。レビュアー `session_012RoU2Et98CP6wCAopyWC4o`）の必須1点（description に「令和8年分」を残すと検査が落ちる）と任意1点（本文の改正の年は触らない）を反映
**優先度：最優先（デプロイとリリースが止まる）。** 期日は**いますぐ**（元日のうちに main へ）
**対象**：`tools/lib/nenrei.ts`（`HAYAMIHYO_BASE_YEAR`）・`tools/lib/furusato-nozei.ts`（`DEFAULT_TAX_YEAR`）・
`tools/app/furusato-nozei/page.tsx`（title・description の「令和8年分」）・`tools/lib/registry.ts`（`nenrei-keisan`・`furusato-nozei` の `updatedAt`）
**起票**：2027-01-01
**関連**：[nenmatagi-2027-rollover.md](./nenmatagi-2027-rollover.md)（この段取りを決めた仕様。C の「12-20〜12-25 に `HAYAMIHYO_BASE_YEAR = 2027`」「12-26〜12-30 に元日の1本を用意」が**どちらも行われていない**）・
[furusato-nozei-r9-kirikae.md](./furusato-nozei-r9-kirikae.md)（`DEFAULT_TAX_YEAR` の切り替え）・
[shichigosan-year-2027.md](./shichigosan-year-2027.md)（七五三の年。#702 で 12-31 に入った。**元日の1本とは別に片付いている**）・
[r8-12gatsu-1gatsu-shikogo-copy.md](./r8-12gatsu-1gatsu-shikogo-copy.md)（手取り・医療費控除の施行後の文面。#699 で 12-31 に入った）・
[honban-release-gap-2027-01-01.md](./honban-release-gap-2027-01-01.md)（12-31〜01-01 のリリース計画。本番はまだ v1.33.0＝2026-12-12 のまま）・
#443（ふるさと納税の年末の締切の帯。同じファイルを触るので、この1本を先に入れる）

---

## 背景と根拠

### 1. 元日の CI で落ちる検査が2件残っている（2027-01-01 00:2x UTC に手元で確認）

main（`00d16a2`、#702 のマージ）で `cd tools && npm test`：

```
 FAIL  tests/furusato-tax-year.test.ts > 年分の切り替えの見張り（CI） > 年が明けたら DEFAULT_TAX_YEAR を上げる
 FAIL  tests/nenrei.test.ts > 年齢早見表の基準年 > HAYAMIHYO_BASE_YEAR が今年と一致する（12-20〜12-31 は翌年も可）
 Test Files  2 failed | 166 passed (168)
      Tests  2 failed | 7506 passed | 3 skipped | 1 todo (7512)
```

- `games`（97 ファイル・3,796 件）と `learn`（10 ファイル・418 件）は通る
- [nenmatagi-2027-rollover.md](./nenmatagi-2027-rollover.md) の表で「元日に落ちる」とされた4本のうち、
  `post-effective-copy.test.ts` の2本（手取り・医療費控除）は #699 で 12-31 に片付いた。**残りがこの2本**
- 七五三（`SHICHIGOSAN_YEAR`）は #702 で片付いている。**今回の2本を直せば tools は緑に戻る**

### 2. 何が止まるか

- `.github/workflows/deploy.yml` は `build-tools` で `npm test` を回し、`deploy` は `needs: [build-tools, build-games, build-learn]`。
  **main に何をマージしても（home・games・learn だけの PR でも）テスト環境に出ない**。テスト環境は #702（12-31 00:28 UTC）のまま止まる
- `release.yml` は `deploy.yml` をタグの ref で dispatch するので、**いまの main にタグを打っても本番のデプロイが同じ検査で落ちる**。
  本番は v1.33.0（2026-12-12）のままで、[honban-release-gap-2027-01-01.md](./honban-release-gap-2027-01-01.md) が元日前後に予定していたリリース（public-fix 4本ほか）も出せない
- 開いている PR（#693 ほか）も、main を取り込んだ時点で tools の CI が赤くなる

### 3. ページ側の誤り（本番に出たときに直るもの）

- ふるさと納税：1/1 以降の寄附は**令和9年分**。既定が令和8年分のままだと、元日から寄附する人に去年の年分の上限を既定で見せる
  （令和9年分はラジオで選べるので、誤りの度合いは小さい側。[nenmatagi-2027-rollover.md](./nenmatagi-2027-rollover.md) の「1/1 に運営者の指示が得られない場合」）
- 年齢計算：年齢早見表・「令和N年は西暦何年」の FAQ（`copy.ts` で `HAYAMIHYO_BASE_YEAR` から組み立て済み）が 2026 年基準のまま

## 提案する仕様（実装 PR は `feat:` で1本）

1. `tools/lib/nenrei.ts`：`HAYAMIHYO_BASE_YEAR = 2027`
   - description・FAQ は `tools/app/nenrei-keisan/copy.ts` が定数から組み立てるので、**ほかに手で直す年は無い**（nenmatagi の B は実装済み）
2. `tools/lib/furusato-nozei.ts`：`DEFAULT_TAX_YEAR = 2027`
   - `TAX_YEARS` は `[2026, 2027]` のままでよい（`TAX_YEAR_SELECTOR_UNTIL = '2027-03-15'` まで令和8年分もラジオで選べる）
3. `tools/app/furusato-nozei/page.tsx`：title の「令和8年分」→「令和9年分」。description の「2026年（令和8年分）の税制改正に対応しています」は
   **「令和9年分（2027年の寄附）に対応しています。」**に差し替える
   - **description と title の中の「令和N年分」は全部 `DEFAULT_TAX_YEAR` と一致しないといけない**（`furusato-tax-year.test.ts` の
     「metadata の title／description の『令和N年分』が DEFAULT_TAX_YEAR と一致する」が全件比べる）。「令和8年分も選べます」のように
     前年分の字を残すと落ちる。前年分を選べることは本文とラジオで伝える（description に書くと、`TAX_YEAR_SELECTOR_UNTIL` を過ぎて
     ラジオが消えたあとも次のデプロイまで検索結果の説明に残り、嘘になる）
   - FAQ の「令和8年分から基礎控除が…」と、本文の「2026年（令和8年）の税制改正に対応」「令和8年分の基礎控除・給与所得控除の改正も織り込み済み」は
     **改正の年を言っているので触らない**（検査の対象外）
   - #443（年末の締切の帯）と同じファイルなので、#443 の実装より**先に**入れ、#443 側が取り込む
4. `tools/lib/registry.ts`：`nenrei-keisan`・`furusato-nozei` の `updatedAt` を `2027-01-01`（IndexNow の差分送信が拾う）
5. 検査は**緩めない**。`furusato-tax-year.test.ts`・`nenrei.test.ts` はそのまま通るようにする

### 段取り

| いつ | 何を | 誰が |
|---|---|---|
| 01-01 | 上の1本を `feat:` で出し、**他の PR より先に** main へ（これが入るまで tools に触る PR をマージしない） | 実装者 |
| 01-01〜 | テスト環境で年齢計算・ふるさと納税を確認し、URL と確認ポイントを運営者に提示 | 実装者 |
| 運営者の指示のあと | `release.yml` で本番へ（[honban-release-gap-2027-01-01.md](./honban-release-gap-2027-01-01.md) の 1 陣目とまとめてよい）。**AI エージェントは自発的にリリースしない** | 運営者 |
| 01-04〜 | 連休計算の title・`FIRST_SELECTABLE_YEAR`（nenmatagi の表のとおり。急がない） | 実装者 |

### 再発防止（任意。今回の1本には入れない）

- 12 月の「元日に落ちる検査」の一覧を、`scripts/stage-deadline.mjs` と同じ週次の監査（`gsc-audit.yml`）で
  **12-20 以降に warning として出す**案。今回は仕様書（nenmatagi C）に段取りがあったのに、実行の担当が決まっていなかった。
  別の提案にする（この PR の範囲外）

## テスト

- 既存の `tools/tests/furusato-tax-year.test.ts`・`tools/tests/nenrei.test.ts` が通る（新しい検査は足さない）
- `cd tools && npm test` が全件通る。`games`・`learn` は変更なし

## 確かめること（テスト環境）

- `/tools/nenrei-keisan/`：年齢早見表の先頭が 2027 年基準・FAQ「令和9年は西暦何年」
- `/tools/furusato-nozei/`：`<title>` が「令和9年分」・既定の年分が令和9年分・ラジオで令和8年分に切り替えられる（03-15 まで）

## 期待される効果

- tools のデプロイとリリースの停止を解消（テスト環境への反映と、v1.34.0 以降の本番リリースが再開できる）
- ふるさと納税：元日以降の寄附者に正しい年分を既定で出す。年齢計算：2027 年の「何歳」「令和9年は」の検索に合う

## 工数（消費トークン数の目安）

| 作業 | 目安 |
|---|---|
| 定数2つ・title／description・`updatedAt`・テスト実行 | 10k |
| PR・テスト環境の確認 | 5k |
| **合計** | **約 15k** |
