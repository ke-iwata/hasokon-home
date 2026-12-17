# 新ツール「Markdown の表 作成・変換」— Excel・スプレッドシートからの貼り付け（タブ区切り）や CSV を Markdown の表に、Markdown の表を CSV／TSV に戻す。列の寄せ（左・中央・右）、`|` のエスケープ、全角文字の幅をそろえた整形つき。ブラウザ内で完結

**状態**：提案（2026-12-17 起票。セッション `session_012RoU2FmnRDC34zvyjav8GY`。定期の企画ルーティン。**このPRは仕様書だけで、コードは触っていない**）
**着手条件**：なし（区切り文字の判定と CSV の読み書きは `tools/lib/csv-json.ts` の部品を**そのまま使う**。新しいライブラリは足さない）
**いつ `public` にするか**：期日なし（通年の定番）。法改正もの・期日のある提案の後ろで、`wip` → テスト環境で下の「確かめること」 → `public` にする PR で home のカードと ToolPreview の絵
**優先度：低〜中。** エンジニア向けの定番（JSON 整形・正規表現・URL エンコード・Base64・JWT・UUID・ハッシュ・CSV⇔JSON・テキスト比較）の穴埋め
**対象**：`tools/`（`hasokon.com/tools/markdown-table/` を想定。category は `計算・変換`。`tools/lib/markdown-table.ts`（新規・純関数）・`tools/app/markdown-table/`・`tools/tests/markdown-table.test.ts`）
**起票**：2026-12-17
**関連**：[csv-json-henkan.md](./csv-json-henkan.md)（区切り判定・文字コード・上限の考え方を共有）・[json-seikei.md](./json-seikei.md)・[text-hikaku.md](./text-hikaku.md)・[mojisu-count.md](./mojisu-count.md)

---

## 背景と根拠

### サイトの品ぞろえ

- エンジニア向けは 15 本を超えたが、**文書を書く場面のツールが無い**。README・GitHub の issue／PR・社内 wiki（Markdown 対応）・技術ブログで、**表だけは手で `|` を打つのがつらい**のが定番の悩み
- `docs/features/`・`tools/lib/registry.ts`・open の PR を「Markdown」で grep（2026-12-17）：llms.txt と Bing の監査スクリプトの出力形式として出てくるだけで、**ツールとしての提案は 0 件**
- `csv-json` は区切り文字の自動判定・Shift_JIS の読み込み・10MB／10 万行の上限をすでに持つ。**入口（表の読み込み）はできていて、出口（Markdown の書き出し）を足すだけ**で作れる

### 計測値（GA4 Data API・プロパティ 548154955、2026-12-17 取得。直近 28 日＝11-19〜12-16）

- セッション約 1,310、Organic Search 1,138（bing 1,093）。端末は desktop が大半（ゲーム着地でも desktop が 9 割超）
- エンジニア向けツールの着地は少ない（`hebon-romaji` 13 PV など）が、**通年で季節に左右されない**。税の計算機が季節を外れる 4〜10 月の床を作る役
- Search Console はサイトマップ 4 本とも「インデックス 0」（#481）。Bing 前提

### 世の中の需要と競合（2026-12-17 の Web 調査）

- 「Markdown 表 作成」「マークダウン テーブル 変換」「Excel Markdown 変換」「CSV Markdown 変換」は、海外の Tables Generator 系と、日本の個人製ツール・Qiita／Zenn の記事が上位
- 既存ツールの不足：
  1. **全角文字の幅**：日本語の表を「見た目でそろえる」整形をすると、半角前提の幅計算で崩れる。**East Asian Width で全角＝2 として列をそろえる**のを差別化にする（`hankaku-zenkaku` の知識を流用）
  2. **セル内の `|` と改行**：そのまま貼ると表が壊れる。`\|` へのエスケープ、改行は `<br>` にするか空白にするかを選ぶ
  3. **逆方向（Markdown → CSV/TSV）**：README の表をスプレッドシートに戻したい場面が多いのに、双方向のツールは少ない
- 送信しない（ブラウザ内で完結）。社内資料の表を外部サーバーに貼りたくない、は `csv-json`・`text-hikaku` と同じ動機

### 一次情報（実装 PR で原文に当たる）

- GitHub Flavored Markdown Spec「Tables (extension)」 https://github.github.com/gfm/#tables-extension- （区切り行 `---`・`:---`・`:---:`・`---:`、セル内の `\|`、列数が合わない行の扱い）
- Unicode Standard Annex #11「East Asian Width」 https://www.unicode.org/reports/tr11/ （F・W を幅 2、A は「全角として数える／数えない」を切り替え）
- RFC 4180（CSV の引用符）— `csv-json.ts` がすでに準拠

---

## 作るもの

### できること（初版）

1. **入力 → Markdown の表**
   - 貼り付け（Excel・Google スプレッドシート・Numbers のコピーはタブ区切り）／CSV／TSV。区切りは `csv-json.ts` の判定を使い、手で切り替えも可
   - 1 行目を見出しにする（既定オン）。オフなら空の見出し行を足す（GFM は見出し行が必須）
   - 列ごとの寄せ（左・中央・右）。**数値だけの列は既定で右寄せ**
   - セル内の `|` は `\|`、改行は `<br>`（既定）か半角空白に
   - 「見た目をそろえる」（既定オン）：全角＝2 で各列の幅をそろえ、区切り行の `-` も合わせる。オフなら最小の `| a | b |`
2. **Markdown の表 → CSV／TSV**
   - 貼った Markdown の表を読み、区切り行から寄せも読み取る。`\|` を戻す。`<br>` は改行に戻すかを選べる
   - 出力は RFC 4180 の CSV（`csv-json.ts` の書き出し）か TSV（スプレッドシートにそのまま貼れる）
3. **プレビュー**：変換した表を HTML の表で表示（React の要素で組む。文字列を HTML として差し込まない）
4. コピー・`.md`／`.csv` のダウンロード

### サムネイル

- ToolPreview（答えの形）：左に表計算のマス目、右に `| 品目 | 金額 |` と `|:---|---:|`。原本は `tools/app/ToolPreview.tsx`

### 作らないもの

- 結合セル・複数行見出し（GFM に無い）
- Markdown 全体のプレビュー・HTML 変換（表に絞る。範囲を広げると「Markdown エディタ」になり、比較対象が強い）
- Excel ファイル（.xlsx）の直接読み込み（ライブラリが要る。コピー＆ペーストで足りる）

---

## 出し方（ページ・SEO）

- title：`Markdown 表 作成・変換 — Excel・CSV から Markdown の表に（逆変換も）`
- description：Excel やスプレッドシートから貼り付けた表・CSV を Markdown のテーブルに。列の寄せ、| のエスケープ、全角文字の幅そろえつき。Markdown の表を CSV／TSV に戻すことも。ブラウザ内で完結。
- h2：「Excel からの貼り付け方」「列の寄せ（:--- と ---:）」「セルに | や改行があるとき」「Markdown の表を Excel に戻す」
- FAQ（JSON-LD）：GitHub・Qiita・Zenn・Notion で表示できるか（GFM 準拠の範囲で）／日本語で列がずれる理由（等幅フォントでも全角は 2 文字分）
- `robots: robotsFor('markdown-table')`、関連ツールは `csv-json`・`json-seikei`・`text-hikaku`・`hankaku-zenkaku`

---

## 受け入れ条件・テスト

### `tools/tests/markdown-table.test.ts`（純関数）

- タブ区切り 2×3 → `| a | b |\n| --- | --- |\n| 1 | 2 |…`（「見た目をそろえる」オフ）
- 数値列が右寄せ（`---:`）、`1,234`・`-5`・`3.14` を数値とみなし、`１２３`（全角）は数値とみなさない（全角数字は文字列）
- 「見た目をそろえる」オン：`| 名前   | 金額 |` の幅が全角＝2 で揃う（`'東京'` は幅 4）
- `a|b` → `a\|b`、セル内改行 → `<br>`。**往復**：表 → Markdown → CSV で元の CSV に戻る（`<br>` 戻しオン）
- 列数がそろわない行：足りない列は空セルで埋め、多すぎる列は警告して捨てない（見出しを足す）
- 見出し行なし・空入力・1 列だけの表
- 上限：`csv-json.ts` の `MAX_INPUT_BYTES`・`MAX_ROWS` をそのまま使い、超えたら止める

### 確かめること（テスト環境）

1. Excel（または Google スプレッドシート）から 5 行×4 列をコピーして貼り、GitHub の issue のプレビューに貼って表示が崩れない
2. 日本語の表で「見た目をそろえる」オンのとき、等幅フォントのエディタで縦線がそろう
3. スマホ幅で入力欄と出力欄が縦に並ぶ

---

## 脆弱性の観点

- プレビューは React の要素として描き、`dangerouslySetInnerHTML` を使わない（セルに `<script>` や `<img onerror>` を入れても実行されないことをテストで確かめる）
- `<br>` 以外の HTML はプレビューでは文字として見せる
- **Markdown → CSV の書き出しは CSV インジェクション対策を通す**：`=`・`+`・`-`・`@` で始まるセルは Excel で数式として動く。`csv-json.ts` の `needsFormulaGuard`・`defaultFormulaGuard`・`writeCsv` をそのまま使い、既定の挙動も `csv-json` に合わせる（数値の `-5` を壊さない判定も既存のものを使う）
- 入力は送信しない。URL のクエリに載せない

## 期待される効果

| 効果 | 見込み | 測り方 |
|---|---|---|
| 通年のエンジニア層の着地 | Bing で月 30〜80 セッション（`csv-json` と同程度を目安） | GA4 着地ページ × 参照元 |
| エンジニア向けツール群の回遊 | `csv-json`・`json-seikei` との相互リンク | GA4 のページ遷移 |
| 工数あたりの効果 | `csv-json.ts` の流用で小さい | — |

## 工数の見積もり（消費トークン）

| 作業 | 見積もり |
|---|---|
| GFM の表の仕様・East Asian Width の確認 | 約 20k |
| `tools/lib/markdown-table.ts`＋テスト（往復・幅・エスケープ） | 約 60k |
| ページ（入力・出力・プレビュー・FAQ・JSON-LD） | 約 70k |
| ToolPreview の絵・home のカード（public にする PR） | 約 30k |
| レビュー対応 | 約 40k |
| **合計** | **約 220k トークン** |
