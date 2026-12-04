# 学ぶ ⇔ ツールの相互リンク — 章の `tools` フィールド（定義済み・**どこにも表示されていない**）を章の本文の下に「この章で使えるツール」として出し、逆向きに関連ツールのページから「くわしく読む」で章へ渡す。リンク先は `public` のものだけ、両向きの対応はテストで一致させる

**状態**：提案（2026-12-04 起票。セッション `session_012RoU2JEQN9dVki3DaUCAmg`。定期の企画ルーティン。**このPRは仕様書だけで、コードは触っていない**）
**着手条件**：なし
**いつ `public` にするか**：フラグは要らない（既存の公開ページに箱を足すだけ。リンク先が `public` かどうかで出し分ける）
**優先度：中〜低。** 工数が小さく、法改正もの・季節ものと並走できる
**対象**：`learn/`（`learn/lib/curriculum.ts` の `tools`・`learn/app/_chapter/Chapter.tsx`・`learn/tests/`）、`tools/`（`tools/lib/learn-links.ts` 新規・関連ツールのページ 9 本）、`scripts/test/`（両向きの一致を見るテスト 1 本）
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

1. `Chapter.tsx` の本文の下・前後ナビの上に「**この章で使えるツール**」の箱を出す。中身は `chapter.tools` のうち **tools 側で `public` のものだけ**。0 本なら箱ごと出さない
2. 1 行＝ツール名（registry の `name`）＋説明の 1 文目。リンクは `https://hasokon.com/tools/{slug}/`（別アプリなので `<a>`。`basePath` を跨ぐため `next/link` は使わない）
3. **tools の `stage` を learn から知る方法**：ビルド時に `tools/lib/registry.ts` を直接 import しない（アプリ間の依存を作らない）。
   `scripts/lib/registry.mjs` の `parseRegistry` と同じ読み方で、**learn のビルド前に `learn/lib/generated/tool-stages.json`（slug → name・description・stage）を書き出す**。生成物は commit しない（`.gitignore`）
   - 代案（推しではない）：`learn/lib/curriculum.ts` に名前を手書き。名前の変更に追従できず、`stage` も見られないので見送り
4. 埋める対応（**初回は public のツールだけ**。`kodomo-nisa`（preview）・`nenkin-kurisage`（wip）は公開の PR で足す）：

| 章（`/learn/toshi/…`） | `tools` |
|---|---|
| `ideco`（iDeCo） | `ideco`（既存） |
| `tokutei-koza`（特定口座・一般口座） | `kakutei-shinkoku-hantei` |
| `zeikin`（税金 20.315%・損益通算・繰越控除） | `kakutei-shinkoku-hantei` |
| `ango-zeikin`（暗号資産の税金） | `kakutei-shinkoku-hantei` |
| `fukuri`（複利と時間） | `loan-hensai`（借りる側の複利。**利回りの試算ツールは作らない**方針のまま） |
| `fudosan`（不動産（現物）） | `loan-hensai`・`tsubo-heibei` |
| `hoken-nenkin`（保険・年金商品） | `seimei-hokenryo-kojo`・`ideco` |
| `deguchi`（出口戦略（取り崩し）） | `taishokukin-tedori`・`kyuyo-nenkin-kojo`・`zaishoku-rorei-nenkin` |
| `koza-kaisetsu`（口座開設） | `mynumber-kigen` |

   - **民間の個別商品名・証券会社名は出さない**（`learn/tests/compliance.test.ts` の約束）。ツールの説明文にも出ていないことを実装 PR で確認
   - `nisa`・`tsumitate` は `kodomo-nisa` を `public` にする PR で足す（[kodomo-nisa.md](./kodomo-nisa.md) の公開手順に 1 行追記）

### B. ツール → 章（`tools/`）

1. `tools/lib/learn-links.ts`（新規）に `{ toolSlug: [{ subject, chapterSlug, title }] }` を置き、上の表の**逆**を持つ
2. 該当ツールのページで、FAQ の下・関連ツールの上に「**くわしく読む（学ぶ）**」の 1〜2 行。リンクは `https://hasokon.com/learn/toshi/{slug}/`
3. 対象 9 本：`ideco`・`kakutei-shinkoku-hantei`・`loan-hensai`・`tsubo-heibei`・`seimei-hokenryo-kojo`・`taishokukin-tedori`・`kyuyo-nenkin-kojo`・`zaishoku-rorei-nenkin`・`mynumber-kigen`
4. 章は全 37 章が `public` だが、念のため learn 側の `stage` も A-3 と同じ生成ファイルで見る（`tools/lib/generated/chapter-stages.json`）

### C. 両向きを一致させるテスト（`scripts/test/learn-tools-links.test.mjs`）

- `learn/lib/curriculum.ts` の `tools` と `tools/lib/learn-links.ts` が**互いの逆**になっている（片方だけ足したら落ちる）
- `tools` に書いた slug が `tools/lib/registry.ts` に**存在する**（タイプミスで 404 リンクを作らない）
- `public` でないツールへの対応を書くのは許す（公開時に自動で出る）が、画面に出るのは `public` のみ（A-1 の単体テスト）
- 既存の `learn/tests/curriculum.test.ts`「関連ツールの slug は tools のURLに使える形」はそのまま

### 見た目

- 箱は tools の「関連ツール」と同じ部品・配色（デザイントークンは共通）。スマホでは 1 列
- アイコンは registry の `icon`（Phosphor）をそのまま
- 広告は本文の下にだけ、の約束（`Chapter.tsx` の冒頭コメント）に従い、**箱は広告より上**

### 計測

- クリックは既存の `portal_click` と同じ形で `learn_tool_click`／`tool_learn_click`（`{ from, to }`）を送る。値は slug のみ
- 4 週後に GA4 で `/learn/` の PV と、上の 2 つのイベント数を見る（本仕様書に追記）

## 確かめること

- `npm test`（learn・tools）と `node --test scripts/test/`
- テスト環境で、章 9 本・ツール 9 本に箱が出る。`kodomo-nisa` が箱に**出ない**（preview）
- 本番のトップから `noindex` のページへリンクしない約束（CLAUDE.md）と同じく、**本番の章から preview のツールへリンクしない**

## やらないこと

- 利回り・評価額の試算ツールを作る（[ideco-kyoshutsu-gendogaku.md](./ideco-kyoshutsu-gendogaku.md)・[kodomo-nisa.md](./kodomo-nisa.md) の「やらないこと」のまま）
- 章の本文の書き換え（箱を足すだけ。本文中の手書きリンク 2 本もそのまま）
- 投資以外の分野の追加（`subjects` は触らない）
- ふるさと納税・年末調整など、**投資の章と関係の薄い上位ツールから learn へ無理にリンク**すること（関連の薄いリンクは Bing の評価も読者の信頼も下げる）

## 期待される効果

- 37 章のうち 9 章が、サイト内の**関連するページからリンクされる**ページになる（今は手書き 2 本）
- 使われていない `tools` フィールドが画面につながり、「データとして持つ」（learn/CLAUDE.md）の約束どおりの作りになる
- 流入の増え方は小さい（上の計測値のとおり月数 PV の桁）。**期待値を盛らない**。4 週後の計測で効かなければ、learn の入口は別の手（章タイトルの検索語・AI アシスタント向けの `llms.txt` の説明）で考える

## 工数（消費トークンの見積もり）

- 仕様書（本PR）：約 2 万トークン
- 実装：**約 4〜6 万トークン**（生成スクリプト 1・箱の部品 2・ページ 9 本への差し込み・テスト 2）

## 出典

- GA4 Data API（プロパティ 548154955）2026-12-04 取得：`/learn/` の pagePath 別 PV、関連ツールの PV、チャネル・参照元
- リポジトリ：`learn/lib/curriculum.ts`（`ChapterDef.tools`）・`learn/app/_chapter/Chapter.tsx`・`learn/tests/curriculum.test.ts`・`docs/features/related-tools-topical.md`（114 行目）
