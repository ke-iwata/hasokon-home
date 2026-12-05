# 学ぶ ⇔ ツールの相互リンク — 章の `tools` フィールド（定義済み・**どこにも表示されていない**）を章の本文の下に「この章に関係するツール」として出し、逆向きに関連ツールのページから「くわしく読む」で章へ渡す。リンク先は `public` のものだけ、両向きの対応はテストで一致させる

**状態**：実装済み（2026-12-04。セッション `session_012RoU2EwN7JtDKGTKxSa9so`。対応は初回の章7本・ツール8本。4週後（2026-12-31ごろ）に GA4 で効果を見て本仕様書に追記）。
以前：提案（2026-12-04 起票。セッション `session_012RoU2JEQN9dVki3DaUCAmg`。定期の企画ルーティン。**このPRは仕様書だけで、コードは触っていない**）。
2026-12-04 に企画レビュー（#584 のコメント。レビュアー `session_012RoU2HbdHfGVQuKBN8gR9W`）の必須 1〜3 と推奨 4〜7 を反映：生成 JSON は `pretest`・`prebuild`・`predev` で作る／learn 側はアイコンなしのリストを新しく作る／`kodomo-nisa.md` の公開手順に追記（このPRで）／tools 側は `RelatedTools` の中で引く（触るページ 0 本）／見出しを「この章に関係するツール」にし、関連の薄い `fukuri`・`koza-kaisetsu` は初回から外す／説明文も compliance の検査に／イベントは `trackEvent` 経由
**着手条件**：なし
**いつ `public` にするか**：フラグは要らない（既存の公開ページに箱を足すだけ。リンク先が `public` かどうかで出し分ける）
**優先度：中〜低。** 工数が小さく、法改正もの・季節ものと並走できる
**対象**：`learn/`（`learn/lib/curriculum.ts` の `tools`・`learn/app/_chapter/Chapter.tsx`・`learn/tests/`）、`tools/`（`tools/lib/learn-links.ts` 新規・`tools/app/RelatedTools.tsx`。**ツールのページは触らない**）、`scripts/test/`（両向きの一致を見るテスト 1 本）
**起票**：2026-12-04
**関連**：[learn-toshi.md](./learn-toshi.md)（学習セクションの前提）・[related-tools-topical.md](./related-tools-topical.md)（「learn との相互リンクは curriculum.ts の側で扱う（別仕様）」の**別仕様がこれ**）・[feature-flags.md](./feature-flags.md)・[breadcrumbs.md](./breadcrumbs.md)

---

## 背景と根拠

### 見つけたこと（2026-12-04 の main）

- `learn/lib/curriculum.ts` の `ChapterDef` には `tools?: readonly string[]`（「関連する hasokon.com のツール。学習セクションでは計算機を作らず、既存のツールへ渡す」）が**定義されている**
- しかし**値が入っているのは iDeCo の章の `['ideco']` 1 か所だけ**で、`learn/app/` のどこもこの値を読んでいない（`learn/tests/curriculum.test.ts` が slug の形を見ているだけ）。**データの約束だけあって画面が無い**
- 章の本文から tools へのリンクは手書きの 2 本（`toshi/ideco` → `/tools/ideco/`、`toshi/deguchi` → `/tools/zaishoku-rorei-nenkin/`）だけ
- 逆向き（tools → learn）は**0 本**（`tools/app` を `/learn/` で検索して 0 件。`tools/lib/kodomo-nisa.ts` に文言として出るのみ）
- [related-tools-topical.md](./related-tools-topical.md) は「learn との相互リンク：章ごとの関連ツールは curriculum.ts の側で扱う（別仕様）」と書いたまま、その別仕様が `docs/features/` に無い

### 計測値（GA4 Data API・プロパティ 548154955、2026-12-04 取得。直近 28 日＝11-06〜12-03）

- `/learn/` 配下の閲覧は**全 37 章で 6 PV**（day-trade 2・ita 1・sagi 1・saitei-torihiki 1・tokutei-koza 1）。9-07 の公開から 3 か月で、**入口がほぼ無い**
- 関連しそうなツールの閲覧：kyuyo-nenkin-kojo 16・ideco 12・tsubo-heibei 7・seimei-hokenryo-kojo 4・zaishoku-rorei-nenkin 1（kakutei-shinkoku-hantei・loan-hensai・taishokukin-tedori は上位 40 に入らず）
- サイト全体は Organic 1,132 のうち bing 1,059。**Bing はサイト内リンクの多いページから辿る**ので、章へのリンクが手書き 2 本の現状は、37 章が「サイトマップにしか載っていないページ」に近い

> **効果は大きくない**ことを先に書いておく：関連ツールの閲覧は合わせて月 40 PV 程度で、箱のクリック率を 5〜10% と見ても月 2〜4 PV。
> この提案の主な価値は、(1) 使われていない約束（`tools` フィールド）を画面につなぐ、(2) 章を**サイト内リンクのあるページ**にして Bing の巡回に乗せる、(3) 章を読んだ人が自分の数字で試せる、の 3 つで、工数が小さいので出す。

## 提案する仕様

### A. 章 → ツール（`learn/`）

1. `Chapter.tsx` の本文の下・前後ナビの上に「**この章に関係するツール**」の箱を出す（「使えるツール」だと、章の内容をそのまま試せないツールで読者が戸惑うため）。中身は `chapter.tools` のうち **tools 側で `public` のものだけ**。0 本なら箱ごと出さない
2. 1 行＝ツール名（registry の `name`）＋説明の 1 文目。リンクは `https://hasokon.com/tools/{slug}/`（別アプリなので `<a>`。`basePath` を跨ぐため `next/link` は使わない）
3. **tools の `stage` を learn から知る方法**：ビルド時に `tools/lib/registry.ts` を直接 import しない（アプリ間の依存を作らない）。
   `scripts/lib/registry.mjs` の `parseRegistry` と同じ読み方で、**`learn/lib/generated/tool-stages.json`（slug → name・description・stage）を書き出す**。生成物は commit しない（`.gitignore`）
   - **`pretest`・`prebuild`・`predev` のすべてで生成する**（`learn/package.json`）。`test.yml`・`deploy.yml` は `npm ci → npm test → npm run build` の順なので、`prebuild` だけだと新しく checkout した CI で vitest が JSON を見つけられずに落ちる
   - 生成スクリプトは `scripts/gen-link-data.mjs`（新規。learn・tools の両方の JSON を 1 本で書く。B-4 と共用）
   - 代案（推しではない）：`learn/lib/curriculum.ts` に名前を手書き。名前の変更に追従できず、`stage` も見られないので見送り
4. 埋める対応（**初回は public のツールだけ**。`kodomo-nisa`（preview）・`nenkin-kurisage`（wip）は公開の PR で足す）：

| 章（`/learn/toshi/…`） | `tools` |
|---|---|
| `ideco`（iDeCo） | `ideco`（既存） |
| `tokutei-koza`（特定口座・一般口座） | `kakutei-shinkoku-hantei` |
| `zeikin`（税金 20.315%・損益通算・繰越控除） | `kakutei-shinkoku-hantei` |
| `ango-zeikin`（暗号資産の税金） | `kakutei-shinkoku-hantei` |
| `fudosan`（不動産（現物）） | `loan-hensai`・`tsubo-heibei` |
| `hoken-nenkin`（保険・年金商品） | `seimei-hokenryo-kojo`・`ideco` |
| `deguchi`（出口戦略（取り崩し）） | `taishokukin-tedori`・`kyuyo-nenkin-kojo`・`zaishoku-rorei-nenkin` |

   - **初回から外す**：`fukuri`（複利と時間）→ `loan-hensai`、`koza-kaisetsu`（口座開設）→ `mynumber-kigen`。章の内容をそのまま試せるツールではなく、「やらないこと」の「関連の薄いリンクは信頼を下げる」と同じ理由
   - **民間の個別商品名・証券会社名は出さない**（`learn/tests/compliance.test.ts` の約束）。箱の説明文は registry から JSON 経由で入り本文検査を素通りするので、**C のテストで検査する**（目視の確認で終わらせない）
   - `nisa`・`tsumitate` は `kodomo-nisa` を `public` にする PR で足す。**[kodomo-nisa.md](./kodomo-nisa.md) の公開手順（「ページ」の節の関連リンク）にこのPRで追記済み**

### B. ツール → 章（`tools/`）

1. `tools/lib/learn-links.ts`（新規）に `{ toolSlug: [{ subject, chapterSlug, title }] }` を置き、上の表の**逆**を持つ
2. **ツールのページには差し込まず、`tools/app/RelatedTools.tsx` の先頭で `learnLinksFor(current)` を描く**。対象のツールはすべて FAQ の下に `<RelatedTools current="…" />` があるので、これで「FAQ の下・関連ツールの上」に「**くわしく読む（学ぶ）**」の 1〜2 行が出る。触るページは 0 本で、今後の対応の追加も `learn-links.ts` の 1 か所で済む。リンクは `https://hasokon.com/learn/toshi/{slug}/`
3. 対象 8 本：`ideco`・`kakutei-shinkoku-hantei`・`loan-hensai`・`tsubo-heibei`・`seimei-hokenryo-kojo`・`taishokukin-tedori`・`kyuyo-nenkin-kojo`・`zaishoku-rorei-nenkin`
4. 章は全 37 章が `public` だが、念のため learn 側の `stage` も A-3 と同じ生成ファイルで見る（`tools/lib/generated/chapter-stages.json`。A-3 と同じく `tools/package.json` の `pretest`・`prebuild`・`predev` で `scripts/gen-link-data.mjs` を回す。commit しない）

### C. 両向きを一致させるテスト（`scripts/test/learn-tools-links.test.mjs`）

- `learn/lib/curriculum.ts` の `tools` と `tools/lib/learn-links.ts` が**互いの逆**になっている（片方だけ足したら落ちる）
- `tools` に書いた slug が `tools/lib/registry.ts` に**存在する**（タイプミスで 404 リンクを作らない）
- `public` でないツールへの対応を書くのは許す（公開時に自動で出る）が、画面に出るのは `public` のみ（A-1 の単体テスト）
- `tools` に書いたツールの `name`・`description` に、`learn/tests/compliance.test.ts` と同じ禁止語（民間の商品名・証券会社名・断定的判断の言い回し）が無い（禁止語の一覧は compliance のテストから export して共有）
- 既存の `learn/tests/curriculum.test.ts`「関連ツールの slug は tools のURLに使える形」はそのまま

### 見た目

- **learn には tools の `RelatedTools`・`ToolArt`・`.tool-card`／`.tool-grid` が無く、アプリ間で import もしない**ので、learn 側に新しく作る：**アイコンなしの「ツール名＋説明 1 文」のリスト**（`learn/app/_chapter/ChapterTools.tsx`。スタイルは `learn/app/globals.css` に足し、色・角丸・余白はデザイントークンの共通値）
- スマホでは 1 列、**1 行全体がリンクでタップ領域 44px 以上**
- アイコンは**出さない**（Phosphor を learn に入れると bundle が増え、名前から部品を引く対応表の保守も要る。効果に見合わない）
- 広告は本文の下にだけ、の約束（`Chapter.tsx` の冒頭コメント）に従い、**箱は広告より上**

### 計測

- クリックは既存の `portal_click` と同じ形で `learn_tool_click`／`tool_learn_click`（`{ from, to }`）を送る。値は slug のみ。**各アプリの `lib/analytics.ts` の `trackEvent` を通す**（ホスト判定のため。[measurement-hygiene.md](./measurement-hygiene.md)）
- 4 週後に GA4 で `/learn/` の PV と、上の 2 つのイベント数を見る（本仕様書に追記）

## 確かめること

- `npm test`（learn・tools）と `node --test scripts/test/`
- テスト環境で、章 7 本・ツール 8 本に箱が出る。`fukuri`・`koza-kaisetsu` には出ない。`kodomo-nisa` が箱に**出ない**（preview）
- 本番のトップから `noindex` のページへリンクしない約束（CLAUDE.md）と同じく、**本番の章から preview のツールへリンクしない**

## やらないこと

- 利回り・評価額の試算ツールを作る（[ideco-kyoshutsu-gendogaku.md](./ideco-kyoshutsu-gendogaku.md)・[kodomo-nisa.md](./kodomo-nisa.md) の「やらないこと」のまま）
- 章の本文の書き換え（箱を足すだけ。本文中の手書きリンク 2 本もそのまま）
- 投資以外の分野の追加（`subjects` は触らない）
- ふるさと納税・年末調整など、**投資の章と関係の薄い上位ツールから learn へ無理にリンク**すること（関連の薄いリンクは Bing の評価も読者の信頼も下げる）

## 期待される効果

- 37 章のうち 7 章が、サイト内の**関連するページからリンクされる**ページになる（今は手書き 2 本）
- 使われていない `tools` フィールドが画面につながり、「データとして持つ」（learn/CLAUDE.md）の約束どおりの作りになる
- 流入の増え方は小さい（上の計測値のとおり月数 PV の桁）。**期待値を盛らない**。4 週後の計測で効かなければ、learn の入口は別の手（章タイトルの検索語・AI アシスタント向けの `llms.txt` の説明）で考える

## 工数（消費トークンの見積もり）

- 仕様書（本PR）：約 2 万トークン
- 実装：**約 4〜6 万トークン**（生成スクリプト 1・箱の部品 2（learn の新規リスト・`RelatedTools` への追加）・`package.json` 2・テスト 2。ページへの差し込みは無し）

## 出典

- GA4 Data API（プロパティ 548154955）2026-12-04 取得：`/learn/` の pagePath 別 PV、関連ツールの PV、チャネル・参照元
- リポジトリ：`learn/lib/curriculum.ts`（`ChapterDef.tools`）・`learn/app/_chapter/Chapter.tsx`・`learn/tests/curriculum.test.ts`・`docs/features/related-tools-topical.md`（114 行目）
