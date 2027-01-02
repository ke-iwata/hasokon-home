# Google検索のインデックスが「123件中1件」に落ちている — 調査結果と復旧計画

**状態**：提案（2026-09-16 起票）。**運営者作業 1〜3 は 2026-09-17 に実施済み**（手動対策なし。
結果は末尾「経過」）。**2 回目（サイトマップ個別送信・登録リクエスト 10 件）は 2026-09-24**（同じく「経過」）。**4（Bing Webmaster Tools）は 2026-09-25 に実施済み**（所有権確認ファイルを #249・v1.20.0 で本番へ、サイトマップ送信済み。末尾「経過」）。5（`public` 停止）は
運営者の最終判断待ち。 コード側は **A を #211 で・C を 2026-09-17 に（#219）実施済み**、B・D はこれから。
**2026-10-01：「降り口」の再計測を実施（セッション `session_01CBTnoTTpMsUXsqGpqGYn7f`）。23 件のうち登録 0・「クロール済み - 未登録」22・重複 1 で、
「認識されていません」は全部「クロール済み - 未登録」に動いたが登録には 1 件も進まなかった。降り口どおり登録リクエストの 3 回目はやらず、
サイトマップ・送信系の手当てはここで止める。移り先は運営者判断待ち。推奨は ①（品質判定側）で、根拠と順番は末尾「経過」の 10-01 の項。**
**2026-10-09：運営者の判断で登録リクエストの 3 回目（19 件）を実施。結果は 10-15 の再計測で見る（末尾「経過」の 10-09 の項。10-15 では 3 回目の影響を切り分けられない点に注意）。**
**2026-10-15：3 回目も「当日クロール・不採用」で、「修正を検証」は 10-10 に失敗。登録リクエストは終了し、ドメインは変えない。② GitHub プロフィールは 10-15 に実施（外部リンク 0 → 1 を確認）、① App Store は未実施。URL 検査 API の再計測は Secret 未登録で止まっている（末尾「経過」の 10-15 の項）。**
**2026-12-15：11-30 の代わりの再計測を 15 日遅れで実施（150 件。セッション `session_012RoU2FAqyFSm4FzAWwQuKu`）。11-09 から何も動いていない：登録は `/` の 1 件だけ、Googlebot は 11-03 の `/` を最後にどのページも取りに来ておらず、`/` 以外は 10-13 から 63 日クロールなし。Secret は 12-14 の週次でも未登録。次の計測の期日は 2027-01-11（末尾「経過」の 12-15 の項）。**
**2026-11-09：URL 検査 API の再計測を実施（145 件。セッション `session_012RoU2FAqyFSm4FzAWwQuKu`）。登録は `/` の 1 件だけ（10-15 のレポートの 7 件から 6 件減）。Googlebot は 10-13 を最後に `/` 以外を 27 日取りに来ていない。週次の `gsc-audit.yml` は 11-02 の実行でも Secret 未設定で計測を飛ばしており、10-22 の期日は過ぎている（末尾「経過」の 11-09 の項）。**次の計測の期日は 2026-11-30**：それまでに Secret が登録されれば週次の自動計測に任せ、未登録のままなら**定期の企画ルーティンが手元の鍵で `node scripts/gsc-canonical-audit.mjs` を回し、この「経過」に追記する**。**
**対象**：hasokon.com 全体（tools / games / learn / home）。運用作業が中心、コード変更は小さい
**起票**：2026-09-16
**緊急度**：高。**Google 経由の流入がほぼゼロになっており、いま新しいツール・ゲームを足しても
Google には載らない**（Bing 経由の流入で持っている状態）

---

## 背景と根拠

2026-08-08 のドメイン統合（`tool.` / `game.` / `roulette.hasokon.com` → `hasokon.com`）から
5週間たったが、**統合先の hasokon.com は Google にほとんど登録されていない**。
[search-index-consolidation.md](./search-index-consolidation.md)（2026-08-10）は
「再クロールが済めば時間が解決する」と見立てていたが、**実際には旧URLの評価は消え、新URLは
登録されない**という最悪の側に転んだ。

### 計測値（2026-09-16 取得）

**URL検査API（`scripts/gsc-canonical-audit.mjs`、サイトマップ 5本・123 URL 全件）**

| 状態（`coverageState`） | 件数 | 意味 |
|---|---|---|
| Submitted and indexed | **1** | `/`（トップ）だけ。最終クロール 2026-09-13 |
| Crawled - currently not indexed | **30** | **Google はクロールしたうえで「登録しない」と判断**。tools 20 / games 10。最終クロールは 08-11〜09-15 に分散 |
| URL is unknown to Google | **91** | サイトマップに載っているのに、Google が URL の存在を認識していない。tools 36（うちルーレット用途別 `/tools/r/*` 10・ガイド `/tools/guide/*` 6）/ games 15 / learn 39 / 固定ページ 1 |
| Duplicate, Google chose different canonical | **1** | `/tools/shobyo-teate/` → `tool.hasokon.com/shobyo-teate/`（最終クロール **08-07**、統合前のまま） |

2026-08-10 の同じ検査では `/games/2048/` は「検出 - インデックス未登録」だった。
それが今は「unknown」に**後退**している。時間が解決する方向には動いていない。

この 30 / 91 の内訳は、現行スクリプトの `--out` で残る JSON（各行の `coverageState`）を
集計したもの。**A が入る前でも同じ手順で再計測できる**：

```bash
node scripts/gsc-canonical-audit.mjs --out audit.json
node -e 'const a=require("./audit.json");const c={};for(const r of a.rows)c[r.coverageState]=(c[r.coverageState]||0)+1;console.log(c)'
```

**Search Console の Search Analytics（プロパティ `https://hasokon.com/`）**

| 期間 | クリック | 表示 |
|---|---|---|
| 2026-07-20〜08-16（前28日） | 5 | 122 |
| 2026-08-17〜09-13（直近28日） | **1** | **4** |
| 日別 | 08-12〜08-16 は 1日 11〜26 表示（平均掲載順位 39〜50位）。**08-20 以降は 1日 0〜1 表示** | |

旧サブドメインのプロパティも直近28日で `game.` 1表示 / `tool.` 1表示 / `roulette.` 0。
**サイト全体で Google の表示が消えている**（旧URLに評価が残っているわけでもない）。

**サイトマップ（Sitemaps API）**：`tools/sitemap.xml` 送信 56・**登録 0**、`games/sitemap.xml`
送信 26・**登録 0**。どちらもエラー 0・警告 0 で、Google は 09-13 / 09-16 に読んでいる。
サイトマップの index（`/sitemap.xml`）は 09-14 に再送信されている。

**GA4（プロパティ 548154955）**：検索エンジン別のオーガニック流入（週次セッション）

| ISO週 | google | bing |
|---|---|---|
| 2026-W33（08-10〜16） | **61** | 3 |
| W34 | 12 | 3 |
| W35 | 13 | 1 |
| W36 | 18 | 54 |
| W37 | 4 | 69 |
| W38（09-14〜15 の2日） | **2** | 27 |

直近28日のチャネル別：**bing/organic 154 セッション（140 ユーザー）、google/organic 45 セッション
（ユーザーは 2 人。`/games/2048/` を繰り返し遊ぶ人 1 人で 21 セッション）**、
chatgpt.com 34、direct 60。**いまのサイトは Bing に支えられている。**
Bing の着地ページは `/tools/saitei-chingin/` 59・`/tools/tabako-zei-neage/` 25・
`/tools/yoikuhi-keisan/` 12 など。**同じページが Google では「unknown」か「Crawled - not indexed」**
なので、コンテンツ側の需要はあるのに Google だけが載せていない、という構図。

### 技術的な原因は「無い」ことを確認した（2026-09-16）

| 確認したこと | 結果 |
|---|---|
| `robots.txt` | `Allow: /` のみ。`Sitemap:` も正しい |
| 公開ページの `<meta name="robots">` | 無し（`public` のページは `robotsFor()` が `undefined` を返す）。`/tools/saitei-chingin/`・`/games/2048/` の実HTMLで確認 |
| `X-Robots-Tag` ヘッダー | 無し（本番のレスポンスヘッダーを確認） |
| CloudFront の地域制限・WAF | 本サイトの distribution は `geo_restriction = none`、WAF 無し（hasokon-infra `modules/static-site/main.tf`）。WAF が付いているのは旧 `roulette.` の distribution のみ |
| Googlebot の UA で取得 | PC・スマホ両方の Googlebot UA で 200、通常 UA とバイト数が同一（クローキング無し） |
| canonical | 全ページ自己参照（監査の `userCanonical` で確認） |
| サイトマップ | 4本とも 200・整形式、Search Console 側もエラー 0 |
| トップページ | 登録済み・09-13 にクロール。**Google はサイトに来ている** |

つまり「Google が取りに来られない」のではなく、**「取りに来たうえで載せない」**。
30件の「Crawled - currently not indexed」がそれを直接示している。

### 考えられる原因（確度順）

1. **サイト単位の品質判定（最有力）。** hasokon.com は Google から見ると 08-08 に生まれた
   新しいサイトで、そこへ **08-08〜08-23 の2週間に 17回リリース（v1.2.2〜v1.15.0。
   タグの作成日で数えた）し、80ページ超を一気に載せた**。Google はこの型を「大量生成されたページ」として
   サイトごと低く評価することがある（2024年3月以降の「scaled content abuse」の扱い）。
   その場合の症状がまさに「トップだけ登録・下層は Crawled - not indexed / unknown・
   サイトマップは読むが登録 0」。
   加えて、**近い作りのページが多い**（ルーレット用途別 `/tools/r/*` 10本＋`/tools/guide/*` 6本は
   同じアプリ＋本文 1,200字前後、ゲームは本文 3,000字前後で大半がUI）ことが判定を悪くしうる。
2. **手動による対策（スパム判定）。** 症状は 1 と区別がつかない。**API では確認できず、
   Search Console の画面「手動による対策」「セキュリティの問題」でしか分からない。**
   これが出ていれば、コードをいくら直しても再審査リクエストを通すまで戻らない。
3. **アドレス変更の副作用。** 08-12 にアドレス変更ツールを使ったが、旧プロパティ側の表示も
   同時に消えており、評価の引き継ぎが起きていない。`/tools/shobyo-teate/` は統合前（08-07）の
   クロール結果のまま止まっている。単独では説明しきれないが、1 を悪化させている可能性はある。

## 提案する仕様

### まず運営者がやること（画面作業。15分。**これが済むまでコード側は着手しない**）

1. **Search Console（`https://hasokon.com/`）→ 「セキュリティと手動による対策」の2画面を開く。**
   何か出ていれば、その内容をこのファイル末尾「経過」に貼る。**出ていた場合は下記 A〜D より先に
   再審査リクエストが最優先**（内容によって直すものが変わるので、ここで止めて相談）。
2. **「ページのインデックス登録」レポート**で「登録されなかった理由」の内訳を控える
   （「クロール済み - インデックス未登録」「検出 - インデックス未登録」「重複」の件数）。
   APIの 30 / 91 と画面が食い違っていたら、その差もメモする。
3. **URL検査 → 「インデックス登録をリクエスト」を、Bing で需要が実証されている順に 1日 10件**。
   優先順：`/tools/saitei-chingin/`（10月改定で今が旬）・`/tools/tabako-zei-neage/`・
   `/tools/yoikuhi-keisan/`・`/tools/shuzei-kaisei/`・`/tools/hebon-romaji/`・`/tools/hankaku-zenkaku/`・
   `/tools/hatarakizon/`・`/tools/`・`/games/`・`/games/2048/`・`/games/block-puzzle/`・`/learn/toshi/`。
   翌日以降に残りを回す（APIでは代替できない。Indexing API は求人・ライブ配信のページ専用）
4. **Bing Webmaster Tools** に `hasokon.com` が登録済みか確認し、未登録なら登録して
   サイトマップを送る（Bing が命綱なので、こちらは守る。IndexNow は別提案
   [indexnow.md](./indexnow.md)（#206 で起票中））
5. **公開（`stage: 'public'` への昇格）を 2〜4週間止める提案。** `preview` までの実装は
   続けてよい（サイトマップに載らない）。理由：1 の判定なら、ページを増やすほど悪化する。
   1 か 2 かが分かり、登録数が増え始めるのを見てから昇格を再開する。
   **これは運営者の判断事項**なので、ここでは提案に留める。
   停止を採る場合は、CLAUDE.md の「フラグは腐る」（状態行に「いつ `public` にするか」を書く）と
   整合させるため、**公開待ちの仕様書（例：#202 育児休業給付金、#203 タイピング練習）の
   `**状態**：` 行に「`public` は google-index-recovery.md の解除判断後」と書く**。
   解除の判断（下記の判定条件を満たした日）はこのファイルの「経過」に残し、そのときに
   各仕様書の状態行も戻す。これが無いと停止が黙って続き、誰も解除の判断をしなくなる

### コード側（運営者の確認のあとに実施。触るファイルまで書く）

**A. 監査スクリプトの内訳出力（`scripts/gsc-canonical-audit.mjs`）**
- 現状は「未登録（unindexed）」を1つの数にまとめているが、**「Crawled - not indexed」と
  「unknown」は意味が違う**（前者は Google の判断、後者は未発見）。`coverageState` ごとの件数と
  URL 一覧を出力に足し、`--out` の JSON にも残す
- README に「復旧の判定は『登録 1 → 増加』を見る」と書く。判定条件：
  **登録（indexed）が 4週連続で増える**こと、および Search Console の表示が 1日 10 を超えること
- 週1回回すための GitHub Actions（`.github/workflows/gsc-audit.yml`、`schedule` + `workflow_dispatch`）。
  Secret `GOOGLE_SERVICE_ACCOUNT_JSON` を repo に登録する必要がある（運営者作業）。
  結果は Actions のログと artifact に残し、コミットはしない

**B. 近い作りのページを絞る（`tools/app/r/[slug]/page.tsx`・`tools/app/guide/[slug]/page.tsx`・`tools/app/sitemap.ts`）**
- ルーレット用途別 10本・ガイド 6本の計 16本は、直近28日で Google 表示 0・Bing 着地も
  `/tools/group/` の 1件のみ。**サイト全体の登録が戻るまで `noindex` にし、サイトマップから外す**
  （ページは残す。ルーレット本体からのリンクもそのまま）
- `robotsFor()` はツール単位なので、この2ルート用に `robots: { index: false, follow: true }` を
  `generateMetadata` で直接返す。`tools/tests/stage.test.ts` の対象外なので、専用テストを1本足す
- 登録が戻ったあとに `index` へ戻すかは、そのときの登録数で決める（戻す判断もこのファイルに追記）

**C. 運営者情報を 1か所に（`home/about.html` 新設、`tools/app/about/`・`games/app/about/` は `noindex` にして誘導）**
- いま「運営者情報」は `/tools/about/` と `/games/about/` の2枚で、**どちらも Google に unknown**。
  ホームの footer からも `/tools/about/` に飛ばしている。**learn の footer には「運営者情報」の
  リンク自体が無い**（`/privacy.html` と `/tools/contact/` のみ）
- YMYL（税・社会保険）のページが多いサイトで、運営者ページが登録されていないのは品質判定に
  効く。ルート直下に 1枚置き、`sitemap-home.xml` に足す
- footer は **home / tools / games が「付け替え」、learn は「新規追加」**。learn は unknown 39件で
  最大のブロックなので、ここが抜けると効果が薄れる
- **既存2枚（`/tools/about/`・`/games/about/`）は `robots: { index: false, follow: true }` にし、
  サイトマップから外す。** 本文を短くして `/about.html` へのリンクだけ置く。
  `noindex` にしないと、B で減らそうとしている「近い作りの薄いページ」を自分で2枚増やすことになる。
  `canonical` を `/about.html` に向ける案は採らない（内容が違うページへの canonical は
  Google が無視することが多く、結果が読めない）。301 も採らない（`home/` は素の静的HTMLで
  CloudFront 関数の変更が要る）
- `home/about.html` は `privacy.html` と同じ骨組み・同じスマホ幅の見え方に揃える
  （home はビルド無しで CSS を共有していない）
- **既存2枚を `noindex` にしたあとも、そこを指す導線が footer 以外に3か所残る。** 同じPRで
  すべて `/about.html` へ付け替える（`noindex` のページへ案内し続けない）：
  - `home/llms.txt` の「運営者情報」（`/tools/about/`）と「ゲームの運営者情報」（`/games/about/`）の
    2行を、`/about.html` の1行に統合する（`scripts/test/llms-txt.test.mjs` は about を固定ページ
    として除外しているので、テストの追加は不要）
  - `home/privacy.html` の本文と footer にある `/tools/about/` へのリンク（2か所）。
    「footer の付け替え（home）」は `index.html` だけでなく `privacy.html` も含む
  - `games/app/about/page.tsx` の「計算ツール側の運営者情報」（`/tools/about/` へのリンク）。
    `noindex` 同士で相互にリンクする形を残さない

**D. 統合前のまま止まっている 1件（`/tools/shobyo-teate/`）**
- 運営者作業 3 の「インデックス登録をリクエスト」に含める。それで直らなければ、
  旧プロパティ `https://tool.hasokon.com/` 側で同 URL を検査し、301 が認識されているか見る

### やる順番

```
運営者 1〜4（当日）→ 結果を「経過」に追記
  ├ 手動対策あり → 再審査が最優先。A〜D は内容に合わせて組み替える
  └ 手動対策なし → A（監視）→ B・C（同じ週）→ 2週間後に再計測 → 5 の解除を判断
```

## 期待される効果

| 効果 | 測り方 |
|---|---|
| Google の登録が 1件 → 増え始める（最初の目標：30件の「Crawled - not indexed」が減る） | `scripts/gsc-canonical-audit.mjs` の週次結果（A） |
| Search Console の表示が 1日 0 → 2桁に戻る（08-12〜16 の水準） | Search Analytics API の日別表示 |
| Bing で実証済みの需要（最低賃金・たばこ税・養育費）が Google でも取れる | GA4 の google/organic の着地ページ |
| 手動対策の有無が分かり、無駄なコード変更を避けられる | 運営者作業 1 の結果 |

**効果が出ない場合の見切り**：運営者作業 3 で登録リクエストした 12 URL が、**2週間たっても
「Crawled - not indexed」のまま**なら、原因 1 がほぼ確定。そのときはページ単位の本文を厚くする
（各ツールに「計算の根拠」「よくある質問」の固定セクションを足す）方向へ切り替える。
これは別の仕様書で起票する。

## 工数の見積り

| 作業 | 消費トークン（目安） |
|---|---|
| 運営者の画面作業 1〜4 | 0（人手 15分＋登録リクエスト 1日 10件×2日） |
| A. 監査スクリプトの内訳出力＋テスト＋週次 workflow | 40k |
| B. 16ページの noindex・サイトマップ除外＋テスト | 30k |
| C. `home/about.html` 新設、footer の付け替え（home / tools / games）と新規追加（learn）、既存2枚の noindex＋サイトマップ除外＋テスト、`home-nav` テスト更新 | 50k |
| D. 1件の再検査 | 5k |
| **合計** | **約125k** |

## 実装者への申し送り

- **B の `noindex` は「まだ公開していないもの」ではなく、一度公開したものを引っ込める操作**なので、
  CLAUDE.md の「引っ込めるのは別の作業」に当たる。戻す条件（登録数の閾値）は上に書いたとおり。
  **実施日と戻した日を「経過」に必ず残す**こと
- C の `home/about.html` は `privacy.html` と同じ骨組み・同じスマホ幅の見え方に揃える
  （home はビルド無しで CSS を共有していない）
- A の workflow に要る Secret `GOOGLE_SERVICE_ACCOUNT_JSON` の登録は運営者作業。
  `.github/workflows/gsc-audit.yml` を足す PR の説明に、登録手順（Settings → Secrets and
  variables → Actions、値はサービスアカウントの JSON をそのまま）を書くこと
- コミットは `docs:` ではなく `feat:` / `chore:`（`scripts/`・`tools/`・`games/`・`learn/`・`home/` を触るため）

## やらないこと

- **ドメイン統合を戻す（旧サブドメインを復活させる）。** 旧URLの表示もすでに消えており、
  戻しても評価は戻らない。二度目の移転でさらに悪化する
- **Indexing API での一括登録。** 対象が求人（JobPosting）・ライブ配信（BroadcastEvent）に
  限られており、規約外の利用はスパム判定の材料になる
- **ページを増やして「厚みを出す」。** 原因 1 なら逆効果。増やす前に減らす（B）
- **サイトマップの `lastmod` を毎回更新する。** 更新していないページの `lastmod` を動かすと
  Google が `lastmod` 自体を無視するようになる（`tools/app/sitemap.ts` のコメントどおり）
- **Google 以外の対策の中止。** Bing・ChatGPT（`llms.txt`）経由の流入は伸びている（直近28日で
  chatgpt.com から 34 セッション）。こちらは続ける

## 経過

- 2026-09-16：起票。上記の計測値を取得（URL検査 123件・Search Analytics・GA4・Sitemaps API）
- 2026-09-16：企画レビュー（#204）で、既存 about 2枚の扱い（`noindex`）・learn の footer は新規追加・
  `public` 停止時は公開待ち仕様書の状態行に書く運用、を反映。リリース数を 17回（v1.2.2〜v1.15.0）に訂正
- 2026-09-16：企画レビュー（#209）で、C の実装時に `home/llms.txt`・`home/privacy.html`・
  `games/app/about/` に残る `/tools/about/`・`/games/about/` への導線も `/about.html` へ付け替えることを追記
- 2026-09-16：**A を実施（#211）。** `scripts/gsc-canonical-audit.mjs` に `coverageState` 別の
  件数・URL一覧を足し（`--out` のJSONには `coverageByState`）、
  `.github/workflows/gsc-audit.yml` で毎週月曜 09:00 JST に回すようにした。
  判定条件は `scripts/README.md` に書いた。
  **Secret `GOOGLE_SERVICE_ACCOUNT_JSON` の登録は運営者作業**（未登録のうちは警告を出して飛ばす。
  登録手順は `scripts/README.md`）。**B・D はここでは触っていない。** B（16ページの `noindex`）は
  公開中のページを検索から引っ込める後戻りしにくい変更なので、運営者作業 1〜2 の結果を待った
- 2026-09-17：**C を実施。** `home/about.html` を新設して `sitemap-home.xml` に追加、
  footer は home / tools / games を付け替え・learn に新規追加、既存2枚
  （`/tools/about/`・`/games/about/`）を `noindex, follow` にしてサイトマップから外した。
  導線は上に挙げた3か所に加え、**仕様書に無かった2か所**（`tools/app/page.tsx` のリード文と、
  全ツールページ下部の `tools/app/ToolMeta.tsx`）と `PUBLISHER.mainEntityOfPage` も
  `/about.html` へ付け替えた。**`noindex` にした日は 2026-09-17**（戻す判断はこの「経過」に追記する）
- 2026-09-17：**運営者作業 1〜3 を実施**（Chrome の Search Console 画面、プロパティ `https://hasokon.com/`）。
  - **1. 手動による対策・セキュリティの問題：どちらも「問題は検出されませんでした」。**
    原因 2（手動対策）は消えた。残るのは原因 1（サイト単位の品質判定）と 3（アドレス変更の副作用）
  - **2. 「ページのインデックス登録」レポート（画面の最終更新 2026/09/04）**：登録済み **8**・未登録 **60**。
    未登録の理由内訳：クロール済み - インデックス未登録 **24**／検出 - インデックス未登録 **34**／
    ページにリダイレクトがあります 1／重複（Google が別の正規 URL を選択）1。
    登録済み 8 件は `/`・`/tools/koko-jugyoryo/`・`/games/block-puzzle/`・`/tools/warikan/`・
    `/tools/hebon-romaji/`・`/tools/privacy/`・`/tools/group/`・`/games/solitaire/`
    （最終クロール 08/11〜08/26）。
    **API（09-16 の 1 / 30 / 91）との差**：画面は 09/04 で止まっている。画面で「登録済み」の
    `hebon-romaji`・`block-puzzle` は、URL 検査のライブ結果では「クロール済み - インデックス未登録」
    だった。つまり **09/04 以降にさらに落ちている**。画面が数えるのは Google が「認識している」
    68 URL だけで、API の unknown 91 の大半は画面に出ない
  - **3. インデックス登録をリクエスト：13 件送信**（割り当て超過にはならなかった）。送信時の状態：

    | URL | URL 検査の結果（ライブ） | 前回のクロール |
    |---|---|---|
    | `/tools/saitei-chingin/` | URL が Google に認識されていません | — |
    | `/tools/tabako-zei-neage/` | クロール済み - インデックス未登録 | 08/16 |
    | `/tools/yoikuhi-keisan/` | 認識されていません | — |
    | `/tools/shuzei-kaisei/` | 認識されていません | — |
    | `/tools/hebon-romaji/` | クロール済み - 未登録（参照元は `tool.hasokon.com` の旧URL） | 08/21 |
    | `/tools/hankaku-zenkaku/` | 認識されていません | — |
    | `/tools/hatarakizon/` | クロール済み - 未登録 | 08/22 |
    | `/tools/` | クロール済み - 未登録（参照元 `/tools/nenshu-kabe/`） | 09/05 |
    | `/games/` | クロール済み - 未登録 | 09/05 |
    | `/games/2048/` | 認識されていません | — |
    | `/games/block-puzzle/` | クロール済み - 未登録（サイトマップ欄「一時的な処理エラー」） | 08/22 |
    | `/learn/toshi/` | 認識されていません（参照元サイトマップなし） | — |
    | `/tools/shobyo-teate/`（D） | 重複・Google が別の正規 URL を選択 | 08/08 |

    **Bing で流入のある 3 本（最低賃金・養育費・酒税）が「認識されていません」**。Google はこれらの
    URL の存在自体を知らない。2 週間後（10-01 ごろ）に同じ 13 件を URL 検査 API で再計測する
  - **4. Bing Webmaster Tools：未確認。** AI エージェントの Chrome ではサインインしていない状態で、
    認証情報の入力は運営者にしか行えない。運営者が `hasokon.com` の登録とサイトマップ送信を確認する
  - **5.（`public` 昇格の一時停止）**：**運営者の最終判断は未**。企画レビュー（#204）が同意したのは
    「停止を採る場合の運用」（公開待ち仕様書の状態行に書く）であって、停止そのものは仕様書どおり
    運営者の判断事項のまま。運営者が採用したら、この行に「運営者が採用（日付）」と書き換える。
    それまでは #218・#220 など新規ツールの提案は「`public` は本ファイルの解除判断後」と書いて
    `preview` までで止める運用で進める。
    **（#209 で決めた、#202 育児休業給付金・#203 タイピング練習の `**状態**：` 行への
    「`public` は google-index-recovery.md の解除判断後」の追記は別PRで行う約束で、未実施）**
  - **新しい発見：サイトマップ index の子が Google に読まれていない。**
    Search Console の「サイトマップ」で `/sitemap.xml`（インデックス）は 09/15 に「成功しました」だが、
    **「読み込まれたサイトマップ」が 0 件・検出されたページ数 0**。Google が読んでいるのは 08/14 に
    個別送信した `/tools/sitemap.xml`（56）と `/games/sitemap.xml`（26）だけで、
    **`/learn/sitemap.xml`（39 URL）と `/sitemap-home.xml` は一度も読まれていない**。
    learn の unknown 39 件、`/learn/toshi/` の「参照元サイトマップなし」と一致する。
    実体の `https://hasokon.com/sitemap.xml` は 4 本の `<sitemap>` を正しく列挙しており（curl で確認）、
    ファイル側の問題ではない。**次の手：Search Console から `/learn/sitemap.xml` と
    `/sitemap-home.xml` を個別に送信する**（運営者の判断待ち。送信するだけで戻せる）。
    A の週次監査には、index の子サイトマップが読まれているかの確認も足す
- 2026-09-24：**サイトマップ 2 本の個別送信と、登録リクエスト 2 回目 10 件を実施**
  （運営者の承認のもと、Chrome の Search Console 画面、プロパティ `https://hasokon.com/`）。
  - **計測**：検索パフォーマンスの直近 7 日（09-15〜09-21）は **クリック 0・表示 0**。
    09-17 の登録リクエストから 1 週間で、表示はまだ戻っていない
  - **サイトマップ**：`/learn/sitemap.xml` を送信 → 即日「成功しました」**検出 39**。
    `/sitemap-home.xml` を送信 → 「成功しました」検出 2（最終読み込みは 09/09 の古い版。
    `/about.html` を含む現行 3 URL は次回読み込みで反映される見込み）。
    **learn の 39 URL が初めて Google に届いた**
  - **登録リクエスト 10 件**（送信時の URL 検査の状態）：

    | URL | 状態 | 前回のクロール |
    |---|---|---|
    | `/learn/` | 認識されていません | — |
    | `/about.html` | 検出 - インデックス未登録（参照元 `sitemap-home.xml`） | — |
    | `/tools/nenshu-kabe/` | クロール済み - 未登録（サイトマップ欄「一時的な処理エラー」） | 08/18 |
    | `/tools/nenmatsu-chosei/` | 認識されていません | — |
    | `/tools/tedori-keisan/` | 認識されていません | — |
    | `/tools/furusato-nozei/` | クロール済み - 未登録（参照元 `/tools/group/`） | 08/22 |
    | `/tools/ideco/` | 認識されていません | — |
    | `/tools/kogaku-ryoyohi/` | 認識されていません | — |
    | `/tools/zangyodai-keisan/` | 認識されていません | — |
    | `/tools/nenrei-keisan/` | クロール済み - 未登録（参照元 `/tools/`） | 08/22 |

    `/tools/nenmatsu-chosei/` は操作の都合で 2 回送信になった（害はない）。
    **`/tools/sitemap.xml` に載っているのに「参照元サイトマップが検出されませんでした」の URL が多い**
    （Google は tools のサイトマップを 09/13 に読んでいるのに、個々の URL と結び付いていない）。
    10-01 ごろの再計測で、09-17 の 13 件と合わせて 23 件を見る
  - **4. Bing Webmaster Tools**：09-24 の時点では AI エージェントの Chrome は未サインイン
    （`/webmasters/home` が紹介ページへ転送）。**2026-09-25、運営者がサインインして所有権確認ファイル
    `BingSiteAuth.xml` を取得し、#249 で `home/` に設置した。** `home/` はビルド工程が無く、
    本番に出るのは `v*` タグのリリースなので、**v1.20.0（2026-09-25 起動）で本番反映**。
    そのあと運営者が Bing Webmaster Tools の画面で確認を完了し、`https://hasokon.com/sitemap.xml` を送信する
  - **サイトマップ送信は [sitemap-discovery-audit.md](./sitemap-discovery-audit.md) の C そのもの。**
    同ファイルの状態行と「経過」も更新した。C の完了は **09-28（月）の週次監査で最初に確認し、10-05（月）で確定**（送信後 1 週間の基準）。見るのは
    `/learn/sitemap.xml`・`/sitemap-home.xml` に `known: true` と `lastDownloaded` が入り、
    終了コード 1 が消えるかで見る。A（robots.txt）は 09-19 に単独で本番に出ていて
    その 5 日間の効果はほぼゼロ（#245 の計測で learn の unknown 39 → 38）なので、
    **10-01 以降に learn の unknown が動いたら C に帰属できる**
  - **この送信で、#245 の B の指標はベースラインを失った。** #245 は B（サイトマップ index に
    `lastmod` を入れる）の効果を「`/sitemap-home.xml` の `lastDownloaded` が 09-08 から動くか」で
    測る約束だったが、09-24 に手で送信したので、以後 `lastDownloaded` が動いても送信のせいか
    `lastmod` のせいか区別できない。#245 側で測りかたを差し替える
  - **降り口（10-01 の再計測で決める）**：09-17 の 13 件と 09-24 の 10 件、計 23 件を URL 検査 API で
    再計測し、**`unknown` と `Crawled - currently not indexed` がどちらも動かなければ、
    登録リクエストの 3 回目はやらない。** 以降はサイトマップ・送信系の手当てを止め、次のどれかに移る
    （**どれに移るかは運営者判断待ち**）：
    ① 品質判定側（B の 16 ページ `noindex`、「見切り」に書いた各ツールの本文を厚くする別仕様書）／
    ② 4 の Bing Webmaster Tools（GA4 の 90 日・`sessionSource` で最大の流入元：bing 240 セッション＝全体 約 672 の約 36%、検索エンジン経由〔bing 240・google 119・search.google.com 11〕に絞ると約 65%。#246 の実測）／③ 5 の `public` 昇格停止の最終判断。
    ここまでの実績：登録リクエストは 2 回（計 23 件）、Search Console の表示は 0 → 0、
    `Submitted and indexed` は 1 → 1、`Crawled - currently not indexed` は 30 → 36
- 2026-09-28：**週次の再計測（URL 検査 API、`scripts/gsc-canonical-audit.mjs`。セッション `session_01Bjfv5Ay9BkJVSJH766VddV`）**。
  **検査した URL の総数が変わっている**ので、09-16 と単純には比べられない：09-16 は 123 URL、09-28 は **113 URL**
  （#257 で用途別ルーレット・ガイドの 16 ページをサイトマップから外し、その後 `public` になったページが加わった）。

  | 状態 | 09-16（123 URL） | 09-28（113 URL） |
  |---|---|---|
  | Submitted and indexed | 1 | **1**（トップのみ） |
  | Crawled - currently not indexed | 30（09-25 の画面確認では 36） | **43**（tools 28・games 11・learn 2・about 1・privacy 1） |
  | URL is unknown to Google | 91 | **68**（learn 37・games 15・tools 16） |
  | Duplicate, Google chose different canonical | 1 | 1 |

  unknown は 23 件減ったが、その一部は #257 でサイトマップから外した 16 ページ（09-16 は unknown に数えていた）で、
  Google が発見して移した分は「クロール済み - 未登録」の増分（30 → 43 の 13 件）が上限。
  つまり **C（サイトマップ送信）で Google が URL を知って取りに来ても、載せない側に積み上がっている**。
  原因 1（サイト単位の品質判定）の見立てのまま。
  `Search Console の searchAnalytics`（08-29〜09-26）は **4 プロパティ合計で表示 1・クリック 0**。
  一方 GA4 の同期間は Organic Search 358（うち bing 319・google 25）で、**流入の実測値は Bing にしかない**。
  Bing Webmaster Tools の「初回計測」（09-25 の項）は画面作業のため今回も取れていない。
  API で毎週取る提案を [bing-search-performance-audit.md](./bing-search-performance-audit.md) に起票した。
  サイトマップ側：`/tools/sitemap.xml` の最終読み込みが 09-13 のまま（14 日超）。`/sitemap-home.xml`・`/learn/sitemap.xml` は 09-24
- 2026-09-25：**運営者作業 4（Bing Webmaster Tools）を完了。** `home/BingSiteAuth.xml`（#249）を
  v1.20.0 で本番に出し、`https://hasokon.com/BingSiteAuth.xml` が 200 を返すことを確認。
  運営者の承認のもと AI エージェントが Chrome で操作し、hasokon.com のダッシュボードが開ける
  （所有権の確認が通っている）ことを確かめたうえで、「サイトマップ」から
  `https://hasokon.com/sitemap.xml` を送信した（送信時点で登録サイトマップは 0 本、送信後は「Processing」）。
  検索パフォーマンスは「48 時間後に確認」の表示で、データはまだ無い。
  **初回計測は 09-28（月）の週次監査で一緒に取り、ここに残す**（検索パフォーマンス〔表示・
  クリック・着地ページ〕とサイトマップの「URLs discovered」）。48 時間の経過が 09-27〔日〕なので
  その翌日にあたる。**「09-27 以降」と開いたままにすると、画面作業なので誰も取りに行かない**
  （運営者作業 5 の「これが無いと停止が黙って続き、誰も解除の判断をしなくなる」と同じ）。
  比較の起点は**送信前の bing 240 セッション**（GA4 の 90 日・`sessionSource`。#246 の実測）。
  ただし**この送信は流入を増やすためではなく発見経路を通すためのもの**なので、
  セッションが増えなくても失敗ではない。IndexNow の受信状況は Bing Webmaster Tools の
  画面では確認できなかった（紹介ページのみ）
- 2026-09-25：**Search Console の画面を一通り確認**（運営者の承認のもと AI エージェントが Chrome で操作）。
  **登録リクエストは今回は出していない**（理由は 1 つ目）。
  - **09-17 に登録リクエストした URL は、同日（09-17）に Google がクロールしたうえで
    「クロール済み - インデックス未登録」になっている。** 「ページのインデックス登録」→
    「クロール済み - インデックス未登録」（30 件）の例に、`/tools/saitei-chingin/`・`tabako-zei-neage`・
    `yoikuhi-keisan`・`shuzei-kaisei`・`hankaku-zenkaku`・`hatarakizon`・`/tools/`・`/games/`・
    `/games/2048/`・`/learn/toshi/` が並び、前回のクロールはすべて 2026/09/17。
    **リクエストは効いていて Google は取りに来るが、取ったうえで載せない。** 原因 1（サイト単位の
    品質判定）をさらに強く裏づける。登録リクエストを増やしても「クロール済み - 未登録」が増えるだけなので、
    **3 回目は 10-01 の再計測を待たずに見送る**（上の「降り口」を前倒しで適用）
  - この 30 件の「修正を検証」は 08-27 に開始、**09-05 に「失敗しました」**。
    「検出 - インデックス未登録」（47 件、前回のクロールはすべて「該当なし」）の検証は 09-05 開始で「開始」のまま。
    **内容を変えないまま検証をやり直しても同じ結果になる**ので、再検証は B など中身を変えたあとに回す
  - サイトマップ：`/sitemap-home.xml` が 09-24 に読み直されて**検出 3**（`/about.html` 入り）、
    `/learn/sitemap.xml` は 09-24 に読まれて**検出 39**。C は効いている
  - **クロールの統計情報（90 日）**：リクエスト 964 件、200 が 96%、平均応答 272 ms、
    ホストの問題なし。目的別は「更新」95%・「検出」5%。**技術的なクロールの障害は無い**
  - **新しい発見：404 の中身（21 件）に、`/tools/`・`/games/` の抜けた URL がある。**
    `https://hasokon.com/yoikuhi-keisan/`・`/hatarakizon/`・`/shobyo-teate/`・`/kosodate-shienkin/`・
    `/bosai-bichiku-keisan/`・`/hebon-romaji/`・`/interval-timer/`・`/speed/` など、
    **08-11〜08-17 に集中**（ほかに `/games/favicon.ico`・`/tools/favicon.ico`）。
    旧サブドメインの 301 は正しく `/tools/…`・`/games/…` を指している（curl で確認）ので、
    これは **アドレス変更ツール（08-12）が「`tool.hasokon.com/X` → `hasokon.com/X`」と
    同じパスを推測した結果**と見るのが自然
  - **アドレス変更は 3 本とも「このサイトは現在移行中です」**（`tool.`・`game.`・`roulette.` → `hasokon.com`）。
    公式ヘルプ（[アドレス変更ツール](https://support.google.com/webmasters/answer/9370220)）は
    **「複数のサイトを 1 か所にまとめる移転は避ける。A・B・C をすべて D に移すと、混乱して
    トラフィックを失うことがある」**としており、hasokon.com はまさにこの形。
    申請は **180 日以内なら取り消せる**（08-12 申請なので 2027-02 上旬まで）。
    **取り消すかは運営者判断待ち**（301 はそのまま残すので、取り消しても転送は失われない。
    ただし旧 URL の評価の引き継ぎはすでに消えているので、取り消しで戻るものも期待しにくい）。
    原因 3 はこれで「単独では説明しきれない」から「**設定が公式の推奨から外れている**」に格上げ
- 2026-09-26：**B を実装。** 用途別ルーレット（`/tools/r/*` 10 本）と使い方の記事（`/tools/guide/*` 6 本）を
  `robots: { index: false, follow: true }` にし、`tools/app/sitemap.ts` から外した
  （`tools/lib/roulette/indexing.ts` の `THIN_PAGE_ROBOTS`、見張りは `tools/tests/thin-pages-noindex.test.ts`）。
  ページとルーレット本体からのリンクは残す。canonical は自己参照のまま。
  **本番に出るのは次の `v*` リリース**。本文を厚くする別仕様（「見切り」の切り替え先）と合わせて出したあと、
  Search Console で「クロール済み - インデックス未登録」の「修正を検証」をやり直す
- 2026-09-26：**アドレス変更（`tool.`・`game.`・`roulette.` → `hasokon.com`）は取り消さず、続ける**（運営者判断）。
  理由は「目先の利益より長期的な視点で」。3 本を 1 か所にまとめる形は公式ヘルプの推奨から外れるが、
  取り消しで戻るものは期待しにくく（旧 URL の評価はすでに消えている）、移転先が hasokon.com であることを
  Google に伝え続けるほうを採る。301 はそのまま。
  **09-25 の「取り消すかは運営者判断待ち」はこれで閉じる。** 申請は 2027-02 上旬に 180 日を迎え、
  **アドレス変更ツールによるシグナルの受け渡しはそこで終わる**
  （[アドレス変更ツール](https://support.google.com/webmasters/answer/9370220)）。
  ただし **301 自体はその後も評価を渡し続ける**ので、**301 は恒久的に残す（外さない）**。
  **この判断は見直さない**：180 日で自然に終わるので、取り消しは今後の選択肢に入れない。
  10-01 の再計測（上の「降り口」）で登録が動かなくても、移り先は品質判定側・Bing・`public` 停止の判断であって、
  アドレス変更の取り消しではない
- 2026-09-26：**v1.21.0 を本番リリース**（B の 16 本 noindex〔#257〕と本文の薄いツール 4 本〔#259〕を含む）。
  本番で `/tools/r/lunch/` の `noindex, follow` と、tools のサイトマップに `/r/`・`/guide/` が 0 件なことを確認。
  同日、Search Console の「クロール済み - インデックス未登録」（30 件）で**「新しい検証を開始」**
  （前回は 08-27 開始・09-05 不合格）。開始時点で保留 30・失敗 0。
  **結果は検証の画面と 10-01 の再計測で見る**

- 2026-10-01：**「降り口」の再計測（URL 検査 API・サイトマップ API・Search Analytics API。セッション `session_01CBTnoTTpMsUXsqGpqGYn7f`）。**
  09-17 の 13 件と 09-24 の 10 件、計 23 件を同じ API で引き直した。

  | 状態（`coverageState`） | 09-17 送信の 13 件（09-17 時点） | 09-24 送信の 10 件（09-24 時点） | **10-01（23 件）** |
  |---|---:|---:|---:|
  | Submitted and indexed | 0 | 0 | **0** |
  | Crawled - currently not indexed | 6 | 3 | **22** |
  | URL is unknown to Google（認識されていません） | 6 | 6 | **0** |
  | Discovered - currently not indexed | 0 | 1 | 0 |
  | Duplicate, Google chose different canonical | 1（`/tools/shobyo-teate/`） | 0 | 1（同じ） |

  - **「認識されていません」は全部「クロール済み - 未登録」に動いた。** 09-17 送信分の最終クロールは 2026-09-16（`/tools/hebon-romaji/` だけ 09-27）、
    09-24 送信分は 2026-09-24。**リクエストした当日に取りに来て、そのまま載せない**、という 09-25 の読みが 23 件全部で再現した。
    登録リクエストは「認識されていません → クロール済み」までは効くが、そこから先は 1 件も動かない
  - **降り口の判定**：「`unknown` と `Crawled - currently not indexed` がどちらも動かなければ 3 回目はやらない」の条件のうち、`unknown` は動いた
    （クロール済みに移った）が登録は 0 のまま。**動いた先が「クロール済み - 未登録」なので、3 回目をやっても同じ状態が増えるだけ**。
    降り口どおり、**登録リクエストの 3 回目はやらず、サイトマップ・送信系の手当てはここで止める**
  - **サイトマップ API**（`sitemaps.list`）：4 本とも `indexed: 0`（home 3・learn 39・games 26・tools 56 を送信済み）。
    `lastDownloaded` は home・learn が 09-24（手動送信の日）、**games 09-16・tools 09-13 で 2 週間以上読み直されていない**。
    `/sitemap.xml`（index）は 09-24 に読まれている。送信し直せば読み直しはされるが、上の結果からそれで登録が動く見込みは無い
  - **Search Analytics API**（09-01〜09-29）：表示 1（09-06・`/tools/privacy/`）・クリック 0。前回（09-28 の週次）から変化なし。
    GA4 の `sessionSource = google` は 28 日で 19 セッション（うち 12 が `/games/2048/`）
  - **同じ日の対照**：Bing は 28 日で 391 セッション、Yahoo! JAPAN 検索の AI 回答（`utm_source=openai`、OpenAI の Web 検索＝Bing のインデックス）が
    09-28〜30 の 3 日で 210 セッション（[yahoo-ai-search-referral.md](./yahoo-ai-search-referral.md)）。
    **Google に載っていなくても、Bing に載っていれば検索経由と AI 経由の両方から入ってくる**ことが数字で出た
  - **移り先の推奨（運営者判断待ち）**：**① 品質判定側**。順番は
    1. 09-26 に開始した「クロール済み - インデックス未登録」30 件の「修正を検証」の結果を待つ（目安 10-10 前後。**それまで新しい検証を始めない**。
       B〔16 ページ `noindex`〕と #259〔本文の薄い 4 本〕が v1.21.0 で本番に出た後の初めての判定）
    2. 本文を厚くする対象は、**Bing・Yahoo! AI で実際に人が来ている 5 ページ**から（28 日の着地順：`/tools/tabako-zei-neage/`・`/tools/saitei-chingin/`・
       `/tools/shuzei-kaisei/`・`/tools/yoikuhi-keisan/`・`/tools/nenrei-keisan/`）。需要が実証されているページを Google にも載せるのが先で、
       着地の無いページの本文を厚くしても測れない。別仕様書（「見切り」の切り替え先）はこの 5 本を対象に起こす
    3. ③（`public` 昇格の停止）は**採らない**ことを推奨する。上の対照のとおり、新しいページは Google 抜きでも Bing・Yahoo! AI 経由で
       読まれている（相続登記・育児時短・贈与税など 09-27 以降の `preview` は公開後に同じ経路で測れる）。止めるとその実測も止まる
    4. ②（Bing）は 09-25 に済み。Bing Webmaster Tools API の週次（[bing-search-performance-audit.md](./bing-search-performance-audit.md)）が
       運営者の API キー登録待ち（D）で、**ここが済むと「どの語で出ているか」が初めて見える**。① の 5 ページの選び直しにも使う
  - **次の再計測**：10-15（2 週間後）に同じ 23 件を URL 検査 API で。10-05・10-12 の週次（`gsc-canonical-audit.mjs`）はそのまま回す。
    「修正を検証」の結果が出たらこの「経過」に貼る
- 2026-10-04：**Search Console の画面と Google 検索を、まだ見ていない角度で確認**（運営者の依頼で AI エージェントが Chrome で操作。
  登録リクエスト・サイトマップ再送信は 10-01 の降り口どおり行っていない）。
  - **「修正を検証」（09-26 開始）は「開始」のまま。** 30 件の前回クロールはすべて 09-17 で、検証による取り直しはまだ来ていない。
    「ページのインデックス登録」レポート自体の最終更新日が **2026/09/21** で 2 週間止まっている
  - **URL 検査のライブテスト（`/tools/saitei-chingin/`）は「URL は Google に登録できます」。** スマホの Googlebot で描画した
    スクリーンショットに見出し・説明文・計算機まで出ている。読み込めなかったリソースは 14 件中 1 件で、AdSense の同意管理
    （`fundingchoicesmessages.google.com`）のみ。**取れない・描画できない、ではないことを改めて確認**
  - **同じ URL の「参照元サイトマップ」「参照元ページ」がどちらも「検出されませんでした」。** tools のサイトマップにも `/tools/` にも
    載っているのに、Google はこの URL を何かから辿ったものとして記録していない
  - **リンク レポート：hasokon.com は外部リンク 0・内部リンク 0。** 旧 `tool.`・`game.`・`roulette.` のプロパティも 3 本とも外部 0・内部 0。
    **このサイトは統合前を含めて、外部から 1 本もリンクされていない**（Google の記録上）。
    新しいドメインで被リンクが無く、100 ページ超を一度に出した、という形は「クロールはするが登録しない」の典型で、
    Bing では登録されている（09-25 の URL 検査で主要ページは登録済み）こととも矛盾しない。
    **見立て（未確定）：原因 1 の中身は、少なくとも一部は「外部からの評価がゼロ」。** Google の記録から読み取った推測で、確定ではない。
    **確かめ方**：下の ①② を実施したあと、リンク レポートに外部リンクが現れ、かつ 10-15 の再計測（23 件）で登録が動けば当たりに近い。
    外部リンクが現れても登録が動かなければ、この見立ては外れ（または不十分）として原因を見直す。10-15 の再計測と並べて見る項目にする
  - **「内部リンク 0」「参照元ページ：検出されませんでした」の読み方（注記）**：リンク レポートは、Google が登録した
    （またはリンクの集計に採用した）ページをもとに数えるものと理解している。登録が `site:` で 2 件しかない今は、
    内部リンク 0 も参照元ページ未検出も**「登録されていないことの結果」として説明がつき、サイトの内部リンク構造に欠陥がある証拠ではない**。
    **内部リンクの改修（パンくず・関連リンク・一覧の作り直し）は次の手に入れない。** 登録が動き出してからレポートを見直す
    （「ページを増やして厚みを出す」をやらないのと同じく、場当たりの改修を呼び込まないため）
  - **`site:hasokon.com` は 2 件**（トップと旧 `/tools/privacy/`）。`site:ke-iwata.github.io` は 0 件
  - **運営者が持っている入口で、hasokon.com を指していないもの**：App Store の 3 アプリ（将棋・リバーシ・チェス・五目並べ／Block POP!／
    Sift）の「デベロッパの Web サイト」（iTunes Lookup API の `sellerUrl`）がすべて `https://ke-iwata.github.io/`（Google に 0 件）。
    GitHub のプロフィールのウェブサイト欄も空。リポジトリ `hasokon-home` の homepage は `https://hasokon.com/`
  - **次の手（運営者の作業。いずれもコード変更なし）**：
    ① App Store Connect で 3 アプリの URL を `https://hasokon.com/` に。iTunes Lookup の `sellerUrl` が App Store Connect の
    どの欄（マーケティング URL／サポート URL など）に当たるか、次のバージョンを出さずに変えられる欄かは、**実作業のときに確かめる**／
    ② GitHub プロフィールのウェブサイト欄に `https://hasokon.com/`／
    ③ 実際に使われているツール（最低賃金・たばこ税・酒税・養育費）を、時期に合わせて SNS・はてなブックマーク・技術記事
    （個人開発の紹介）で紹介する。SNS・はてなブックマークのリンクはほぼ `nofollow` / `ugc` なので、**狙いは「リンクの評価」ではなく
    「人が来て、そこから自然なリンクが生まれること」**。
    **被リンクを買う・相互リンク集に登録する・複数アカウントや自作自演で大量にブックマークする、はしない**
    （Google のスパムポリシーの「リンクスパム」に当たり、はてなの規約にも反する）。
    **①②を実施したら、その日付をこの「経過」に追記する**（効果の時期を 10-15 以降の再計測と突き合わせるため）
- 2026-10-09：**運営者の判断で、登録リクエストの 3 回目を実施**（10-01 の降り口では「3 回目はやらない」としていたが、
  運営者が実施を指示。AI エージェントが Chrome で操作）。対象は GA4 の直近 28 日（09-11〜10-08）の着地セッションが多い順。
  **19 件を送信、20 件目（`/games/mahjong-solitaire/`）で「1 日の割り当て量を超えています」**。送信時の状態：

  | URL（28 日の着地セッション） | 状態 | メモ |
  |---|---|---|
  | `/tools/tabako-zei-neage/`（314） | クロール済み - 未登録 | |
  | `/tools/shuzei-kaisei/`（164） | クロール済み - 未登録 | |
  | `/tools/saitei-chingin/`（82） | クロール済み - 未登録 | サイトマップ欄「一時的な処理エラー」 |
  | `/tools/nenrei-keisan/`（75） | クロール済み - 未登録 | 前回クロール 09-24、参照元 `/tools/` |
  | `/tools/yoikuhi-keisan/`（73） | クロール済み - 未登録 | |
  | `/games/daifugo/`（31） | 認識されていません | |
  | `/tools/furusato-nozei/`（31） | クロール済み - 未登録 | 前回クロール 09-24 |
  | `/tools/kogaku-ryoyohi/`（30） | クロール済み - 未登録 | |
  | `/tools/hankaku-zenkaku/`（14） | クロール済み - 未登録 | 参照元 `tool.hasokon.com/sitemap.xml`（旧サイトマップ。301 で `/tools/sitemap.xml` へ転送されているので問題なし） |
  | `/tools/interval-timer/`（14） | クロール済み - 未登録 | |
  | `/tools/hatarakizon/`（13） | クロール済み - 未登録 | |
  | `/tools/nenshu-kabe/`（8） | クロール済み - 未登録 | |
  | `/tools/kosodate-shienkin/`（7） | クロール済み - 未登録 | **前回クロール 08-16**（#259 で本文を厚くする前の版） |
  | `/tools/shobyo-teate/`（別枠） | 重複・Google が別の正規 URL を選択 | 旧 `tool.` の URL が正規のまま（D）。着地セッションの順ではなく、09-26 に本文を厚くした 4 本（#259）の 1 本として別枠で足した |
  | `/tools/warikan/`（別枠） | クロール済み - 未登録 | **09-04 時点では登録済みだった 8 件の 1 つ。登録から落ちた**。前回クロール 08-17。傷病手当金と同じく #259 の 1 本として別枠で足した |
  | `/games/`（8） | クロール済み - 未登録 | |
  | `/tools/qr-code/`（7） | 認識されていません | |
  | `/games/hanafuda-koikoi/`（6） | クロール済み - 未登録 | |
  | `/games/freecell/`（5） | 認識されていません | |

  `/`（37）は登録済みなので対象外。**10-15 の再計測でこの 19 件も一緒に見る**（09-17・09-24 と同じく、
  クロール済み止まりなら「リクエストでは登録は動かない」が 3 回続いたことになる）
  **10-15 の判定の注意**：
  - 10-01 以降、① 品質判定側（#257・#259 の本番反映と「修正を検証」）と被リンクの手当て（10-04 の ①②、実施したら日付を追記）が
    走っている最中に 3 回目のリクエストを入れたので、**10-15 に登録が動いても、3 回目のリクエストの影響を除いて判断できない**
  - 判定のときは、**「今回リクエストした 19 件」と「リクエストしていない残り」（10-01 の 23 件のうち今回外れたもの、
    「修正を検証」中の 30 件のうち今回外れたもの等）を分けて見る**。リクエストしていない側が動けば、①・被リンク側の効果と読みやすい
  - **`/tools/warikan/` が登録から落ちた**のは、「登録が増えない」とは別の、品質判定側の見立て（①）を補強するシグナル。
    10-15 にこのページが戻るか・ほかの登録済み（09-04 時点の 8 件）も落ちていないかを判定材料に加える
- 2026-10-15：**Search Console の画面で現状を確認**（AI エージェントが Chrome で。URL 検査 API による 23 件の再計測は別途）。
  - **09-26 開始の「修正を検証」（クロール済み - 未登録 30 件）は 2026-10-10 に「失敗しました」。** B（16 本 `noindex`）と
    本文の薄い 4 本（#259）が v1.21.0 で本番に出たあとの初めての判定で、通らなかった
  - **10-09 にリクエストした 19 件は、同日 10-09 にクロールされたうえで「クロール済み - インデックス未登録」に入った**
    （例：`/games/mahjong-solitaire/`・`hanafuda-koikoi`・`/tools/qr-code/`・`/games/`・`kosodate-shienkin`・`hatarakizon`・
    `interval-timer`・`nenshu-kabe`・`hankaku-zenkaku`・`kogaku-ryoyohi` の前回クロールがすべて 2026/10/09）。
    「認識されていません」だった大富豪・QR コード・フリーセルも含めて、**リクエストした当日に取りに来て載せない**が 3 回目も再現した
  - 「ページのインデックス登録」：登録済み **7**（09-21 時点の 8 から 1 減）・未登録 120
    （クロール済み - 未登録 **41**・検出 - 未登録 77・リダイレクト 1・重複 1）
  - **10-09 の項で「10-15 の判定に加える」と決めていた項目への答え**：
    - **減った 1 件は `/tools/privacy/`。** 登録済み 7 件は `/`・`/tools/koko-jugyoryo/`・`/games/block-puzzle/`・`/tools/warikan/`・
      `/tools/hebon-romaji/`・`/tools/group/`・`/games/solitaire/`（09-04 の 8 件から `/tools/privacy/` だけが抜けた）。
      プライバシーポリシーを `/privacy.html` に 1 枚化して転送にした結果（「ページにリダイレクトがあります」1 件）で、**品質判定で落ちたものではない**
    - **`/tools/warikan/` は未確定。** このレポートでは登録済みのまま（前回クロール 08-16）だが、10-09 の URL 検査では
      「クロール済み - インデックス未登録」（前回クロール 08-17）だった。レポートは集計が遅れて出るので、10-09 の項の
      「登録から落ちた」は**レポートでは確かめられていない**。URL 検査 API の再計測で確かめる
  - **リンク レポート：外部リンク 0 → 1（`github.com` → `https://hasokon.com/`、リンク元テキスト「hasokon com」）、内部リンク 0 → 8**
    （いずれも `/` へ）。② の GitHub プロフィールが、Google に記録された最初の外部リンクになった（`nofollow me` だが集計には載る）
  - **URL 検査 API による 23 件の再計測は、今のところ実行できない。** 10-15 に `gsc-audit.yml` を手動で起動したところ、
    **Secret `GOOGLE_SERVICE_ACCOUNT_JSON` が未設定で計測を飛ばしていた**（警告のみで成功扱い）。**週次の自動監査も、これまで実際には
    計測していない**（Bing 用の `BING_WEBMASTER_API_KEY` も未設定）。
    **担当と期日**：運営者が `GOOGLE_SERVICE_ACCOUNT_JSON` を repo の Secret に登録する（または手元の鍵で
    `node scripts/gsc-canonical-audit.mjs --out …` を実行する）。**期日 10-22**。実行したら、23 件（09-17・09-24）と
    10-09 の 19 件・`/tools/warikan/` の状態と、リンク レポートの外部リンクの数をあわせてこの「経過」に追記する
  - 検索パフォーマンス（直近 28 日、09-14〜10-11）：表示 **4**・クリック **0**
  - **② GitHub プロフィールのウェブサイト欄に `https://hasokon.com` を設定（運営者、2026-10-15）。**
    リンクは `rel="nofollow me"` なので評価の受け渡しはほぼ無く、発見経路と本人の印としての意味。① App Store の 3 アプリは未実施
  - **判断（運営者と相談のうえの推奨）**：登録リクエストは 3 回とも同じ結果で、これ以上続けない。ドメインの変更はしない
    （評価ゼロからの再出発で今と同じ状態になり、2 回目の移転は不利、Bing・Yahoo! AI 経由の流入〔直近 28 日で 576・272 セッション〕も失う）。
    Google は「被リンクの手当て（① App Store）を進めながら待つ」に絞り、流入の柱の Bing・AI 経由に力を回す。
    数字の出どころ：GA4 の探索（`sessionSource / sessionMedium` × ランディングページ、09-11〜10-08 の 28 日）で
    **`bing / organic` 576・`openai / organic`（Yahoo! JAPAN 検索の AI 回答）272**（10-01 の項の Bing 391 は 09-01〜09-28 の 28 日）。
    ③ の SNS・はてなブックマークでの紹介は**続ける（運営者の任意）**。時期ものの改正（10 月の最低賃金・酒税・たばこ税、11 月の年末調整）に合わせる。
    「Bing・AI 経由に力を回す」の行き先は [bing-search-performance-audit.md](./bing-search-performance-audit.md)（Bing の検索語の週次。
    運営者の API キー登録待ち）と [yahoo-ai-search-referral.md](./yahoo-ai-search-referral.md)。ここに書いていない手当てを場当たりに足さない

- 2026-11-09：**URL 検査 API による再計測（`node scripts/gsc-canonical-audit.mjs`、サイトマップの全 145 件。定期の企画ルーティン、
  セッション `session_012RoU2FAqyFSm4FzAWwQuKu`。手元の環境変数の鍵で実行）**。10-15 の項で「期日 10-22」とした再計測の代わり。
  - **件数（coverageState）**：登録済み（Submitted and indexed）**1**（`/` だけ）・クロール済み - 未登録 **46**・
    URL is unknown to Google **97**・重複（Google が別の正規 URL を選択）**1**
  - **10-15 のレポートで登録済みだった 7 件のうち 6 件が「クロール済み - 未登録」に落ちた**：`/tools/koko-jugyoryo/`・
    `/games/block-puzzle/`・`/tools/warikan/`・`/tools/hebon-romaji/`・`/tools/group/`・`/games/solitaire/`。
    残っているのは `/`（最終クロール 11-03）だけ。10-15 の項で「未確定」とした `/tools/warikan/` は、API でも未登録（最終クロール 10-13）
  - **Googlebot が `/` 以外を取りに来ていない。** 145 件の最終クロールの最新は `/` の 11-03、その前は `/tools/warikan/` の 10-13、
    残りは 10-08 以前（「クロール済み - 未登録」46 件の最終クロールは 8 月 14・9 月 14・10 月 18 件）。
    登録リクエスト 3 回目（10-09）で取りに来た 19 件のあと、**27 日間、新しいクロールが 1 件も無い**
  - **「URL is unknown to Google」97 件**：10-01 の 23 件の計測では「認識されていません」が全部「クロール済み - 未登録」に動いていたが、
    今回 `/tools/password/`・`/games/reversi/`・`/games/freecell/` など **Bing で流入のあるページを含む 97 件が「不明」**として返った
    （learn の 37 章はすべてここ）。10-15 のレポートの「検出 - 未登録 77」とも数が合わない。API とレポートの差か、Google 側で発見の記録が
    落ちたのかは、この計測だけでは切り分けられない。**次回はレポート画面の「検出 - 未登録」の件数と並べて見る**
  - **旧サブドメインを正規 URL に選ばれたままの 1 件**：`/tools/shobyo-teate/` → `https://tool.hasokon.com/shobyo-teate/`
    （最終クロール 10-08）。`https://tool.hasokon.com/shobyo-teate/` は今日も 301 で `https://hasokon.com/tools/shobyo-teate/` へ転送しており、
    **サイト側の不備ではない**（次のクロールで直る見込み。手を入れない）
  - **サイトマップ（Sitemaps API）**：`/tools/sitemap.xml` は 11-06・`/sitemap-home.xml` は 10-31 に読まれているが、
    **`/games/sitemap.xml` は 10-14・`/learn/sitemap.xml` は 10-21 から読まれていない**（14 日超）。
    スクリプトは各サイトマップに「登録 0」と出すが、**Sitemaps API の `contents[].indexed` は Google のリファレンスで廃止済み
    （"Deprecated; do not use"）で値が入らないため、この 0 は「インデックスされていない」の意味にならない**。登録の数は URL 検査の件数で見る
  - **検索パフォーマンス（Search Analytics API、10-11〜11-07 の 28 日）**：表示 **5**・クリック **0**（`/` の表示 5。
    クエリは「高年齢求職者給付金計算ツール」の 1 件だけ、掲載順位 30）
  - **流入の柱は変わらず Bing と AI**（GA4、10-12〜11-08 の 28 日）：bing 900・openai（Yahoo! の AI 検索）157・chatgpt.com 50・
    google はほぼ 0。10-15 の判断（Google は待つ・Bing と AI に力を回す）を変える材料はない
  - **週次の自動監査は、まだ一度も計測していない。** `gsc-audit.yml` の直近 3 回（10-19・10-26・11-02）はすべて「成功」だが、
    ログは `Secret GOOGLE_SERVICE_ACCOUNT_JSON が未設定なので計測を飛ばしました` の警告だけ。**「成功」の表示で、計測していないことが
    見えなくなっている**（10-15 の項の指摘がそのまま続いている）
  - **運営者にお願いしたいこと（提案。このPRでは何も変えない）**：
    1. **`GOOGLE_SERVICE_ACCOUNT_JSON` を hasokon-home の Actions の Secret に登録する**（Settings → Secrets and variables → Actions。
       値は今回の計測に使えた鍵と同じもの。**この鍵で URL 検査 API・Search Analytics API・GA4 Data API が通ることは 11-09 に確認済み**）。
       登録した週の月曜の実行から、145 件の計測が週次で残る。
       **鍵の権限は読み取りだけにする**：Search Console ではサービスアカウントを「制限付き」ユーザー、GA4 では「閲覧者」にする
       （Actions に置いた鍵が漏れても、プロパティの設定やユーザーを変えられないように）
    2. **Search Console の画面で `/games/sitemap.xml`・`/learn/sitemap.xml` を個別に再送信する**（09-24 に `/learn/sitemap.xml` を
       送信して即日読まれた実績がある。送信するだけで戻せる）
    3. 2 の 1 週間後に、レポート画面の「検出 - 未登録」と API の「unknown」の件数を並べて記録する（上の 97 件の切り分け）
  - **実装側への提案（別 PR。`feat:` で）**：`gsc-audit.yml` は Secret 未設定のとき**警告で成功にせず、ジョブを失敗させる**
    （または週 1 回の Issue を立てる）。いまの作りでは 4 週続けて「成功」と表示され、運営者からは計測が回っているように見える。
    ただし、運営者が 1 の登録を当面しないと決めた場合は、失敗の赤が毎週並ぶだけになるので、**1 の判断のあと**に決める
  - **判定**：登録は 10-15 の 7 → 11-09 の 1 で、**「待つ」のあいだに後退した**。クロールそのものが止まっているので、
    ページ側（本文の厚み・内部リンク）の手当てで今すぐ戻る見込みは薄い。10-15 の判断（ドメインは変えない・登録リクエストはやらない・
    被リンクの手当てと Bing・AI）を維持し、**計測だけは週次で回す**（上の 1）。次の見直しは 1 の登録から 4 週後。
    **1 が未登録のままなら、2026-11-30 に定期の企画ルーティンが手元の鍵で再計測し、その結果で見直す**（状態行と同じ期日）
- 2026-12-15：**11-30 の代わりの再計測（URL 検査 API・Sitemaps API・Search Analytics API・GA4 Data API。サイトマップの全 150 件。
  セッション `session_012RoU2FAqyFSm4FzAWwQuKu`、手元の環境変数の鍵で実行）**。
  - **期日から 15 日遅れた。** 11-30 の再計測は、起票セッションの中だけで動く予約で回すつもりだったが、セッションが閉じて予約ごと消えていた。
    **セッションの中の予約は期日の担保にならない**ので、次の期日（下）は定期の企画ルーティン本体の仕事として書く
  - **件数（coverageState）**：登録済み **1**（`/` だけ）・クロール済み - 未登録 **46**・URL is unknown to Google **102**・重複 **1**。
    11-09（145 件）から**増えた 5 件はすべて「unknown」**（`/tools/gensen-choshuhyo/`・`/tools/yukyu-fuyo/`・`/tools/shokyaku-shisanzei/`・
    `/tools/mochu-kibiki/`・`/tools/ryori-keiryo/`）で、ほかの 145 件は状態も最終クロールも 11-09 と同じ
  - **クロールが完全に止まった。** 150 件の最終クロールの最新は `/` の **11-03**（11-09 と同じ）。`/` 以外は 10-13 の `/tools/warikan/` が最後で、
    **63 日間、Googlebot はどのページも取りに来ていない**（`/` も 6 週間取りに来ていない）
  - **サイトマップは読まれているのに、ページを取りに来ない。** Sitemaps API の最終読み込みは `/sitemap-home.xml` 12-05・`/tools/sitemap.xml` 12-04・
    `/sitemap.xml` 11-30・`/learn/sitemap.xml` 11-19・`/games/sitemap.xml` 11-15（後ろの 3 本は 14 日超）。11-09 の項の運営者作業 2（games・learn の再送信）は
    実施の記録が無い。読まれた後もページのクロールが 1 件も起きていないので、**再送信だけで戻る見込みは 11-09 より下がった**
  - 旧サブドメインを正規 URL に選ばれたままの `/tools/shobyo-teate/` も、最終クロール 10-08 のまま（直らないのはクロールが来ないため。サイト側の不備ではない）
  - **検索パフォーマンス（Search Analytics API、11-14〜12-11 の 28 日）**：表示 **8**・クリック 0（すべて `/`、平均掲載順位 34.8）
  - **流入（GA4、11-17〜12-14 の 28 日）**：bing **1,067**・direct 74・chatgpt.com 73・openai（Yahoo! の AI 検索）31・duckduckgo 20・google はほぼ 0。
    Bing は 11-09 の 28 日（900）から 2 割増え、**流入はほぼ Bing だけで支えている**。10-15 の判断（Google は待つ・Bing と AI に力を回す）は、数字の上では今も正しい
  - **Secret は未登録のまま**：`gsc-audit.yml` の 11-23・11-30・12-07・12-14 の実行もすべて「成功」だが、ログは `Secret GOOGLE_SERVICE_ACCOUNT_JSON が未設定なので計測を飛ばしました`
  - **判定**：11-09 からの 5 週間で、登録・クロールとも**ゼロのまま動いていない**。「待つ」は数字を悪くはしていないが、良くもしていない。
    方針は変えない（ドメインは変えない・登録リクエストはやらない）。運営者にお願いしたいことは 11-09 の項の 1・2 のまま
    （1. Secret の登録〔読み取りだけの権限で〕、2. games・learn のサイトマップの再送信）
  - **次の計測の期日：2027-01-11（月）。** Secret が登録されていれば同じ週の `gsc-audit.yml` の結果をここに写す。未登録のままなら、
    **その日に走る定期の企画ルーティンが**手元の鍵で `node scripts/gsc-canonical-audit.mjs` を回して、この「経過」に追記する。
    見るのは「最終クロールの最新が 11-03 より後になったか」の 1 点（登録の数より先に、クロールが戻るかどうか）
