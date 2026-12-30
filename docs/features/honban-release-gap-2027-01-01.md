# 2027-01-01 から main の `npm test` が落ちてデプロイ（テスト環境・本番とも）が止まる — 手取り計算・医療費控除の「2027年1月から」の未来形が残っており、`post-effective-copy.test.ts` が施行日を過ぎて失敗する。文面の差し替えを 12-31 中に main へ入れ、本番は 4 本の public-fix（最長 15 日）とまとめて 1 月の頭にリリース、01-16 以降にもう 1 回ビルドし直す

**状態**：提案（2026-12-30 起票。セッション `session_012RoU2Eg1NWfCaSnxCCVjU5`。定期の企画ルーティン。**このPRは仕様書だけで、コードは触っていない**。同日の企画レビュー（#694 のコメント。レビュアー `session_012RoU2E2NSvaJjdRY196doz`）の必須 2 点を反映：`tedori-keisan` の FAQ（41 行目）も A に追加／167 行目の括弧書きを「2026年分は年末調整で精算」に）
**優先度：最高（期日 2027-01-01・あと 2 日）。** 放置すると 01-01 以降、**どの PR をマージしてもテスト環境へのデプロイが落ち**、`v*` タグの本番デプロイも同じジョブ（`build-tools` の `npm test`）で落ちるので**リリースもできなくなる**
**着手条件**：なし（`tools/app/tedori-keisan/page.tsx`・`tools/app/iryohi-kojo/page.tsx` の文面だけで直る）
**公開条件**：文面の PR を main にマージ → テスト環境 → 運営者の承認で `release.yml`
**対象**：`tools/app/tedori-keisan/page.tsx`・`tools/app/iryohi-kojo/page.tsx`・`tools/lib/registry.ts`（2 本の `updatedAt`）。**テスト（`tools/tests/post-effective-copy.test.ts`）は直さない**（見張りが正しく働いている）
**起票**：2026-12-30
**関連**：[r8-12gatsu-1gatsu-shikogo-copy.md](./r8-12gatsu-1gatsu-shikogo-copy.md)（「文面の差し替えを先に PR にしておき、施行日の当日か直後に main へ入れる」とした元の段取り。**その PR がまだ無い**）・
[honban-release-gap-2026-12-11.md](./honban-release-gap-2026-12-11.md)（本番のタグで施行日の検査を回す見張り）・[honban-release-gap-2026-11-16.md](./honban-release-gap-2026-11-16.md)・
[yubin-ryokin-keisan.md](./yubin-ryokin-keisan.md)・[mochu-kibiki-hayami.md](./mochu-kibiki-hayami.md)（ビルド日で組み立てる年賀の文面）・[jutaku-shutoku-shikin-r9-taiko.md](./jutaku-shutoku-shikin-r9-taiko.md)

---

## 背景と根拠

### 1. main を施行日の「今日」で検査すると落ちる（2026-12-30 に手元で実行）

`tools/` で `POST_EFFECTIVE_TODAY=<日付> npx vitest run tests/post-effective-copy.test.ts`（`main` = `0fc1c62`）：

| 今日 | 結果 | 落ちるエントリ |
|---|---|---|
| 2026-12-31 | 16 passed / 4 skipped | ― |
| **2027-01-01** | **2 failed** | `tedori-keisan`（`/給与明細に現れるのは2027年1月から/`）・`iryohi-kojo`（`/見直されるので/`） |
| 2027-01-16 | 4 failed | 上の 2 本＋`yubin-ryokin`・`mochu-kibiki`（※下の注） |

- `tedori-keisan`：`page.tsx` 167 行目 `<strong>この減税が月々の給与明細に現れるのは2027年1月からです。</strong>`（`WITHHOLDING_TABLE_EFFECTIVE_ON = '2027-01-01'`）
- `iryohi-kojo`：FAQ「セルフメディケーション税制は2026年で終わる？」の答えの「同じ日に対象医薬品の範囲も**見直されるので**」（`SELF_MED_REFORM_EFFECTIVE_ON = '2027-01-01'`）
- ※ `yubin-ryokin`・`mochu-kibiki` は title・description を**ビルド日（JST）**で組み立てるので、環境変数で「今日」だけ進めると落ちる（＝検査の作りによる見かけの失敗）。
  **実際に 01-16 以降にビルドすれば年賀の部分は外れる**。ただし逆に言えば、**01-15 以前にビルドした本番は 2027 年用年賀状の文面を出し続ける**（下の C）

### 2. この検査はデプロイの関門になっている

`.github/workflows/deploy.yml` の `build-tools` は `main` への push と `v*` タグの push の両方で `npm test` を回す。
`post-effective-copy.test.ts` は実行した日（JST）を「今日」とするので、**2027-01-01 以降はコードを何も変えなくても `npm test` が落ちる**。
落ちると tools・games・learn・home のどれを直した PR でもテスト環境に出ず、本番のリリースも止まる（2026-12-15 の `nenkin-gensen` で一度起きかけ、#620 で前日に直した前例）。

### 3. 本番は 18 日前の v1.33.0 のまま（`node scripts/release-gap.mjs`、2026-12-30）

- main との差：feat 42 本。うち**公開中ページの修正（public-fix）4 本が最長 15 日届いていない**：#620（年金の源泉の 12 月精算の文面）・#622（見張り）・#655（高額療養費で 2027-08 以降を令和8年8月の表で黙って計算しない）・#674（郵便料金の改正郵便法の施行後の文面）
- **本番のタグで施行日の検査**：今日 `nenkin-gensen`（12-15 施行）が既に落ちている／7 日以内に `tedori-keisan`・`iryohi-kojo`
- public-update のうち **#645（住宅取得等資金の贈与税 非課税を令和9年度大綱に合わせる・段階1）**も未リリース。
  [jutaku-shutoku-shikin-r9-taiko.md](./jutaku-shutoku-shikin-r9-taiko.md) の通り、**v1.33.0 のままだと 2027-01-01 から既定の贈与日で全員に「使えません」と出る**

### 4. 流入はこの 4 本に集中している（GA4 Data API・プロパティ 548154955、2026-12-30 取得・直近 28 日）

全 1,302 セッション中 Organic 1,162（**Bing 1,131**）。着地の上位に `nenkin-gensen` 132（3 位）。`tedori-keisan`・`iryohi-kojo` は 1 月〜確定申告期に検索が増える型。

---

## 仕様

### A. 文面の差し替え（12-31 中に main へ）

時制に依存しない書き方にする（#620 の `nenkin-gensen` と同じ方針。施行前でも後でも正しい文にし、日付での出し分けはしない）。

| ページ | 今 | 差し替え案 |
|---|---|---|
| `tedori-keisan` 167 行目 | この減税が月々の給与明細に現れるのは2027年1月からです。 | この減税は**2027年1月以降に支払われる給与から**月々の源泉徴収に反映されます（2026年分は年末調整で精算）。 |
| `tedori-keisan` FAQ（41 行目。検査の 2 つ目の `sourcePatterns` `/天引きが変わるのは2027年1月から/` に当たる） | 源泉徴収税額表そのものの改正は令和9年1月1日施行なので、月々の天引きが変わるのは2027年1月からです。2026年分の減税は12月の年末調整でまとめて精算されて戻ります。 | 源泉徴収税額表そのものの改正は令和9年1月1日施行で、**2027年1月以降に支払われる給与から**月々の天引きに反映されます。2026年分の減税は、**12月の年末調整（または確定申告）でまとめて精算する扱い**です。 |
| `tedori-keisan` 169 行目（検査の対象外だが同じ型） | 2026年分の減税は、12月の年末調整でまとめて精算されて戻ります | 2026年分の減税は、**12月の年末調整（または確定申告）でまとめて精算する扱い**です |
| `iryohi-kojo` FAQ | 同じ日に対象医薬品の範囲も見直されるので、 | 同日から対象医薬品の範囲も見直されて**いる**ので、 |

- **`tedori-keisan` は検査の `sourcePatterns` が 2 つ**（167 行目の本文と 41 行目の FAQ）。片方だけ直しても 01-01 以降は落ち続けるので、**両方を同じ PR で**直す
- FAQ の答えは JSON-LD（FAQPage）にも出るので、本文の note（167・169 行目）と言い回しを揃える
- 「年末調整で精算」は FAQ 41 行目（「令和8年11月までの給与等の源泉徴収事務に変更は生じません」）と矛盾しないことを確かめる
- 2 本の `updatedAt` を 2026-12-31 に上げる（IndexNow の差分送信のため）
- **`post-effective-copy.test.ts` のエントリ・パターンは消さない・緩めない**。`POST_EFFECTIVE_TODAY=2027-01-01` と `2027-02-01` で通ることを PR の本文に貼る

### B. 本番のリリース（運営者の承認後。AI は自発的にタグを打たない）

| 回 | 時期 | 入るもの | 理由 |
|---|---|---|---|
| 1 | A のマージ直後（**12-31〜01-01**） | A＋public-fix 4 本（#620・#622・#655・#674）＋#645 ほか main の全部 | 本番で落ちている `nenkin-gensen`、01-01 に誤る 3 本（手取り・医療費控除・住宅取得等資金）を同時に直す |
| 2 | **01-16 以降**（年賀はがきの販売終了 `NENGA_2027.saleTo = 2027-01-15` の翌日以降） | その時点の main（中身が無くてもビルドし直すだけでよい） | `yubin-ryokin`・`mochu-kibiki` の title・description がビルド日で組み立てられるため。1 回目のままだと「2027年用年賀状」が残る |

- 1 回目に間に合わない場合でも、**A だけは 01-01 より前に main へ**（デプロイの関門を外すため）
- `release.yml` の起動前に、テスト環境で下の「確かめること」を見る

### C. 再発防止（任意・別 PR）

`scripts/release-gap.mjs`（週次の `gsc-audit.yml`）は「本番のタグ」で今日・7 日後を回すが、**main を 7 日後の日付で回す節が無い**ため、今回は main 側の失敗を事前に知らせられなかった。
`main` でも `POST_EFFECTIVE_TODAY=<今日＋7日>` で同じ検査を回し、落ちたら `::warning::main で <slug>（<施行日>）が <n> 日後に落ちます` を出す（終了コードは 0 のまま）。
年賀の 2 本のように**ビルド日で組み立てる文面は main 側の 7 日後検査から外す**（見かけの失敗で警告が慣れっこにならないように）。どのエントリを外すかはエントリに `buildDayDependent: true` を持たせて判定する案。

---

## 確かめること（テスト環境）

- `/tools/tedori-keisan/`：差し替えた本文（167・169 行目）と **FAQ の答え（41 行目）**の言い回しが揃っているか
- `/tools/iryohi-kojo/`：FAQ の文
- `/tools/jutaku-shutoku-shikin/`：贈与日を 2027-01-01 以降にしても「使えません」にならない（#645）
- `/tools/nenkin-gensen/`：12 月精算の文面が時制に依存しない（#620）
- `/tools/kogaku-ryoyohi/`：2027-08 以降の診療月で「未対応」と出る（#655）
- `/tools/yubin-ryokin/`：改正郵便法の施行後の文面（#674）

## 期待される効果

- 01-01 以降もテスト環境・本番のデプロイが止まらない（止まると並走中の実装 PR すべてが確かめられなくなる）
- 本番の誤った文面・判定を 5 ページで解消（着地 3 位の `nenkin-gensen` を含む）

## 工数（消費トークン数の目安）

| 作業 | 目安 |
|---|---|
| A：文面 2 か所・`updatedAt`・検査の実行結果を貼る（1 PR） | 約 15k〜25k |
| B：テスト環境での確認・`release.yml` の起動 ×2 | 約 10k（運営者の承認待ちを除く） |
| C：`release-gap.mjs` に main の 7 日後検査（1 PR・テストつき） | 約 40k〜60k |
