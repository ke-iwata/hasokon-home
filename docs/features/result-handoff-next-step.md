# 計算結果の直下に「この条件で次を計算する」— 着地の上位5本（養育費・住民税非課税・年金の源泉徴収・子ども・子育て支援金・ふるさと納税）が「1ページ見て帰る」（1セッションあたり 1.08〜1.27 ページ）。関連ツールはページの 80% の深さ（FAQ の後ろ）にあって、公開後10日で押されたのは9回。結果のすぐ下に次の1〜2本を、**入れた年収・年金額などを引き継いだリンク**で置き、`related_click` の `link_source: 'handoff'` で測る

**状態**：実装済み・本番未反映（2026-12-23 実装 PR。次の `v*` リリースで本番へ）。提案（2026-12-23 起票。セッション `session_012RoU2FJycXXUKjNNJpVh8r`。定期の企画ルーティン。このPRは仕様書だけで、実装コードは含まない）。2026-12-23 の企画レビュー（#658 のコメント。レビュアー `session_012RoU2JZQsNnv33ooPzrqer`）の必須2点と推奨2点を反映：年収・年金額のクエリを GA4 の `page_location` から外すことを確定（対応表から `PRIVATE_QUERY_PARAMS` を作る・`juminzei-keisan` も同じ扱い）／`NextStep` は `Calculator` の中で広告より上、24px 以上の余白と見出し・スマホは縦1列／養育費は義務者と名指しし事業所得ではカードを出さない／関数名を `parseHandoffQuery` と重ねない
**いつ `public` にするか**：フラグの対象外（公開中のページへの追加）。**確定申告の山（2/16〜）の前、2027-02-10 までに本番へ**
**優先度：高。** 新しい入口を増やすより先に、すでに来ている客（Bing 経由の 1,100 セッション／28日）の2ページ目を作るほうが効く
**対象**：`tools/`（`tools/app/NextStep.tsx`（新規）・`tools/lib/handoff.ts`（新規。クエリの名前と読み書きの部品）・送る側5本の `Calculator.tsx`・受ける側の `Calculator.tsx`・`tools/lib/analytics.ts` の `RelatedClickParams['link_source']` に `'handoff'` を足す・`tools/tests/handoff.test.ts`（新規））。games は対象外（1セッション 2.2〜4.0 ページで回遊はできている）
**起票**：2026-12-23
**関連**：[related-tools-topical.md](./related-tools-topical.md)（ページ下部の関連ツールと `related_click`。本提案はそれを置き換えず、結果の直下に足す）・[tool-use-coverage.md](./tool-use-coverage.md)（イベントの命名）・[shussan-yoteibi-keisan.md](./shussan-yoteibi-keisan.md)（`?due=&babies=` の引き継ぎの先例）・[juminzei-hikazei-hantei.md](./juminzei-hikazei-hantei.md)（`juminzei-keisan` への `?nendo=&salary=&pension=&over65=` の先例）・同日起票の国保料 計算機の提案（#657 の `kokuho-hokenryo-keisan.md`。公開後に引き継ぎ先に加える。マージ後にリンクにする）・[measurement-hygiene.md](./measurement-hygiene.md)

---

## 背景と根拠

### 計測値（GA4 Data API・プロパティ 548154955、2026-12-23 取得。直近 28 日＝11-25〜12-22）

| 着地 | セッション | 1セッションあたりのページ数 | エンゲージメント率 |
|---|---:|---:|---:|
| /tools/yoikuhi-keisan | 176 | 1.21 | 78% |
| /tools/juminzei-hikazei | 165 | 1.10 | 82% |
| /tools/nenkin-gensen | 137 | 1.27 | 93% |
| /tools/kosodate-shienkin | 126 | 1.08 | 87% |
| /tools/furusato-nozei | 78 | 1.17 | 77% |
| （比較）/games/reversi・yacht・block-puzzle | 58・49・35 | 2.72・4.02・2.71 | 83%前後 |

- サイト全体：セッション 1,295・ページビュー 1,860（**1.44 ページ／セッション**）
- **`related_click` は 28 日で 9 回**（nenkin-gensen 3・juminzei-hikazei 2・kosodate-shienkin 2・tabako-zei-neage 1・zaishoku-rorei-nenkin 1）。関連ツールの本番公開は v1.33.0（2026-12-12）なので**実質10日で9回**。上位5本の着地 682 セッションに対して約 1%
- `scroll`（90% 到達）は 28 日で 205 回／ページビュー 1,860（約 11%）
- **ツールの客は計算はしている**（`tool_use` 7,643 回・エンゲージメント率 77〜93%）。結果を見た後に次へ行く導線が無い、というのが数字の読み

### いまのページの作り（本番、1366×768、2026-12-23 に Playwright で計測）

| ページ | ページの高さ | 「あわせて確認したいツール」の位置 | 位置の割合 |
|---|---:|---:|---:|
| yoikuhi-keisan | 6,914px | 5,598px | 81% |
| juminzei-hikazei | 6,027px | 4,709px | 78% |
| nenkin-gensen | 5,145px | 3,870px | 75% |
| kosodate-shienkin | 5,906px | 4,727px | 80% |
| furusato-nozei | 8,796px | 7,431px | 84% |

- 関連ツールは**解説と FAQ の後ろ**にあり、結果（1画面目〜2画面目）から 4〜9 画面ぶん下。結果を見た客がそこまで読む割合は `scroll` の 11% が上限
- 本文の中にツールへのリンクは数本あるが（juminzei-hikazei の「高額療養費」「高校授業料」など）、**入れた数字は引き継がれない**ので、先のページでもう一度年収を入れ直すことになる
- 引き継ぎは**ペアごとの個別実装として3組だけある**：出産予定日→出産手当金・国民年金の育児免除（`?due=&babies=`）、生命保険料控除→年末調整（`?life=`）、住民税非課税→住民税計算（`?nendo=&salary=&pension=&over65=`）。名前も読み方もばらばらで、**共通の部品が無い**

## 作るもの

### 1. 結果の直下の「この条件で次を計算する」（`tools/app/NextStep.tsx`）

- 結果のブロックのすぐ下に、**1〜2本だけ**のカードを置く（3本以上にしない。下部の関連ツールとの役割を分け、迷わせない）
- **置き場所は `Calculator` の中、結果ブロックの直後**（ページの `<AdUnit position="below-tool" />` より上で、結果と一体に見える位置）。送る側はどれも `page.tsx` で `<Calculator />` の直後に広告がある（例：`app/yoikuhi-keisan/page.tsx` の 109〜111 行）ので、**カードと広告が隣り合わないようにする**（AdSense の「広告とコンテンツを見分けにくい配置」「誤クリックを誘う配置」を避ける）：
  - `NextStep` は**見出しつき**（例：「この条件で次を計算する」）にし、見た目は既存の `RelatedTools` のカードと同じ系統にする（広告に見える色・枠・「PR」風の帯にしない）
  - `NextStep` の下端と広告のあいだに **24px 以上の余白**を取る（`NextStep` の `margin-bottom` で持ち、広告側の余白に頼らない）
  - スマホ（幅 375px）ではカードを**縦に1列**にし、タップ領域は **44px 以上**
- カードの文言は**誰の数字かを名指しする**。とくに養育費は受け取る側（権利者）が見ていることも多いので、「**義務者（支払う側）の年収 600 万円で手取りを見る**」のように書く
- カードの文言は「**この年収で手取りを見る →**」のように**引き継ぐ数字を名指しする**（例：「年収 600 万円で手取りを見る」）。数字は表示だけで、HTML への差し込みは React のテキストとして行う
- 結果がまだ出ていない（入力前・入力エラー）ときは出さない
- 下部の `RelatedTools` はそのまま（引き継ぎ先と同じツールが下部にも並んでよい。消すとクロールの入口が減る）

### 2. 引き継ぎの対応表（第1陣。送る側5本×1〜2本）

| 送る側（着地の上位） | 引き継ぐ値 | 次のツール | 受け側の変更 |
|---|---|---|---|
| yoikuhi-keisan | 義務者の年収（**給与のときだけ**。事業所得のときは `tedori-keisan` が給与前提なので**カードを出さない**） | `tedori-keisan`（義務者の手取り） | `?salary=` を読む（新規） |
| juminzei-hikazei | 年度・給与収入・年金収入・65歳以上 | `nenkin-shien-kyufukin`（年金のみの人）／`juminzei-keisan`（公開後） | 前者は `?pension=&over65=` を読む（新規）。後者は既存の `parseQuery()` |
| nenkin-gensen | 年金の年額・65歳以上 | `juminzei-hikazei`（年金の住民税非課税） | `?pension=&over65=` を読む（新規） |
| kosodate-shienkin | 年収（給与） | `tedori-keisan`・`furusato-nozei` | 両方とも `?salary=` を読む（新規） |
| furusato-nozei | 給与収入・家族構成 | `tedori-keisan`・`nenshu-kabe` | `?salary=` を読む（新規） |

- **対応表は `tools/lib/handoff.ts` に1か所で持つ**（送る側の slug → 次のツールと渡すキー）。受け側が `public` でないものは出さない（`publicTools` を通す。`juminzei-keisan` は公開した日から出る）
- 実装 PR で各ツールの入力の名前と単位（円か万円か）を確かめ、**合わない組は外す**（無理に引き継がない）

### 3. クエリの名前と読み方（`tools/lib/handoff.ts`）

- 共通の名前：`salary`（給与収入・円）・`pension`（公的年金等の収入・円）・`income`（給与以外の所得・円）・`over65`（`1`/`0`）・`nendo`（`R8`/`R9`）。**単位は円に統一**（画面が万円のツールは受け側で換算）
- 読み方は既存の `juminzei-keisan` の `parseQuery()` と同じ規則：`Number.isFinite`、0 以上 1 億円以下、整数に切り捨て。**読めない値は黙って捨て、既定値のまま動く**
- 受け側は `useSearchParams` を使わず、**マウント後に `window.location.search` を読む**（静的エクスポートで CSR 化を招かないため。`shussan-teate`・`nenmatsu-chosei` と同じ）
- 既存の3組（`?due=`・`?life=`・`juminzei-keisan`）は**この提案では書き換えない**。名前が衝突しないことだけテストで確かめる
- **関数名は既存と重ねない**：`lib/shussan-yoteibi.ts` に `parseHandoffQuery()` があるので、新しい `lib/handoff.ts` は `parseNextStepQuery()`・`buildNextStepQuery()` のような別の名前にする
- **canonical はクエリ無しのまま**（既存の self-canonical の約束のとおり）。引き継ぎリンクには `rel="nofollow"` を付けない（同一サイト内で、canonical が正規化する）

### 4. 計測

- 既存の `related_click` に `link_source: 'handoff'` を足して送る（`from_tool`・`to_tool` はそのまま。**GA4 のカスタムディメンションを増やさない**）。入力値・計算結果は送らない（`relatedClickParams()` の約束のまま）
- 受け側では、引き継いだ値で開いたことを `tool_use` の `action: 'handoff_open'` で1回だけ送る（引き継ぎが受け側で使われたかを見るため）
- **年収・年金額のクエリは GA4 に送らない（確定）。** `tools/lib/analytics.ts` の既存の仕組み（`PRIVATE_QUERY_PARAMS`・`pageLocationForAnalytics()`。いまは subnet の `q` だけ）に、**受け側のパスごとに `salary`・`pension`・`income`・`over65`・`nendo` を外す**行を足す
  - 対象のパス：`tedori-keisan`・`furusato-nozei`・`nenshu-kabe`・`juminzei-hikazei`・`nenkin-shien-kyufukin`。それぞれ**末尾スラッシュあり・なし・`/index.html` の3通り**
  - 手で並べず、**`handoff.ts` の対応表（受け側の slug と受け取るキー）から `PRIVATE_QUERY_PARAMS` の行を作る**（対応表に1行足せば計測からも自動で外れ、ずれない）
  - **既存の `juminzei-keisan` の `?salary=&pension=&over65=&nendo=` も同じ扱いにする**（引き継ぎそのものは書き換えず、計測から外す行だけ足す。個人の収入を計測に載せる理由が無いのは同じ）
  - 個人の収入は匿名でも計測に載せる必要のない値なので、「必要なら」の保留はしない

### 作らないもの

- 結果を URL に全部載せる「共有リンク」（入力の全項目の永続化は別の話。ここは次のツールに要る数字だけ）
- 引き継ぎ先を3本以上並べる・ポップアップ・スクロール追従の帯（広告と紛れる・CLS の原因になる）
- games への展開（回遊はすでに 2〜4 ページ）

## 受け入れ条件・テスト（`tools/tests/handoff.test.ts`）

1. 対応表の全組で、送る側が作るクエリを受け側の読み込みが**同じ値に戻す**（往復のテスト。円と万円の換算を含む）
2. 不正な値（`salary=abc`・`-1`・`1e12`・`Infinity`・空）は捨てられ、受け側は既定値で動く
3. 対応表の次のツールは `publicTools` に含まれるものだけが出る（`wip`／`preview` を足しても出ない）
4. 既存の引き継ぎ（`?due=&babies=`・`?life=`・`juminzei-keisan` の `parseQuery()`）と名前が重ならない、または同じ意味で重なる
5. `relatedClickParams(..., 'handoff')` が `link_source: 'handoff'` を返し、入力値を含まない
6. 送る側5本で、結果が出る前は `NextStep` が描かれない（コンポーネントのテスト、または Playwright の目視）。目視は **PC（1366×768）とスマホ（375×667）の両方**で行い、`NextStep` と `below-tool` の広告のあいだに 24px 以上の余白と見出しがあること、スマホで縦1列・タップ領域 44px 以上を確かめる
7. **`pageLocationForAnalytics()` が受け側のパス（3通りの書き方すべて・`juminzei-keisan` を含む）から `salary`・`pension`・`income`・`over65`・`nendo` を外し、ほかのクエリ（`utm_*` など）は残す**（`tools/tests/analytics.test.ts` か `handoff.test.ts`。対応表の全受け側について回す）
8. 養育費で事業所得を選んだときは `NextStep` が出ない

## 脆弱性の観点

- クエリの値は数値として読むだけで、HTML・属性・`href` に生のまま差し込まない（React のテキストとして描く）。`next`・`url` のような**行き先を受け取るパラメータは作らない**（オープンリダイレクトにしない。行き先は対応表の slug だけ）
- 年収・年金額が URL に入るので、ブラウザの履歴やアクセスログ（CloudFront）に残る。**氏名・生年月日など個人を特定する値は載せない**。GA4 の `page_location` からは、上の「4. 計測」のとおり `pageLocationForAnalytics()` で**必ず外して**送る（[measurement-hygiene.md](./measurement-hygiene.md) と揃える。受け入れ条件7）

## 期待される効果

- 上位5本の着地（682 セッション／28日）の 1セッションあたりのページ数を **1.1〜1.3 → 1.4 以上**にする。`related_click`（`link_source: 'handoff'`）を **28 日で 40 回以上**（着地の約 6%）を、公開 4 週間後の目標にする
- 2ページ目が生まれると、Bing・AI アシスタントから来た客にサイトの幅（社会保険・税の計算機群）が伝わり、直接の再訪（Direct 74）の母数が増える
- 受け側に「URL で初期値を渡せる」仕組みが共通部品としてできるので、国保料 計算機（#657）など今後のツールを足すとき、対応表に1行足すだけで引き継げる

## 工数の見積もり（消費トークン）

| 作業 | 目安 |
|---|---|
| `lib/handoff.ts`（名前・読み書き・対応表）と往復テスト | 約 3〜4 万 |
| `NextStep.tsx` と送る側5本への組み込み（結果の直下） | 約 3〜4 万 |
| 受け側の読み込み（`tedori-keisan`・`furusato-nozei`・`nenshu-kabe`・`juminzei-hikazei`・`nenkin-shien-kyufukin`） | 約 4〜6 万 |
| 計測（`link_source: 'handoff'`・`handoff_open`）・`PRIVATE_QUERY_PARAMS` を対応表から作る・そのテスト | 約 1〜2 万 |
| **合計** | **約 11〜16 万トークン** |

## 実装の記録

2026-12-23 実装（セッション `session_012RoU2DqFih5M9JbA4fcirX`）。

- `tools/lib/handoff.ts`：クエリの名前（`HANDOFF_KEYS`）、受け側の表（`HANDOFF_RECEIVERS`）、送る側の表（`NEXT_STEP_ROUTES`）、
  `buildNextStepQuery()`・`parseNextStepQuery()`・`nextStepLinks()`・`privateQueryParamsForHandoff()`。
  registry は import しない（`lib/analytics.ts` から読むため）。公開中かどうかは `nextStepLinks()` の引数 `isPublic` で渡す
- `tools/app/NextStep.tsx`：送る側5本の `.card` の中、主な結果の直後に置いた（広告は `.card` の外なので、カードと広告のあいだには
  `NextStep` の `margin-bottom: 32px`＋カードの余白が入る）。`tool-card`、見出し「この条件で次を計算する」、
  `repeat(auto-fit, minmax(260px, 1fr))` で幅 375px では1列、カードの高さは 58〜86px
- `tools/app/useNextStepQuery.ts`：受け側がマウント後に `window.location.search` を読み、読めた値があれば `tool_use` の `handoff_open` を送る
- 受け側の単位：`tedori-keisan`・`furusato-nozei`・`nenshu-kabe` は万円の入力欄に換算、`juminzei-hikazei`・`nenkin-shien-kyufukin` は円のまま
- **合わない組の扱い**：`nenkin-shien-kyufukin` は年齢を生年月日から出すので `over65` は受け取らない（年金の収入だけ）。
  `juminzei-hikazei` は年金だけが来たとき給与を0円にする（既定の119万円を残さない）
- `juminzei-hikazei` → `juminzei-keisan` は、これまで本文にあったリンク（`PublicToolLink`）を `NextStep` に移した
  （同じ名前・同じ値のクエリ。公開後に2本並ばないように）。`juminzei-keisan` の `parseQuery()` は書き換えていない
- `juminzei-hikazei` → `nenkin-shien-kyufukin` は「65歳以上・給与0・年金あり」のときだけ出す（`juminzeiHikazeiNextTargets()`）
- `kosodate-shienkin` の年収は「月収×12＋年間賞与」
- テスト：`tools/tests/handoff.test.ts`（受け入れ条件1〜8。6 の配置はソースの検査と Playwright での実測：
  PC 1366×768・スマホ 375×667 で見出し・余白 32px・1列・高さ 44px 以上を確認）
