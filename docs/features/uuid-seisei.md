# 新ツール「UUID 生成・解析（v4・v7・ULID）」— v4・v7・ULID をまとめて作り、貼った UUID の版（v1〜v8）と変種を見分け、v7・v1・ULID に入っている**作成時刻を日本時間で**出す。「v7 は作成時刻が読める」の注意、DB へ入れる形（ハイフンなし・`UUID_TO_BIN` 用の16進・SQL の `IN (...)`・JSON 配列）でのコピー。**生成も解析もブラウザの中だけ**（送信・URL・GA4・保存のどれにも載せない）

**公開の期日**：2027-02-26

**状態**：実装済み・`stage: 'wip'`（2026-12-04 実装。`tools/lib/uuid.ts`・`tools/app/uuid/`・`tools/tests/uuid.test.ts`。`public` にするのは下の「いつ `public` にするか」のとおり）。以下は起票時の記録：提案（2026-12-04 起票。セッション `session_012RoU2JEQN9dVki3DaUCAmg`。定期の企画ルーティン。**このPRは仕様書だけで、コードは触っていない**）。
2026-12-04 に企画レビュー（#583 のコメント。レビュアー `session_012RoU2HEZWRdK9JPsdme5td`）の必須 1〜4 と推奨 3 点を反映：MySQL `UUID_TO_BIN` の `swap_flag` は v1 だけ／ULID のあふれは +1ms／v7 のカウンタはミリ秒ごとに乱数で始め最上位ビットを 0／Base64 は base64url・パディングなし／320px の折り返し／「決めること」を決定済みに／時刻の注意は時刻を持つ版だけ
**着手条件**：なし（[unix-jikan-excel-serial.md](./unix-jikan-excel-serial.md) の日本時間の表示、[jwt-decode.md](./jwt-decode.md) の「あと何分」の部品が main にある）
**いつ `public` にするか**：期日のない恒常需要。開発者向けの小道具（Base64・JSON 整形・ハッシュ値・UNIX 時間・cron・サブネット・chmod・JWT）を `public` にする波に**同じ時期に並べる**
**優先度：中〜低。** 法改正もの・季節ものの後ろでよい。開発者向けの品ぞろえの穴（ID を作る道具が無い）を埋める1本
**対象**：`tools/`（`hasokon.com/tools/uuid/` を想定。category は `計算・変換`。`tools/lib/uuid.ts`（新規）・`tools/app/uuid/`・`tools/tests/uuid.test.ts`）
**起票**：2026-12-04
**関連**：[unix-jikan-excel-serial.md](./unix-jikan-excel-serial.md)（ミリ秒 → 日本時間。部品を共有）・[jwt-decode.md](./jwt-decode.md)（`jti` に UUID が入る。相互リンク）・[hash-keisan.md](./hash-keisan.md)（v5 = SHA-1。相互リンク）・[password-seisei.md](./password-seisei.md)（`crypto.getRandomValues` の約束をそろえる）・[base64-henkan.md](./base64-henkan.md)・[shinsu-henkan.md](./shinsu-henkan.md)（16進）・
[thin-tool-content.md](./thin-tool-content.md)（本文の型）・[feature-flags.md](./feature-flags.md)・[tool-use-coverage.md](./tool-use-coverage.md)・[card-illustrations.md](./card-illustrations.md)

---

## 背景と根拠

### サイトの品ぞろえ（2026-12-04 の `tools/lib/registry.ts`）

- 開発者向けは JSON 整形・Base64・URL デコード・ハッシュ値・UNIX 時間・cron・サブネット・進数変換・chmod・正規表現・カラーコード・JWT・テキスト比較が `wip` で並んでいる。**「ID を作る」道具だけが無い**
- `docs/features/` と `tools/docs/` を `UUID|uuid|ULID` で全文検索して 0 件（提案・見送りの記録なし）

### 計測値（GA4 Data API・プロパティ 548154955、2026-12-04 取得。直近 28 日＝11-06〜12-03）

- セッション 1,314。**Organic Search 1,132 のうち bing が 1,059**、Google はほぼ 0（Search Console は 11 月の表示 5 回・クリック 0。#481 で追跡中）
- 端末は desktop 1,188／mobile 118。**来ているのは PC の Bing 利用者**で、開発者向けの小道具（PC で業務中に引く）と相性がよい
- AI Assistant 67 セッション（chatgpt.com・openai）。AI に選ばれているのは「1つのことを確実にやる」ページ（block-puzzle・interval-timer・qr-code・hebon-romaji）

### 世の中の需要と競合（2026-12-04 の Web 調査）

- **UUIDv7 が主キーの定番になりつつある**：PostgreSQL 18（2025-09-25 公開）が `uuidv7()` と `uuid_extract_timestamp()` を標準で持った（@IT 2025-09-26）。RFC 9562（2024-05）で v6・v7・v8 が正式化。v4 の主キーは B-tree の断片化で遅い、という解説記事が増え、「UUID v7 とは」「uuidv7 タイムスタンプ」が新しく検索される
- 日本語で使える生成ツールは toolsbase.dev・authgear.com（v7 専用）・dnsrobot.net・tools.devcomma.com など。**多くは英語ツールの翻訳**で、
  - 時刻を UTC か ISO 文字列で出すだけで、**日本時間・「何日前に作られたか」を出すものが無い**
  - 貼った値の**版を判定して v1（1582 年起点・100ns 単位）・v6 の時刻まで読む**ものは少ない
  - ULID ⇔ UUID の相互変換（同じ 128 ビット）、MySQL の `UUID_TO_BIN(…, 1)`（v1 の時刻部の入れ替え。**v7 には付けない**）を説明するものはほぼ無い
  - 「v7 は作成時刻が漏れる。外に出す ID は v4」という使い分けを結果の横で言うものは無い

## 提案する仕様

### 生成（タブ「作る」）

| 種類 | 作り方 | 備考 |
|---|---|---|
| v4（既定） | `crypto.randomUUID()`。無い環境は `crypto.getRandomValues` で 122 ビット＋版・変種 | `Math.random` は**使わない**（テストで固定） |
| v7 | 先頭 48 ビットに `Date.now()`（ミリ秒）、残りを乱数 | **同じミリ秒で複数作るときは単調増加**（RFC 9562 6.2 Method 1：`rand_a` の 12 ビットをカウンタに使う。下の「v7 のカウンタ」） |
| ULID | 48 ビット時刻＋80 ビット乱数を Crockford Base32 で 26 文字 | 同じミリ秒は乱数部を +1（ULID 仕様の monotonic）。**+1 で 80 ビットがあふれたら、ULID 仕様のエラーにはせず v7 とそろえて時刻を +1ms 進め、乱数部を引き直す**（1,000 個までなら現実には起きない。2⁸⁰ の乱数の始点が上端近くにある確率は無視できる） |
| Nil / Max | `00000000-…` / `ffffffff-…` | 固定値。テストデータ用 |

#### v7 のカウンタ（RFC 9562 6.2 Method 1）

- **ミリ秒が変わるたびに、12 ビットのカウンタを乱数で始める。ただし最上位ビットは 0 に固定**（RFC 6.2 の guard bit の考え方。始点が 0〜2047 になり、同じミリ秒の中で少なくとも 2,048 個は +1 で進められる）
- 同じミリ秒の 2 個目以降はカウンタを +1。**4095 を超えたら、時刻を +1ms 進めてカウンタを同じ規則で始め直す**（時刻が実時間より先に進むことがある。1,000 個の上限では現実には起きない）
- 時計が戻った（`now` が前回より小さい）ときは前回の時刻を使い続け、カウンタを +1（単調性を優先）
- `rand_b`（62 ビット）は 1 個ごとに引き直す

- 個数：1〜1,000（既定 1）。大文字／小文字・ハイフンの有無・`{}` 囲み・`urn:uuid:` 付き
- **コピーの形**：1 行ずつ／JSON 配列／SQL の `IN ('…','…')`／`VALUES` 行／PostgreSQL の `'…'::uuid`／MySQL 用（**版で出し分ける**：v1 → `UUID_TO_BIN('…', 1)`、v4・v7 ほか → `UUID_TO_BIN('…')`（`swap_flag` なし）または `X'…'`（ハイフンを除いた 16 進そのまま））
- **v7 に `swap_flag = 1` を付けない**：`1` は v1 の time-low と time-high を入れ替えて時刻順にする指定で、先頭がもともと時刻（ビッグエンディアン）の v7 に付けると逆に並びが崩れる（インデックスの局所性が失われる）
- v5（名前ベース・SHA-1）・v3（MD5）は**入れる**（名前空間 DNS／URL／OID／X.500／任意 UUID ＋ 名前）。同じ入力で必ず同じ値になることを本文で説明。SHA-1 は Web Crypto（`crypto.subtle.digest`）、MD5 は [hash-keisan.md](./hash-keisan.md) の実装を流用

### 解析（タブ「読む」）

貼った文字列（複数行可。前後の空白・`{}`・`urn:uuid:`・大文字は許す）ごとに 1 行：

| 列 | 中身 |
|---|---|
| 形式 | 正しい UUID／ULID／**長さ・文字が違う**（どこが違うかを位置つきで） |
| 版 | v1〜v8・Nil・Max（13 文字目）。変種（17 文字目：RFC 9562／NCS／Microsoft GUID／予約）|
| 作成時刻 | v7・ULID：先頭 48 ビットのミリ秒。v1・v6：1582-10-15 起点の 100ns。**日本時間（`YYYY-MM-DD HH:mm:ss.SSS`）と UTC と「◯日前」** |
| 相互変換 | UUID ⇔ ULID（同じ 128 ビットを Base32 ⇔ 16 進）・ハイフンなし・Base64（**base64url（`-` `_`）・`==` のパディングなしで 22 文字**。[base64-henkan.md](./base64-henkan.md) の区別にそろえ、画面にも「base64url・パディングなし」と出す。標準 Base64（24 文字・`==` 付き）も 1 行で併記）・MySQL `UUID_TO_BIN(…,1)` の並び（**v1 のときだけ**） |
| 注意 | 下の「注意の出し分け」 |

- **v7・ULID・v1・v6 のときだけ**、時刻が未来・1990 年より前なら（Nil／Max／v4 ほか時刻を持たない版には出さない）「時刻ではない値かもしれない（v8 の独自形式・テスト用の値）」と出す
- 2 つ以上貼ったら「時刻の順」と「文字列の順」が一致しているかを出す（v7 を主キーにして挿入順で並ぶかの確認）

### 注意の出し分け（結果の下に 1〜2 行）

- v7・v1・v6・ULID：**「この ID からは作成時刻（ミリ秒）が読めます。会員番号・招待 URL など外に見せる ID には v4 を」**
- v1：「v1 は作った機械の MAC アドレスが入ることがあります（末尾 12 桁）」。multicast ビットが立っていれば「乱数で埋めたもの」と出し分け
- v4 で大量に貼られて重複があれば、その行を赤で（重複は事実上起きないので、コピーの誤りを疑う文面）
- Microsoft GUID の変種：「Windows の GUID はバイト順が異なる表記があります（先頭 3 区切りがリトルエンディアン）」と並べ替えた値を併記

### スマホ（幅 375〜390px、最小 320px）

- `{…}` 付き（38 文字）・`urn:uuid:` 付き（45 文字）は 320px で 1 行に収まらない。**横スクロールさせずに折り返す**（`overflow-wrap: anywhere`）
- コピーボタンは 44px 角以上で、JWT・ハッシュ値と同じ部品

- PC の Bing 利用者が主だが、入口の 9% はスマホ。結果の表は 1 行を縦のカードに組み替える（JWT・ハッシュ値と同じ部品）
- 36 文字は 1 行に収まる大きさの等幅で。コピーボタンは各行の右端

### 計算の約束（`tools/lib/uuid.ts`。純関数）

- `generate(kind, n, now, rand)`：時刻と乱数を**引数で受ける**（テストで固定するため）。ページからは `Date.now` と `crypto.getRandomValues` を渡す
- `parse(text)`：正規化 → 版・変種・時刻・変換結果を返す。**例外を投げずに理由を返す**
- 時刻 → 日本時間は [unix-jikan-excel-serial.md](./unix-jikan-excel-serial.md) の関数を使う（`Intl.DateTimeFormat` に `Asia/Tokyo`）

### プライバシー

- 入力・生成結果は**送信しない・URL に載せない・GA4 のパラメータに入れない・保存しない**（JWT と同じ約束）
- GA4 は `tool_use` に `{ tool: 'uuid', action: 'generate' | 'parse', kind: 'v4' | 'v7' | 'ulid' | … , count_bucket }` だけ（値そのものは送らない）。[tool-use-coverage.md](./tool-use-coverage.md) のテストに乗る

### ページの構成（[thin-tool-content.md](./thin-tool-content.md) の型）

1. ツール（作る／読む のタブ）
2. **「v4 と v7、どちらを使う？」の表**（主キー → v7、外に見せる ID → v4、同じ入力から同じ ID → v5、既存システム → そのまま）
3. 版の早見表（v1〜v8 と 13 文字目）
4. FAQ（5〜6 問）：UUID は本当に重複しないの？（v4 の衝突確率：10 億個作って約 10⁻¹⁹ の目安を式つきで）／v7 の時刻はどこまで正確？（ミリ秒・生成した機械の時計次第）／ULID と UUID の違いは？／GUID と UUID は同じ？／PostgreSQL・MySQL で v7 を使うには？（`uuidv7()`・`UUID_TO_BIN('…')` の説明。**「v7 に `swap_flag` は付けない」と明記し、`UUID_TO_BIN(v7, 1)` を勧める文面にしない**。製品の推奨はしない）／ここで作った UUID は記録される？（されない）
5. 関連：UNIX 時間・JWT・ハッシュ値・Base64・進数変換

- title 案：`UUID 生成・解析（v4・v7・ULID）｜作成時刻を日本時間で`
- description 案：`UUID v4・v7・ULID をまとめて生成。貼った UUID の版を判定し、v7・ULID・v1 の作成時刻を日本時間で表示。SQL の IN 句・JSON 配列でコピーでき、ブラウザの外には送信しません。`
- slug 案：`uuid`（推し。短く検索語そのもの）／`uuid-seisei`。**slug は公開後に動かせないので実装 PR で確定**
- `robots: robotsFor('uuid')`、`stage: 'wip'` で入れる

## 確かめること（テストとテスト環境）

- `tools/tests/uuid.test.ts`
  - RFC 9562 付録の**テストベクタ**（v1・v3・v4・v5・v6・v7・v8 の例）で版・変種・時刻が一致する（v7 例 `017F22E2-79B0-7CC3-98C4-DC0C0C07398F` → 2022-02-22 19:22:22 UTC＝**2022-02-23 04:22:22 JST**）
  - v5：名前空間 DNS ＋ `www.example.com` が既知の値になる
  - ULID ⇔ UUID の往復で値が変わらない。ULID の時刻（`01ARZ3NDEKTSV4RRFFQ69G5FAV` の仕様例）
  - v7 を同じ `now` で 5,000 個作って**全部が昇順・重複なし**（カウンタのあふれで時刻が +1ms 進む場合も含む。始点の乱数を固定した場合・最大値 2047 に固定した場合の両方で通る）
  - v7 のカウンタの最上位ビット（`rand_a` の先頭）が、ミリ秒の最初の 1 個で必ず 0
  - ULID の乱数部を上端（全ビット 1）に固定して 2 個作ると、2 個目の時刻が +1ms になる（エラーにならない）
  - **v7 の MySQL 用 `X'…'` は、元の UUID からハイフンを除いただけの並び**（入れ替わっていない）。v1 のときだけ `UUID_TO_BIN(…, 1)` の形が出る
  - Base64 の出力が base64url・パディングなしの 22 文字（`+` `/` `=` を含まない）。標準 Base64 の併記は 24 文字
  - 生成に `Math.random` を使っていない（ソースの文字列検査）
  - `stage` が `public` 以外のとき一覧・sitemap・llms.txt に出ない（既存の `stage.test.ts`・`llms.test.ts` が見る）
- テスト環境：1366×768・390×844・320×568 でタブ・コピー・1,000 個生成（体感 1 秒以内）

## 決めたこと（決定済み・2026-12-04 企画レビュー #583）

1. slug は **`uuid`**
2. v3・v5 は**最初から入れる**（MD5 は `tools/lib/hash/digest.ts` の実装を流用）
3. v1 は**生成しない**（MAC アドレスや時計の扱いがブラウザでは嘘になる。解析だけ）

## やらないこと

- **サーバーでの生成・API 提供**（静的サイトの方針）
- Nano ID・Snowflake・CUID など UUID 以外の ID 形式（需要を見てから。ULID だけは UUID と同じ 128 ビットなので入れる）
- 特定の DB 製品・ORM の推奨（「PostgreSQL 18 以降は `uuidv7()` がある」という事実の紹介まで）
- 生成した ID の履歴保存（localStorage にも置かない）

## 期待される効果

- 開発者向けの小道具の束に「ID を作る」が加わり、UNIX 時間・JWT・ハッシュ値と**相互リンクの輪**ができる（PC の Bing 利用者が 1 回の訪問で 2 本目に回る導線）
- 「uuid 生成」「uuid v7」「ulid 変換」「uuid 時刻 取り出し」は通年の需要。**日本時間で時刻を出す・版を判定する**点で、翻訳ツールの多い上位と差がつく
- 1 つのことを確実にやるページは AI アシスタント経由の入口になりやすい（計測値の「AI に選ばれているページ」と同じ型）
- 季節の山は無いので、**検索の伸びは数か月かけて**。単独での流入は月数十〜百セッションの見込み（桁の目安）

## 工数（消費トークンの見積もり）

- 仕様書（本PR）：約 4 万トークン（データ取得・Web 調査を含む）
- 実装（`lib/uuid.ts`・テスト・ページ・FAQ・registry）：**約 8〜12 万トークン**（`unix-jikan` の時刻表示・`jwt` の画面部品・`hash-keisan` の MD5 を流用できる）
- カードの絵・`public` への切り替え：約 1〜2 万トークン（[card-illustrations.md](./card-illustrations.md) の手順）

## 出典

- RFC 9562「Universally Unique IDentifiers (UUIDs)」（2024-05、IETF）— 版・変種・v7 の構造・単調増加の方法・付録のテストベクタ
- ULID Spec（github.com/ulid/spec）— Crockford Base32・monotonic
- PostgreSQL 18 Release Notes（2025-09-25）— `uuidv7()`・`uuid_extract_timestamp()`
- @IT「PostgreSQL 18 公開 … UUIDv7 生成関数を追加」（2025-09-26）https://atmarkit.itmedia.co.jp/ait/articles/2509/26/news130.html
- MySQL 8.0 Reference Manual「UUID_TO_BIN(string_uuid, swap_flag)」
- 競合調査（2026-12-04）：toolsbase.dev/ja/developer/uuid-generator・authgear.com/ja/tools/uuidv7-generator/・dnsrobot.net/ja/uuid-generator・tools.devcomma.com/ja/tools/uuid-generator・hidekazu-konishi.com/tools/uuid_ulid_generator_tool.html
