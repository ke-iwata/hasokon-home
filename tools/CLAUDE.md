# CLAUDE.md（tools）

hasokon.com モノレポの `tools/` で作業するAIエージェント・開発者向けのガイドです。
npmコマンドはすべて `tools/` ディレクトリ内で実行します。
**なぜこのサイトを作っているか**は [docs/CONCEPT.md](./docs/CONCEPT.md) を先に読んでください。

---

## プロジェクト概要

`https://hasokon.com/tools/` で公開している無料Webツール集（basePath: /tools でドメイン統合済み。旧 tool.hasokon.com は301）。
1ページ = 1ツールで、SEOで検索上位を狙い、AdSenseで収益化する。

- **完全静的サイト**（Next.js App Router + `output: 'export'`）
- **計算はすべてクライアントサイド**。サーバーもDBもなく、入力値は外部に送信しない
- ホスティングは **AWS S3 + CloudFront**。デプロイはリポジトリルートの
  `.github/workflows/deploy.yml` が home + tools + games をまとめて行う
  （main → test.hasokon.com/tools/、`v*` タグ → 本番。1タグでサイト全体）

## 技術構成

| 領域 | 選定 | 備考 |
|---|---|---|
| フレームワーク | Next.js 16 (App Router) | `output: 'export'`, `trailingSlash: true` |
| 言語 | TypeScript | **6系に固定**。7系はNext.jsのコンパイラAPI非対応でビルドが落ちる |
| テスト | Vitest | 計算ロジック（純関数）のみを対象 |
| スタイル | 素のCSS（`app/globals.css`） | CSS-in-JSやTailwindは導入していない |
| ホスティング | S3 + CloudFront (OIDC経由でデプロイ) | ルートの deploy.yml |

## ディレクトリ構成

```
app/
  layout.tsx          共通レイアウト（ヘッダ・フッタ・メタ情報）
  page.tsx            トップ（ツール一覧。registryから生成）
  globals.css         全スタイル。ここ以外にCSSを増やさない
  sitemap.ts          registryから自動生成
  contact/            AdSense審査に必要な固定ページ（プライバシーポリシーはサイト全体で
                      home 実体の /privacy.html 1枚。tools/ 側には置かない）
  not-found.tsx       404ページ（out/404.html になる。ToolArt のタイルで全ツールを並べる）
  ToolPreview.tsx     ツール一覧とトップのカードの「結果の形」の絵
  ToolArt.tsx         関連ツール・404 のタイルの絵
  AdUnit.tsx          広告枠。lib/adsense.ts が未設定なら何も出さない
  Analytics.tsx       ページビュー送信。lib/analytics.ts が未設定なら何もしない
  {slug}/
    page.tsx          サーバーコンポーネント（metadata / JSON-LD / 解説 / FAQ）
    Calculator.tsx    'use client' のUI。ロジックは持たせない
    tables.ts         （あるページだけ）本文の早見表・例の行データ。lib の関数を呼んで作る。
                      本文に額を手で書かないため。docs/features/thin-tool-content.md
  _roulette/          ルーレット系ツールのUI（'use client'）
  r/[slug]/           用途別ルーレット。lib/roulette/presets.json から生成（noindex・sitemap 外）
  guide/[slug]/       使い方の記事。lib/roulette/guides.json から生成（noindex・sitemap 外）
lib/
  registry.ts         ツールレジストリ（一覧・sitemapの単一の情報源）
  adsense.ts          AdSenseの設定。ここだけ埋めれば広告が出る
  analytics.ts        GA4の設定。ここだけ埋めれば計測が始まる
  {slug}.ts           計算ロジック（純関数のみ。DOM/Reactに依存しない）
  roulette/           ルーレット系のロジックとデータ（純関数のみ）
tests/
  {slug}.test.ts      lib/{slug}.ts のテスト
docs/CONCEPT.md       コンセプトと方針
```

robots.txt と ads.txt はここにはない。ドメイン統合により、どちらも
ドメイン直下の静的ファイル（リポジトリルートの `home/robots.txt`・`home/ads.txt`）で
一元管理している（basePath 配下からは配信しない）。

**AWSの構成は [hasokon-infra](https://github.com/ke-iwata/hasokon-infra)（Terraform）で一元管理。**
コンソールで直接いじらず、hasokon-infra を変更して `terraform apply` する。

## 設計上の約束

1. **ロジックとUIを分離する** — 計算は `lib/{slug}.ts` の純関数。`Calculator.tsx` は入力と表示だけ。
   これによりロジックがテスト可能になり、UIを壊さず計算式を直せる
2. **制度データは1箇所に集約する** — 料率・金額・等級表はファイル冒頭の定数にまとめ、
   「【データ更新箇所】」コメントを付ける。年1回の更新をそこだけで完結させるため
3. **registry.ts が単一の情報源** — トップ一覧もsitemapもここから生成される。
   ツールを実装したら `ready: true` にする（`false` の間は「準備中」表示でリンクされない）
4. **新しいCSSクラスを増やさない** — `card` / `note` / `adslot` / `tool-card` / `lead` など
   既存クラス + 最小限のインラインstyleで組む
5. **出典を明記する** — 制度・法令に関わるツールは、一次情報へのリンクと最終更新日をページ下部に置く

## ツールの追加手順

1. `lib/{slug}.ts` — 計算ロジックを純関数で実装。JSDocで出典と更新箇所を明記
2. `tests/{slug}.test.ts` — import は `@/lib/{slug}`。一次資料の計算例・境界値・異常値を必ず入れる
3. `app/{slug}/page.tsx` — 構成は
   `<Breadcrumb /> → h1 → p.lead → <Calculator /> → <AdUnit position="below-tool" /> → 解説 → FAQ → <AdUnit position="below-faq" /> → 出典`
   - `metadata` に `title` / `description` / `alternates.canonical`（`${SITE_URL}/{slug}/`）
   - JSON-LD で `WebApplication` + `FAQPage` + `BreadcrumbList`。
     パンくずは `const trail = breadcrumbFor('{slug}')` を作り、
     `@graph` に `breadcrumbList(trail)`、見出しの直前に `<Breadcrumb trail={trail} />`。
     名前は registry から引かれるので手書きしない
     （[docs/features/breadcrumbs.md](../docs/features/breadcrumbs.md)。
     入れ忘れは `tests/jsonld.test.ts` が落とす）
4. `app/{slug}/Calculator.tsx` — `'use client'`。`useState` で入力を持ち、lib の関数を呼ぶだけ
5. `lib/registry.ts` にエントリを追加。**`stage` は公開してよいと決まるまで
   `'preview'`**（一覧・sitemap・llms.txt から外れ、`noindex` が付く。
   仕様は [docs/features/feature-flags.md](../docs/features/feature-flags.md)）。
   `page.tsx` の `metadata` には `robots: robotsFor('{slug}')` を書く
   （書き忘れは `tests/stage.test.ts` が落とす）。
   一覧は `tools` ではなく **`publicTools`** を通す。
   `/tools/llms.txt`（AIアシスタント向けの一覧）も `lib/llms.ts` が `publicTools` から
   生成するので、**`home/llms.txt` に手で足すものは無い**
   （[docs/features/ai-assistant-channel.md](../docs/features/ai-assistant-channel.md)）。
   `updatedAt` には**中身を更新した日**を入れる（sitemap の lastmod になる。ビルド日ではない）
   **新ツールの仕様書には `**公開の期日**：YYYY-MM-DD`（期日が無ければ `**公開の期日**：なし`）の行を必ず書く。**
   週次の gsc-audit が `node scripts/stage-deadline.mjs` で読み、期日を過ぎた `wip` / `preview` を warning に出す。
   行が無い公開待ちは `scripts/test/stage-deadline.test.mjs` が落とす
   （[docs/features/tools-kokai-kijitsu-kire.md](../docs/features/tools-kokai-kijitsu-kire.md) の B）
6. **`public` にするPRで、カードの絵を2枚描く**（どちらも slug をキーに1つ。色は直書きしない）。
   - `app/ToolPreview.tsx`：ツール一覧（/tools/）とトップの大きい絵。**そのツールで出てくる答えの形**を
     340×150 で描く。人によって変わる額は［◯円］の伏せ字（`tests/tool-preview.test.ts`）
   - `app/ToolArt.tsx`：関連ツール・404 の小さいタイルの絵（64×64の2トーン。`tests/tool-art.test.ts`）

   トップのカードは `node scripts/sync-home-card-art.mjs`（リポジトリ直下で）で一覧ページから写す。仕様は [docs/features/card-illustrations.md](../docs/features/card-illustrations.md)
7. `npm test && npm run build` が通ることを確認

## AdSense

設定は `lib/adsense.ts` の1箇所に集約されている。
旧サイト（roulette.hasokon.com）から引き継いだ審査済みアカウントで**配信中**。

- 旧サイトが自動広告のみで運用していたため、`AD_SLOTS` は空のまま。
  スクリプトが入っていれば自動広告は動く
- 手動で広告枠を置きたくなったら、AdSense管理画面で広告ユニットを作って
  `AD_SLOTS` にスロットIDを入れる（`below-tool` = ツールの下、`below-faq` = 解説の下）
- 広告枠は `app/AdUnit.tsx`（`'use client'`）。ページ側は `<AdUnit position="below-tool" />` と書く。
  スロット未設定のときは、開発中のみ破線のプレースホルダを出し、本番ビルドでは何も出力しない
- ads.txt はドメイン直下の `home/ads.txt`（静的ファイル）だけにある。
  パブリッシャーIDを変えるときは `lib/adsense.ts` と `home/ads.txt` の両方を直すこと
- `ADSENSE_CLIENT` を空にすると、スクリプトも広告枠も出力されなくなる
- **AdSenseのscriptは `app/layout.tsx` の `<head>` に生タグで置く**。`next/script` の
  `afterInteractive` だと静的HTMLにpreloadしか出ず、審査でコードを検出されない可能性があるため
- **計算機より上に広告を置かない**（UX悪化 → 直帰率上昇 → 順位下落を避ける。docs/CONCEPT.md 5参照）

## アクセス解析（Googleアナリティクス）

設定は `lib/analytics.ts` の1箇所。`GA_MEASUREMENT_ID` に測定ID（`G-` から始まる）を
入れるだけで有効になり、空の間はスクリプトも計測処理も一切出力されない。

- **判定が2つあるので取り違えないこと**（[docs/features/measurement-hygiene.md](../docs/features/measurement-hygiene.md)）。
  `isAnalyticsEnabled()` は測定IDの有無だけを見る**ビルド時**の判定で、
  gtag.js の `<script>` を出すかどうかを決める（`app/layout.tsx`）。
  `shouldTrack()` は**ブラウザ**での判定で、`MEASURED_HOST`（`hasokon.com`）以外では false。
  `isAnalyticsEnabled()` にホスト条件を足すと、ビルド時に `window` が無いため
  本番のHTMLからも gtag.js のタグが消える
- **test.hasokon.com と localhost では1件も送らない**。GA4の30日分の page_view の3割が
  開発・テスト環境の分で、レポートが使えなくなっていたため。テスト環境で確かめるときは、
  DevToolsで「送られていないこと」を見る
- **`send_page_view: false` にしてある**。`next/link` の移動は通常のページ読み込みを
  伴わないため、gtagの自動送信では2ページ目以降が記録されない。ページビューは
  `app/Analytics.tsx` が `usePathname` の変化を見て送る（初回も含めてこちらに一本化）
- **`page_path` を GA4 に送り返さないこと。** `usePathname()` は basePath（`/tools`）を
  取り除いたパスを返すため、渡すとGA4上のURLが実際のURLと食い違う。`page_location`
  （`window.location.href`）だけで送る。`usePathname` は移動の検知にだけ使う
  （経緯は [docs/features/ga4-page-path.md](../docs/features/ga4-page-path.md)。
  `tests/analytics.test.ts` が回帰を見張っている）
- **ページビューだけでは「開かれたが使われなかった」が分からない**ので、
  主要な操作で `trackToolUse(slug, action)` を呼んでいる（ルーレットを回す・
  サイコロを振る・グループ分けする・変換結果をコピーする）。
  GA4では `tool_use` イベントに `tool` / `action` パラメータが付く形で集計される
- **新しいツールには必ず呼ぶ**（ボタンが無いツールは主要な入力欄の `onBlur`）。入れ忘れは `tests/tool-use-coverage.test.ts` が落とす。
  **入力値は送らない**（action は `input-income` のような項目名だけを文字列で直書きする。
  [docs/features/tool-use-coverage.md](../docs/features/tool-use-coverage.md)）
- **入力が個人や組織を特定しうるツールの共有URL（`?q=…`）は、page_view に載せない。**
  `lib/analytics.ts` の `PRIVATE_QUERY_PARAMS` にパスとクエリ名を足すと、`trackPageView()` が
  `page_location` から外す（サブネット計算の `q`。IPアドレスが入るため。
  [docs/features/subnet-keisan.md](../docs/features/subnet-keisan.md)）。
  「この条件で次を計算する」の受け側（`?salary=&pension=…`）の行は `lib/handoff.ts` の
  `HANDOFF_RECEIVERS` から自動で作るので、受け側を足すときはそちらに1行足す
  （[docs/features/result-handoff-next-step.md](../docs/features/result-handoff-next-step.md)）
- **Cookieを使うのでプライバシーポリシーへの記載が必要**。サイト全体の
  `home/privacy.html` の「アクセス解析について」に記載済み。オプトアウトの案内も置いている

## SNS共有時のサムネイル（OGP画像）

`lib/registry.ts` の `OGP_IMAGE` を `app/layout.tsx` が `openGraph.images` と
`twitter` に渡していて、**全ページが同じ1枚を使う**（`public/ogp.png`）。
仕様は [docs/features/ogp-image.md](../docs/features/ogp-image.md)、
画像の作り方は [design/ogp/](../design/ogp/)。

- **ページ側で `openGraph` を書くと layout の `images` ごと差し替わる**。
  Next.js のメタデータは入れ子のオブジェクトを浅く上書きするため、
  `openGraph: { url: ... }` とだけ書いたページは og:image を落とす。
  ページ固有の画像を持たせるときは `images` も一緒に書くこと
  （`tests/ogp.test.ts` が app/ 配下を走査して見張っている）
- **URLは絶対URL**。`metadataBase` があるので相対でも動くが、
  出力HTMLを目で確かめにくいので値そのものを絶対URLで持つ
- `twitter` は `openGraph` から画像を引き継がない。`card` と `images` を明示する

## よく踏む落とし穴

- **`app/sitemap.ts` には `export const dynamic = 'force-static'` が必須**。
  `output: 'export'` ではこれがないとビルドが落ちる（同種のメタデータルートを
  足すときも同じ）。robots.txt はルート直下の `home/robots.txt` にあり、ここでは生成しない
- **CloudFront に URL書き換え Function が必要**。`trailingSlash: true` のため全ページが
  `{slug}/index.html` というキーで出力される。S3にはディレクトリの概念がなく `/{slug}/` という
  キーは存在しないので、変換しないと全ページ403になる（hasokon-infra の
  CloudFront Function が変換している）。特定ページ向けの対応ではなく全ページ共通
- **TypeScript を 7系に上げない**（上記のとおりビルドが落ちる）
- **Vitest のエイリアス**は `vitest.config.ts` の `resolve.alias` で `@` を解決している。
  `fileURLToPath(new URL('.', import.meta.url))` を使うこと（`__dirname` はESMで未定義）

## コマンド

```bash
npm install
npm run dev      # http://localhost:3000
npm test         # 計算ロジックのテスト（現在1000件）
npm run build    # out/ に静的出力

node scripts/check-sources.mjs   # 最低賃金チェッカーの出典URLの生存確認（手動）
```

`check-sources.mjs` は**CIに入れていない**（外部サイトの都合で落ちるのを避けるため）。
最低賃金の改定作業の前後に手で回す。労働局はPDFを差し替えるとURLが変わるので、
出典は**PDF直リンクではなく報道発表のHTMLページ**を選ぶこと。

## 運用（定期メンテ）

| 頻度 | 作業 |
|---|---|
| 毎年2〜3月（翌年分の祝日が公示されたら） | `lib/nissu-keisan.ts` の `HOLIDAYS` に翌年分を内閣府CSVから写して足し、`HOLIDAY_LAST_YEAR` と `HOLIDAY_UPDATED_AT` を直す（写し間違いは `tests/nissu-keisan.test.ts` が祝日法からの導出と突き合わせて落とす） |
| 毎年1〜6月（翌年分の源泉徴収税額表が出たら・遅くとも夏賞与の前） | `lib/shoyo-gensen-table.ts` の算出率の表（甲欄・乙欄）と `TABLE_YEAR_LABEL` を国税庁「令和◯年分 源泉徴収税額表」の「賞与に対する源泉徴収税額の算出率の表」から差し替え、`tests/shoyo-tedori.test.ts` の突き合わせも新しい PDF で書き直す（令和9年分は公開済み。2027年6〜7月の夏賞与の前に差し替える） |
| 毎年11〜12月（給与法の改正が公布されたら） | 公務員のボーナス：`lib/komuin-bonus.ts` の `TERMS` に次の期の行（期末の月数・勤勉の枠・標準の成績率・`basis`）を足し、`PRE_REVISION` を改正前の月数に差し替える。e-Gov 法令API で給与法（`325AC1000000095`）19条の4②・19条の7②一イと人事院規則9-40（`338RJNJ09040000`）13条①一ハを引く（**内閣人事局の発表や報道の「◯月分」は合計だけで内訳が無いことが多い**。起票時に期末・勤勉の内訳を取り違えた）。`tests/komuin-bonus.test.ts` の期待値も足す（[仕様](../docs/features/komuin-bonus-keisan.md)） |
| 毎年3〜4月 | `lib/kosodate-shienkin.ts` の `FISCAL_YEARS` を確定値に更新（**支援金・働き損・ふるさと納税・賞与の手取りに効く**。`shaho-ryoritsu.ts` の `SHIENKIN_RATE` は**今日を含む年度**の `確定` の率を拾うので、あちらは触らない。`確定` にするときは `source`（公的機関の URL）と `checkedAt` も入れる。年度が始まっても `確定` でなければ `tests/kosodate-shienkin.test.ts` が落ちる。**新しい率が手取り系に効くのは 4/1 以降のビルドから**なので、4月最初のリリースを忘れない。[仕様](../docs/features/kosodate-shienkin-r9-rate.md)） |
| 毎年3月（協会けんぽ）・毎年1〜4月（特別区の国保） | 退職後の健康保険 比較：`lib/shaho-ryoritsu.ts` の `KYOKAI_HEALTH_RATE_TABLES`（47支部の全額の料率。年度つき）に翌年度の表を1つ足し、`lib/taishokugo-kenko-hoken.ts` の `NINKEI_CAP_BY_FY`（任意継続の上限）と `KOKUHO_TABLES`（特別区の国保の4区分）に翌年度を1行ずつ足して `DATA_CHECKED_AT` を進める。足すまでは直前の年度で代用し、画面に「代用」と出る。支援金率はここに書かない（`FISCAL_YEARS`） |
| 毎年3月 | 協会けんぽの料率改定を `lib/shaho-ryoritsu.ts` の `HEALTH_RATE` / `KAIGO_RATE` に反映（子ども・子育て支援金率はここに書かない。上の行を参照）。**保険料率の定義は `lib/shaho-ryoritsu.ts` の1か所だけ**で、`lib/hatarakizon.ts` は同名で re-export しているだけ。**働き損・手取り・ふるさと納税・年末調整・iDeCo・医療費控除の6ツールに効く** |
| 毎年4月 | 雇用保険料率（労働者負担・一般の事業）を `lib/shaho-ryoritsu.ts` の `EMPLOYMENT_RATE` に反映。厚生労働省が毎年出す「令和◯年度の雇用保険料率」のPDF（[令和8年度](https://www.mhlw.go.jp/content/001692566.pdf)）を正とする（令和8年度は 5/1,000。**①労働者負担の欄を見る**。合計の 13.5/1,000 や事業主負担と取り違えないこと）。`tests/hatarakizon.test.ts` が率そのものを固定しているので、直し忘れではなく「直したこと」が差分に出る |
| 令和10年分以後の控除改正時（手取り計算機） | `lib/tedori-keisan.ts` の `TAX_RULES_R7`（改正前との比較対象）を新しい「改正前の年分」に差し替える。控除額そのものは `lib/furusato-nozei.ts`・`lib/nenmatsu-chosei.ts` にあるので、ここには持たない。基礎控除の特例加算42万円は**令和8・9年分だけの時限措置**なので、令和10年分では比較の主題が変わる |
| 公的年金等控除・280万円上限の改正時 | `lib/nenkin-kojo.ts` の表（条文の形：イ・ロ・最低額。**公的年金等控除の表はここだけ**）と `lib/kyuyo-nenkin-kojo.ts` の `CAP`。所得金額調整控除は租税特別措置法**41条の3の11**（旧41条の3の3）。基礎控除の特例加算は令和9年分まで（令和10年分は `basicDeductionIncomeTax()` を年分の引数つきにする） |
| 年金の源泉徴収の基礎的控除額・人的控除の改正時 | `lib/nenkin-gensen.ts` の `BASIC_2026_MONTHLY` / `BASIC_SETTLEMENT_AND_2027`・`PERSONAL_MONTHLY`・`EXEMPT_BELOW`。国税庁「源泉所得税の改正のあらまし」の公的年金等の表を正とする。**令和10年分以後は242万円超が ×25%＋75,000円に変わる**ので、2028年の各回を出すなら年分の引数を足す |
| 生命保険料控除の改正時（23歳未満の扶養の特例の延長も。毎年12月の税制改正大綱を見る） | `lib/seimei-hokenryo-kojo.ts` の `RULES_BY_YEAR`（年分ごとの特例の有無。**令和8・9年分だけ**が特例あり。延長されたら1行足す）と控除額の表（`SHOTOKU_*`・`JUMIN_*`）。国税庁 No.1140 と「令和◯年分 年末調整のしかた」を正とする。年分を上げるときは `DEFAULT_YEAR` と `app/seimei-hokenryo-kojo/page.tsx` の title・本文の「令和8年分」・画面の「2026/12/31時点」も直す |
| 等級表の改定時 | `lib/shaho-grades.ts` の `GRADES`（支援金・傷病手当金・出産手当金・働き損・在職老齢年金の5ツールが参照） |
| 厚生年金の標準報酬月額の上限が改正されたとき | `lib/shaho-grades.ts` の `PENSION_CAP_STAGES`（施行日つき。厚生年金 上限引き上げ計算機が `pensionCapAt(date)` で参照）。**`PENSION_STANDARD_MAX` はまだ 650,000 の1値**で、手取り・賞与手取り・働き損・ふるさと納税・在職老齢年金が参照している。**2027-08 までに施行日つきへ置き換える**（[仕様](../docs/features/kosei-nenkin-hyojun-hoshu-jogen.md)の「置き換えの約束」。基準日はツールごとに決めて引数で渡す） |
| 全被保険者の標準報酬月額の平均額の改定時 | `lib/kenpo-daily-amount.ts` の `SHORT_TENURE_CAP`（被保険者期間12か月未満の上限。**傷病手当金・出産手当金の2ツールに効く**。協会けんぽを正とする。健保組合は別の額を定めている場合がある） |
| 毎年1月下旬（厚生労働省が翌年度の年金額改定を発表したら） | 年金額 改定 計算機：`lib/nenkin-kaitei.ts` の `REVISIONS` に新しい年度の1行を足す（公表値だけ。`status: '確定'`・`source` は厚労省の報道発表。**発表前に見込みの行を入れない**）。新規裁定・既裁定の改定率は4つとも公表値を写し、境目 `existingFromBirthOnOrBefore` を1年進める。`tests/nenkin-kaitei.test.ts` が満額の丸め・組み立てた率との一致・`nenkin-kurisage` の `BASIC_FULL_AMOUNT` との食い違いを落とす（[仕様](../docs/features/nenkin-kaitei-keisan.md)） |
| 毎年度（在職老齢年金） | 支給停止調整額を `lib/zaishoku-rorei-nenkin.ts` の `FISCAL_YEARS` に1行追加（賃金の変動に応じて毎年度改定される） |
| 毎年8月1日（育児休業給付） | `lib/ikuji-kyugyo.ts` の `WAGE_DAILY_MAX` / `WAGE_DAILY_MIN` と支給上限額・下限額（`UNIT_CAP_*` / `UNIT_FLOOR_*` / `SHUSSHOGO_CAP` / `SHUSSHOGO_FLOOR` / `SHUSSHOJI_CAP`）を、厚労省「育児休業等給付の内容と支給申請手続」の改訂版か支給限度額のリーフレットから写し、`LIMIT_LABEL` / `LIMIT_EFFECTIVE_FROM` / `LIMIT_EFFECTIVE_UNTIL` / `DATA_CHECKED_AT` を直す。**失業保険と同じ日に改定されるが別表**（年齢区分が無い）なので、`lib/shitsugyo-hoken.ts` の値を写し合わせないこと。一次情報も基本手当の告示ではなく育児休業給付側から取る。給付率（67%/50%/13%）と180日・28日は法律なので毎年は変わらない。**同じPRで `lib/ikuji-jitan-kyufu.ts`（育児時短就業給付）の `START_WAGE_DAILY_MAX` / `START_WAGE_DAILY_MIN`（同じ表）と支給限度額 `LIMIT_MAX`・最低限度額 `LIMIT_MIN`、`LIMIT_*` / `DATA_CHECKED_AT` も直す**（`tests/ikuji-jitan-kyufu.test.ts` が2本の食い違いを落とす） |
| 毎年8〜10月（最低賃金） | 各労働局の答申 →**決定・公示**を追って `lib/saitei-chingin.ts` の `PREFECTURES` を更新する。**`effectiveOn` には決定公示で確認した日付だけを入れる**（答申文の「最短で」「早ければ」は入れない）。確認できない県は厚労省の別紙の「発効日（予定）」を `plannedEffectiveOn` に入れる（**予定日では「発効済み」にしない**。予定日を過ぎたら `plannedDatePassed` が立ち、UIは日付を引っ込める）。決定公示が確認できたら `plannedEffectiveOn` を `effectiveOn` に移して出典も差し替える。`DATA_CHECKED_AT` も毎回進める。出典は `node scripts/check-sources.mjs` で生存確認する |
| 毎年8月1日（失業保険） | `lib/shitsugyo-hoken.ts` の `BENEFIT_RATE_RULES` / `WAGE_DAILY_MIN` / `BENEFIT_DAILY_MIN` / `TAPER_FROM` を、厚労省が7月末の官報公布後に出す「基本手当日額の計算式及び金額」のPDF（[令和8年8月1日～](https://www.mhlw.go.jp/content/001726936.pdf)）から写し、`RATE_TABLE_LABEL` / `RATE_TABLE_EFFECTIVE_FROM` / `DATA_CHECKED_AT` を直す。**屈折点（80%が終わる額・逓減帯の上端）も毎年動く**ので上限額だけ直さないこと。所定給付日数のテーブルは法律なので毎年は変わらない |
| こどもNISAの政省令・金融庁Q&Aが出たとき | `lib/kodomo-nisa.ts` の冒頭の定数と `DATA_CHECKED_AT`。**600万円が大人の1,800万円の内か・払い出した分の枠が戻るか**が確定したら、ページの「政省令待ち」の文言を直す（[仕様](../docs/features/kodomo-nisa.md)の要確認3・4） |
| 拠出限度額の改定時（iDeCo） | `lib/ideco.ts` の `LIMITS` / `SHARED_FRAME_*` / `INNER_CAP_BEFORE`。加入可能年齢は `JOIN_AGE_LIMIT_*` |
| 税制改正時 | `lib/nenshu-kabe.ts` の `WALL_DEFS` を更新 |
| 税制改正時（住民税の非課税限度額・給与所得控除） | `lib/juminzei-hikazei.ts` の `NENDO_RULES`（年度ごとの給与所得控除・所得税の基礎控除・扶養の所得要件）と `LIMIT_*`・`SPECIAL_LIMIT`・`KYUCHI_RATE`。条文は e-Gov 法令API で地方税法（`325AC0000000226`）の295条・附則3条の3、施行令（`325CO0000000245`）47条の3、施行規則（`329M50000002023`）9条の21を引く。**令和11年度（2028年の収入）は給与所得控除の特例5万円が切れる**ので、その年度を足すときに最低保障を確かめる。`nenshu-kabe` の119万円とは `tests/juminzei-hikazei.test.ts` が突き合わせている |
| 毎年1月1日（ふるさと納税の年分） | `lib/furusato-nozei.ts` の `DEFAULT_TAX_YEAR` を1行上げ、`app/furusato-nozei/page.tsx` の title・description の「令和N年分」を直す（元日以降の CI を `tests/furusato-tax-year.test.ts` が落として知らせる）。新しい年分は `TAX_YEARS` と `SPECIAL_CAP_FIXED`（特例分の定額上限。令和9年分から193万円）に1行ずつ足す。年分の切り替えのラジオは `TAX_YEAR_SELECTOR_UNTIL`（2027-03-15）を過ぎると畳まれる。[仕様](../docs/features/furusato-nozei-r9-kirikae.md) |
| ふるさと納税の年度改定時 | `lib/furusato-nozei.ts` の定数（給与所得控除・基礎控除・所得税の速算表・各控除額）と、`app/furusato-nozei/page.tsx` の**title・description の年表記**（「令和8年分」）。早見表の数値と見出しの年分は `DEFAULT_TAX_YEAR` から生成されるので自動で追随するが、title・description と本文の改正の説明の年の文字列は追随しない |
| 電気料金改定時 | `lib/aircon-denkidai.ts` の単価目安を更新 |
| 2027-03-01 と 2027-05-01 の後（電気・ガス料金支援） | エアコン電気代：`lib/denki-gas-shien.ts` の期間が過ぎたら tools を再リリースする（ビルドで固まる metadata・FAQ の差し替えのため。前週にテスト環境の確認を運営者に依頼）。05-01 後のリリースでは `app/aircon-denkidai/page.tsx` の title・description と registry の説明から「電気代の補助」を外す（暖房の語は残す）。支援が延長・再開されたら `SHIEN_PERIODS` に1行足し、`SHIEN_CHECKED_ON` と境目の日付（`SHIEN_ENDED_FROM`・`SHIEN_ARCHIVED_FROM`）を直す（[仕様](../docs/features/aircon-denkidai-fuyu-hojo.md)） |
| 毎年1月（国民年金保険料の翌年度額が公表されたら） | `lib/kokunen-ikuji-menjo.ts` の `MONTHLY_PREMIUM` に翌年度の月額を1行足し、`DATA_CHECKED_AT` を直す（日本年金機構「国民年金保険料」を正とする）。足すまでは未公表の年度を最新年度の額で概算し、画面に「概算」と出る |
| 毎年1月下旬（国民年金の前納額表が公表されたら） | 前納 計算機：`lib/kokunen-zenno.ts` の `PUBLISHED_ZENNO` に新しい年度の3行（2年・1年・6か月 × 口座振替／現金）を足し、`DATA_CHECKED_AT` を直す（日本年金機構「国民年金保険料の前納」を正とする）。月額は上の `MONTHLY_PREMIUM` から読むので先にそちらを足す。全行を `tests/kokunen-zenno.test.ts` が式と突き合わせる（10円を超えるずれで落ちる）（[仕様](../docs/features/kokunen-zenno-keisan.md)） |
| 相続税の改正時（毎年12月の税制改正大綱を見る） | `lib/sozokuzei-keisan.ts` の冒頭の定数（`BASIC_FIXED`・`BASIC_PER_HEIR`・`BRACKETS`・`SPOUSE_RELIEF_FLOOR`・`SURCHARGE_RATE`・未成年者／障害者控除・非課税枠）と `DATA_CHECKED_AT`。国税庁 No.4152・4155 ほかと e-Gov の相続税法を正とする。**加算する生前贈与の期間はここに持たない**（`lib/zoyozei-keisan.ts` の `TRANSITION`）。総額用の相続人（`LegalHeirs`）と実際の取得者（`Acquirer`）は型を分けてあるので、混ぜないこと |
| 贈与税・相続税の改正時（毎年12月の税制改正大綱を見る） | `lib/zoyozei-keisan.ts` の速算表2本（`GENERAL_BRACKETS` / `SPECIAL_BRACKETS`）・`BASIC_DEDUCTION`・`EXTENDED_EXCLUSION`・精算課税の `SETTLEMENT_*`・加算期間の切り替え日 `TRANSITION`。国税庁 No.4408・No.4161・No.4103 を正とし、`DATA_CHECKED_AT` を進める。`app/zoyozei-keisan/page.tsx` の「この計算に乗らない贈与」の**適用期限**（住宅取得等資金 2026-12-31・結婚子育て 2027-03-31）も同じときに確かめる。**加算されるかは贈与日ではなく相続開始日で決まる**（「2026年内に駆け込むと有利」と読める文言を置かない） |
| 住宅取得等資金の非課税（令和9年度改正法の成立後・2027-04 目安。以後は毎年12月の大綱で見る） | `lib/jutaku-shutoku-shikin.ts` の `MEASURE.extension` を `'outline'`（大綱で決定・成立待ち）→ `'enacted'` に切り替える（2027 年以後の結果の「大綱どおりに成立した場合」の注記が消える）。同じときに `app/jutaku-shutoku-shikin/page.tsx` の title の「延長へ」を「延長」に、description・FAQ の条件の言い回しを外し、2028 年以後の要件（一般新築の建築時期・災害危険区域等・既存住宅の省エネ基準）を足して `R9_UNSUPPORTED_FROM_YEAR` を外す（[段階 2](../docs/features/jutaku-shutoku-shikin-r9-taiko.md)）。期間は `PERIODS`、限度額は `LIMITS`（特定受贈者以外）と `LIMITS_R9_SPECIFIED`。**2026 年の贈与は r6 のまま**（上書きしない）。**延長の見通しを画面に書かない** |
| 減価償却・償却資産税の少額13万円／一括償却26万円（令和9年度大綱。改正政令の公布後・例年3月末。閣議決定後は出典も） | 閣議決定後に `lib/genka-shokyaku.ts` の `TAIKO_R9_URL`（自民党の PDF）を財務省「令和9年度税制改正の大綱」に差し替える。改正政令が公布されたら[段階 2](../docs/features/genka-shokyaku-r9-13man.md)：`SHOGAKU_SWITCH_DATE` と `shogakuLimit(acquiredOn)`・`ikkatsuLimit(acquiredOn)` を足し、`SHOGAKU_LIMIT` / `IKKATSU_LIMIT` の全参照（`calculate`・`shokyaku-shisanzei` の `treatmentFits()`・両 `page.tsx`・`Calculator.tsx`。理由コード `over100k` / `over200k` も）を取得日で切り替える。帯（`TAIKO_R9_NOTICE`、両 lib）と FAQ（`TAIKO_R9_FAQ`）を「決まった適用開始日」の文言に差し替える。償却資産税は地方税の施行年度から。**適用時期が決まる前に13万円で計算しない** |
| 相続登記・相続の期限の改正時（登録免許税の免税措置の延長も） | `lib/sozoku-toki-kigen.ts` の冒頭の定数（`GIMUKA_START`・`KEIKA_SOCHI_DEADLINE`・期間4つ・`MENZEI_DEADLINE`）と `DATA_CHECKED_AT`。法務省「相続登記の申請義務化に関するQ&A」と e-Gov の条文を正とする。**免税措置（租特法84条の2の2第2項。定数 `MENZEI_ARTICLE`）は現行 2027-03-31 まで**なので、毎年12月の税制改正大綱で延長を確かめる。税の期限の繰り下げは `nissu-keisan` の `HOLIDAYS` に乗っているので、祝日を足せば自動で追随する |
| 住所・氏名変更登記の期限の改正時 | `lib/jusho-henko-toki.ts` の冒頭の定数（`JUSHO_GIMUKA_START`・`JUSHO_KEIKA_SOCHI_DEADLINE`・`JUSHO_TOKI_MONTHS`・`JUSHO_KARYO_MAX_YEN`・`TOROKU_MENKYO_PER_PROPERTY`）と `JUSHO_DATA_CHECKED_AT`。法務省「住所等変更登記の義務化に関するQ&A」と e-Gov を正とする。応当日の計算は `sozoku-toki-kigen` の関数を使っているので、ここには持たない |
| 自転車の反則金の改定時 | `lib/jitensha-hansokukin.ts` の `VIOLATIONS`（警察庁の一覧PDFを正とする。自治体サイトには誤りの実例がある）。制度そのものの数値は `SYSTEM` |
| 速度違反の反則金・点数・法定速度の改正時 | `lib/sokudo-ihan.ts` の `FINE_BANDS`（施行令 別表第六）・`pointsFor()`（別表第二）・`speedLimit()`（施行令11条・27条）と `DATA_CHECKED_AT`。e-Gov 法令API で道路交通法施行令（`335CO0000000270`）を引いて写す（警視庁の表は写しなので、食い違ったら施行令を正とする）。**標識の速度は原付には30km/hを超えて及ばない**（標識令 別表第一「最高速度」）ので、`speedLimit()` の `Math.min` を外さないこと |
| 毎年12月（税制改正大綱が出たら）・自動車の税の改正時 | 自動車の税金：`lib/jidosha-zei.ts` の `DISPLACEMENT_CLASSES`（種別割・重課・グリーン化特例）・`KEI_RATES`・`JURYO_RATES`・`ECO_PERIODS`・`JUKA_STATUTORY_UNTIL`（重課の対象の登録日。延長されたら進める）と `DATA_CHECKED_AT`。e-Gov 法令API で地方税法（`325AC0000000226`）の154条・157条・附則12条の3〜12条の4・448条・附則30条、自動車重量税法（`346AC0000000089`）7条、租税特別措置法（`332AC0000000026`）90条の11〜90条の12 を引く。**令和9年度大綱（2026年12月中旬）で EV・PHEV の新しい負担の額が決まり、改正法が成立したら `EV_SURCHARGE_DECIDED` を true にして `EV_SURCHARGE_PER_UNIT` を入れる**（それまでは「未定」を返す）。令和10年度以後の種別割の見直し（重量・環境性能）が決まったら、`shubetsuwari()` に年度つきの表を足す（[仕様](../docs/features/jidosha-zei-keisan.md)） |
| 割増賃金令・労基法37条の改正時（残業代） | `lib/zangyodai.ts` の `PREMIUM_RATES`（時間外1.25・60時間超1.50・法定休日1.35・深夜の加算0.25）と `MONTHLY_OVERTIME_THRESHOLD`。率は**法定の最低限度**なので、就業規則が上回る場合の上書きは持たせていない。深夜は「他の率に +0.25 が乗るだけ」の1項目にしてある（施行規則20条の5割／7割5分／6割と一致する） |
| 通勤手当の非課税限度額の改正時 | `lib/tsukin-teate.ts` の `DISTANCE_BANDS`・`PARKING_CAP`・`TOTAL_CAP`（国税庁「通勤手当の非課税限度額の改正について」とQ&Aを正とする）。確かめただけでも `DATA_CHECKED_AT` を進める。改正前の表（`DISTANCE_BANDS_BEFORE_2026_04`）は令和8年1〜3月分の確認用で、令和9年分の年末調整が済んだら外してよい |
| 食事補助の非課税限度額の改正時 | `lib/shokuji-hojo-hikazei.ts` の `LIMIT_FROM_2026_04` / `LIMIT_BEFORE`・夜食代の `YASHOKU_FROM_2026_04` / `YASHOKU_BEFORE` と `DATA_CHECKED_AT`（国税庁 No.2594・No.2594-1・個別通達 840726/01 を正とする）。**税抜きへの換算は税率ごとに合計してから**（行ごとに直さない）。夜食代の換算の税率が一次情報で示されたら、保留の帯（`judgeYashoku()` の `pending`）を狭める |
| 青色申告特別控除の改正時 | `lib/aoiro-shinkoku-kojo.ts` の `DEDUCTION_R9` / `DEDUCTION_R8` / `PRIOR_REVENUE_LIMIT` と `DATA_CHECKED_AT`。e-Gov 法令API で租税特別措置法（`332AC0000000026`）の25条の2を引く。**0円の区分（2項）は「4項に規定する場合（正規の簿記）に該当しない」人だけ**で、複式簿記の書面・期限後申告は前々年1,000万円超でも10万円。届出書の名称は令和9年3月頃に「65万」→「75万」に変わる予定なので、本文に直書きせず `FORM_PAGE` のリンクにしてある |
| 高額療養費の改正時 | `lib/kogaku-ryoyohi.ts` の `LIMIT_TABLES` に施行月つきの表を1つ足す（令和9年8月の13区分細分化が次） |
| 毎年12月（税制改正大綱が出たら） | セルフメディケーション税制の適用期限を `lib/iryohi-kojo.ts` の `SELF_MED_EXPIRES_AT`（区分ごと）/ `SELF_MED_CHECKED_AT` に反映（令和8年法律第12号で、2027-01-01からスイッチOTCは期限なし・それ以外は2031年12月31日まで）。**大綱だけでは「延長されました」と書かない**（大綱は閣議決定。改正法の成立と施行日を確かめてから）。足切り・上限が変わったら `MEDICAL_THRESHOLD_FIXED` / `MEDICAL_CAP` / `SELF_MED_THRESHOLD` / `SELF_MED_CAP` |
| 就学支援金の限度額改定時 | `lib/koko-jugyoryo.ts` の `SUPPORT_LIMITS`（公立・私立の年額と通信制の1単位あたり）。上限単位数は `UNITS_PER_YEAR_CAP` / `UNITS_TOTAL_CAP` |
| 金商法等改正法の施行日の政令が出たとき（暗号資産の申告分離課税） | 暗号資産の税金：`lib/angoshisan-zeikin.ts` の `SEPARATE_TAX_STATUS` を `'確定'` にし、`SEPARATE_TAX_START_YEAR`（施行日の属する年の翌年）と `SEPARATE_TAX_CHECKED_AT` を直す。`見込み` のまま 2028-01-01 を過ぎると `tests/angoshisan-zeikin.test.ts` が落ちる。住民税5%は地方税法の条文で確かめる。年分を上げる（令和9年分にする）ときは、所得税・住民税は `shotokuzei-keisan`・`juminzei-keisan` を使っているので、あちらの年分の切り替えに合わせる（[仕様](../docs/features/angoshisan-zeikin-keisan.md)） |
| 防衛特別所得税・復興特別所得税の税率・課税期間の改正時 | `lib/boei-tokubetsu-shotokuzei.ts` の `SURTAX_PERIODS`（税率は千分率の整数）。区切りの年（`DEFENSE_START_YEAR` / `RECONSTRUCTION_LAST_YEAR_*`）も同じ場所。**合計2.1%が改正前後で同じ**ことは `tests/boei-tokubetsu-shotokuzei.test.ts` が令和9年分 源泉徴収税額表の別表第四と突き合わせて見張っている。控除額は `lib/furusato-nozei.ts`・`lib/nenmatsu-chosei.ts` にあり、ここには持たない |
| たばこ税率の改正時 | `lib/tabako-zei.ts` の `PHASES` に施行日つきのフェーズを1つ足す（施行日の昇順を保つこと。財務省「たばこ税等に関する資料」・国税庁を正とする）。現行の3段階は2029年4月で終わるので、それ以降の改正が決まるまで追加は不要 |
| 飲食料品1%の法案が動いたとき（成立・否決・施行） | `lib/shohizei.ts` の `FOOD_RATE_2027.status` を `'cabinet-decision'` → `'enacted'` → `'in-force'`（否決なら `'withdrawn'`）に進める。**UIの「成立前です」の印と、`title` / `description` の「（予定）」はこの1つの値から決まる**ので、他を触らない。成立したら `app/shohizei-keisan/page.tsx` の `title` / `description` から「（予定）」が外れることと、**1%の対象範囲が現行の軽減税率の範囲とずれていないか**を条文で確かめる（ずれるとB・Cの両方に効く）。定期購読の新聞は法律案 第2条で対象外（8%のまま）なので `rate2027For()` は `'newspaper-8-bill'` を返す。成立したら条文で同じか確かめる。**「（成立前）」「（法案）」は `pendingNote()` / `billNote()` から作っていて、status を上げれば消える**（直書きは `tests/shohizei.test.ts` が落とす） |
| 軽減税率Q&Aが改訂されたとき | `lib/shohizei-items.ts` の `ITEMS` の `qa`（設問番号）を国税庁「消費税の軽減税率制度に関するQ&A（個別事例編）」と突き合わせ直し、`QA_REVISION` / `ITEMS_CHECKED_AT` を直す。**改訂で設問番号がずれる**ので番号だけ信じないこと。有料老人ホーム等の金額基準（令和8年6月1日から一食730円以下・1日2,190円まで）も同じQ&Aにある |
| 毎年2月上旬（家計調査の前年平均が出たら） | `lib/shohizei.ts` の `KAKEI_CHOSA`（`food` / `eatingOut` / `alcohol` と `year` / `table` / `publishedOn`）を総務省「家計調査（家計収支編）」の「家計の概要」表Ⅰ－１－１から写す。**プリセットは `食料 − 外食 − 酒類` で導出している**ので3つとも写すこと |
| 酒税率の改正時 | `lib/shuzei-kaisei.ts` の `STAGES` に段階を1つ足し、`CATEGORIES` の `ratesPerKl` に同じ `StageId` の行を足す（型が全段階を要求するので書き漏れるとビルドが落ちる）。国税庁「酒税率一覧表」を正とする。現行の3段階は2026年10月で完了するので、それ以降の改正が決まるまで追加は不要 |
| 標準算定方式の改定時（養育費・婚姻費用） | `lib/yoikuhi.ts` の `BASIC_INCOME_RATES` / `LIVING_COST_INDEX` / `INCOME_LIMIT`（裁判所の司法研究を正とする。現行は令和元年12月改定版）。**婚姻費用（`lib/konin-hiyo.ts`）は同じ表を import しているので、ここを直せば両方に効く**。法務省令が変わったら `STATUTORY_SUPPORT_PER_CHILD` / `LIEN_CAP_PER_CHILD` |
| インボイスの経過措置が改正されたとき | `lib/invoice-nozeigaku.ts` の `YEARS`（年ごとに使える特例）・`SPECIAL_RATES`（2割・3割）・`BUSINESS_TYPES`（みなし仕入率）・`PURCHASE_TRANSITION`（7・5・3割控除）。国税庁のインボイス特設サイトとインボイスQ&Aを正とする。**3割特例は2028年分で終わる**ので、それ以降の措置が決まるまで追加は不要 |
| 官公庁の備蓄目安が改定されたとき | `lib/bosai-bichiku.ts` の `STOCK_ITEMS`（農林水産省「災害時に備えた食品ストックガイド」と東京都「東京備蓄ナビ」を正とする）。**係数を直したら `source` と `basis` も一緒に直すこと**。`basis: 'official'` は一次資料に数値そのものが書かれているものだけに使う |
| 毎年10月（厄年）・11-16以降（七五三） | `lib/toshi-iwai.ts` の `YAKUDOSHI_YEAR`（10月に翌年へ）と `SHICHIGOSAN_YEAR`（11-16以降、年内に翌年へ）を1つ上げ、registry の `yakudoshi` / `shichigosan` の `updatedAt` を直す。title・description・早見表はこの定数だけから作られる。`tests/toshi-iwai.test.ts` が「今年か来年」から外れると落とす（[仕様](../docs/features/shichigosan-yakudoshi-hayamihyo.md)の「年の定数と年またぎ」） |
| 宿泊税の新設・改正時（2027-02・2027-04 の施行後と、以後は毎年4月に見直す） | `lib/shukuhakuzei.ts` の `AREAS` の `periods` に施行日つきの期間を1つ足し、`DATA_CHECKED_AT` を進める（確認しただけでも進める）。東京 3% の端数処理・上限を条例で確かめたら `TOKYO_2027` の値と `TOKYO_RATE_DETAILS_CONFIRMED`、沖縄の併課を確かめたら `OKINAWA_SPLIT_CONFIRMED` を直し、`tests/shukuhakuzei.test.ts` の `test.todo` を本テストにする |
| 改正地方税法の公布後（例年3月末。固定資産税の負担調整・新築住宅の減額） | 固定資産税・都市計画税 計算機：`lib/kotei-shisanzei.ts` の `FUTAN_KAGEN_RATE`（令和9〜11年度の下限率。いまは国交省の税制改正概要による仮の25%）を条文の値に直し、`FUTAN_KAGEN_STATUS` を `'enacted'` にする（「改正法の確認待ち」の帯が消える）。`GENGAKU_AREA_RULES`（新築減額の床面積 40〜240㎡ がいつの新築から効くか）も改正後の附則15条の6で確かめる。帯を外すPRで `tests/post-effective-copy.test.ts` に「確認待ち」の文面のエントリを足す（[仕様](../docs/features/kotei-shisanzei-keisan.md)の段階 2） |
| 毎年2月（償却資産税の申告期限の翌日以降） | `lib/shokyaku-shisanzei.ts` の `TITLE_NENDO` を1つ上げ、registry の `shokyaku-shisanzei` の `updatedAt` と `DATA_CHECKED_AT` を直す（期限の翌日以降の CI を `tests/shokyaku-shisanzei.test.ts` が落として知らせる）。免税点（`MENZEITEN`）・標準税率（`STANDARD_RATE_PERMIL`）の改正がないかもこのとき確かめる。[仕様](../docs/features/shokyaku-shisanzei.md) |
| 毎年12月（財務大臣が翌年の平均貸付割合を告示したら） | 延滞税・延滞金：`lib/entaizei.ts` の `AVERAGE_LENDING_RATE` に翌年の1行を足す（次回は 2027-12 に 2028 年）。割合（+1%・+7.3% と本則との低い方）は `ratesFor()` が出すので平均貸付割合だけを書く。国税庁 No.9205 の表で照合する。足し忘れは `tests/entaizei.test.ts` が 12-20 以降に落とす（[仕様](../docs/features/entaizei-entaikin-keisan.md)） |
| 毎年8月末（年賀はがきの発行の報道発表が出たら）・11-01 まで | 郵便料金：`lib/yubin-ryokin.ts` に翌年用の `NENGA_{YYYY}`（販売開始・引受開始・元日に届ける目安・販売終了）を足して `NENGA_SCHEDULES` に並べる。足し忘れたまま 11-01 を迎えると `tests/yubin-ryokin.test.ts` が落ちる（関係のない PR の CI も赤くなる）。料金の値上げの認可が出たら `RATE_TABLES` に `effectiveFrom` つきの表を1つ足し、`tests/post-effective-copy.test.ts` にその日を登録する（[仕様](../docs/features/yubin-ryokin-keisan.md)） |
| 労働基準法の改正案が国会に提出・成立・施行されたとき | 有給休暇 付与日数：`lib/yukyu-fuyo.ts` の `LAW_REFORM`（`status` と `checkedAt`）を進める。FAQ「法改正で変わりますか」の文面はここから組み立てる。付与日数・時効・年5日の義務が変わるなら `GRANT_TABLE` などの定数とテストも直す（[仕様](../docs/features/yukyu-fuyo-nissu.md)） |
| 毎年2月（国立天文台の暦要項が出たら） | 喪中・忌引き・法要 早見：`lib/mochu-kibiki.ts` の `RISSHUN` に翌々年の立春の日を1行足す（寒中見舞いの終わり＝立春の前日）。年賀の日付は郵便料金の `NENGA_SCHEDULES` を使うので、ここには持たない。`NENGA_SCHEDULES` に年を足したのに `RISSHUN` が無いと `tests/mochu-kibiki.test.ts` が落ちる。`NENGA_2028` を足す PR で `tests/post-effective-copy.test.ts` の `mochu-kibiki` の行も `NENGA_2028` に差し替える（[仕様](../docs/features/mochu-kibiki-hayami.md)） |
| 毎年11-15（日の出・日の入り） | `lib/hinode.ts` の `HATSUHINODE_YEAR` を翌年へ1つ上げ、registry の `hinode-hinoiri` の `updatedAt` を直す（次の初日の出の6週前。「初日の出 ◯年」の検索が立つ前）。title・description・FAQ・初日の出の一覧はこの定数だけから作られる。**今の年と比べる検査は入れていない**（元日の CI を止めないため。妥当性は「1/1 の東京の日の出が 6:45〜6:55」で見ている）。庁舎が移転したら `lib/prefecture-capitals.ts` のその県の行を地理院地図の住所検索で取り直す（[仕様](../docs/features/hinode-hinoiri-keisan.md)） |
| 月1回 | Search Console でクエリを確認し、伸びているページを強化 |

記事の定期更新は不要。これは意図的な設計です（[docs/CONCEPT.md](./docs/CONCEPT.md) 参照）。

## 現在の状態と次の一手

- 公開済み: https://hasokon.com/tools/ （S3 + CloudFront。hasokon-home のバケットの tools/ 配下に同期）
- **ツール127本（`kosei-nenkin-jogen`・`kodomo-nisa`・`shukuhakuzei`・`jidosha-zei`・`hotei-chosho`・`entaizei` が `preview`、45本が `wip`（一覧は `lib/registry.ts` の `stage`）。ほかの76本は `public`。
  `inch-cm`（インチ・cm 変換）は新生活の買い替え時期の前、2027-03-15 までに `public` にする（カードの絵・`home/index.html` のカード・`aspect-ratio` の related も同じPRで）。
  `mahjong-tensu`（麻雀 点数計算）は年末年始に卓を囲む時期の前、2026-12-20 までに `public` にする（カードの絵・`home/index.html` のカードも同じPRで）。
  `hiwari-keisan`（日割り計算）はテスト環境で仕様書の「確かめること」を見てから、2027-02-26 までに `public` にする（カードの絵・`home/index.html` のカードも同じPRで）。
  `jido-teate`（児童手当）は次の支給日 2027-02-10 の前、2027-01-31 までに `public` にする（カードの絵・`home/index.html` のカードも同じPRで）。
  `pdf-ketsugo`（PDF 結合・分割）は確定申告の受付 2027-02-16 の前、2027-02-05 までに `public` にする（カードの絵・`home/index.html` のカードも同じPRで）。
  `konin-hiyo-keisan`（婚姻費用）はテスト環境で算定表の升目との突き合わせを確かめたら、2027-01-31 までに `public` にする（カードの絵・`home/index.html` のカードも同じPRで。養育費のページのリンクは `PublicToolLink` なので自動で現れる）。
  `gensen-choshuhyo`（源泉徴収票の見方と検算）は運営者がテスト環境で検算ケースを確かめたら、遅くとも 12-20 までに `public` にする。
  `yukyu-fuyo`（有給休暇 付与日数）は年末の取得調整に間に合うよう 12-01 までに `public` にする。
  `yubin-ryokin`（郵便料金）は年賀状の受付開始 12-20 より前に Bing に拾わせるため、11 月中に `public` にする。
  `entaizei`（延滞税・延滞金）は 2027 年の割合が効き始める年明け、2027-01-15 までに `public` にする（カードの絵・`home/index.html` のカード・既存4ツールの related も同じPRで）。
  `shukuhakuzei`（宿泊税）は東京 3% の端数処理・上限と沖縄の県＋市町村の内訳を確かめ、運営者の確認後 2027-01-15 までに、
  `kosei-nenkin-jogen` は上限額の施行日つきへの置き換えを済ませてから 2027-08-31 までに、`kodomo-nisa` は運営者の J-PlatPat の商標確認のあと 2026-12-15 までに、`shokyaku-shisanzei`（償却資産税）は運営者が柏市・東京都・神戸市の例と同じ額が出ることを確かめたら12月中旬に `public` にする）** /
  用途別ルーレット10本 / 使い方の記事6本
  （この16本は**2026-09-26から `noindex`・サイトマップ外**。Google の登録が戻るまでの措置で、
  `lib/roulette/indexing.ts` と `tests/thin-pages-noindex.test.ts`。戻すかの判断は
  [google-index-recovery.md](../docs/features/google-index-recovery.md) の「経過」に残す）
  （2026-09-19に、公開前だった6本 — `iryohi-kojo`・`taishokukin-tedori`・`shussan-teate`・
  `shohizei-keisan`・`zangyodai-keisan`・`ikuji-kyugyo-kyufu` — をまとめて公開した。
  2026-10-04に、公開条件のそろった8本 — `kokunen-ikuji-menjo`・`ikuji-jitan-kyufu`・`zoyozei-keisan`・
  `jutaku-shutoku-shikin`・`sozoku-toki-kigen`・`jusho-henko-toki`・`shoyo-tedori`・`tsukin-teate-hikazei` — を公開した。
  2026-10-15に、運営者の確認だけが残っていた15本をまとめて公開した。2026-10-17に `genka-shokyaku`・`sokudo-ihan-hansokukin` を公開した。2026-11-03に `yubin-ryokin`・`taishokugo-kenko-hoken`・`shokuji-hojo-hikazei` を公開した。2026-11-15に `mochu-kibiki` を公開した。2026-12-12に `gensen-choshuhyo`・`yukyu-fuyo`・`shokyaku-shisanzei`・`ryori-keiryo` を公開した（喪中はがきの検索の山の前。[kokai-tool-seikaku-2026-11-15.md](../docs/features/kokai-tool-seikaku-2026-11-15.md) の E）。`docs/DECISIONS.md`）
- AdSenseは旧サイトから引き継いだアカウントで配信中（自動広告のみ）
- GA4は計測中（`lib/analytics.ts` に測定ID設定済み。games と同じプロパティ）
- 残り: Search Consoleでのサイトマップ送信、AdSense管理画面へのサイト追加、
  ルートドメイン（home/）にGA4タグを入れるかの判断
- 中長期: 制度改正が出るたびに計算機を追加する（このサイトの本命戦略）

### 制度データの根拠と注意点

- `lib/nenshu-kabe.ts` の金額は**検証済み**（2026年8月）。
  所得税法等の一部を改正する法律（**令和8年法律第12号**・2026年3月31日成立公布）により
  令和8年分から 給与所得控除74万円 / 基礎控除104万円（本則62万＋特例加算42万）となり、
  178万・136万・169万・159万・163万・119万はいずれもこの組み合わせで導出できる。
  なお**国税庁のタックスアンサーは令和7年分の内容のまま**で本改正が未反映なので、
  参照するときに数値が食い違って見えるが誤りではない
- **2026年10月1日に106万円の壁の賃金要件が撤廃される**。撤廃後は金額の壁ではなくなる。
  `WallDef.effectiveFrom` / `effectiveUntil`（暦日）で**施行日を境に自動で切り替わる**ので、
  運営者が手で切り替える作業は不要（切り替え忘れを防ぐための設計。
  経緯は [docs/features/nenshu-kabe-2026-10-wall-removal.md](../docs/features/nenshu-kabe-2026-10-wall-removal.md)）。
  基準日は `KabeInput.asOf`（既定は現在日）。静的書き出しなのでビルド時刻で固定してはいけない。
  `Calculator.tsx` はビルド時刻を初期値にして、マウント後に現在日へ差し替えている
  （サーバ描画とハイドレーションの食い違いを避けるため）
- 加入するかどうかの判定は `evaluateShaho()` が返す。企業規模要件の段階的縮小
  （2027年10月〜2035年10月）は**まだ入れていない**。`effectiveFrom` の仕組みは
  用意してあるので、必要になったら定義を足すだけで済む
- **iDeCoの改正（2026年12月1日施行）は「引き上げ」ではなく「合算ルールへの切り替え」**。
  第2号の上限は `62,000円 −（企業型DCの事業主掛金 ＋ DB等の他制度掛金相当額）`で、
  6.2万円を固定の上限として扱うと企業年金がある人に過大な額が出る。
  施行日の判定は `lib/nenshu-kabe.ts` と同じく暦日の文字列で行い、画面はビルド時刻で
  描画してからマウント後に「開いた日」で評価し直す（`lib/ideco.ts`）。
  新しい額が実際に効くのは2026年12月拠出分（2027年1月引落分）からなので、
  **「いま出せる額」と必ず並べて出すこと**
  （[docs/features/ideco-kyoshutsu-gendogaku.md](../docs/features/ideco-kyoshutsu-gendogaku.md)）
- **養育費は「額の決め方」と「2026年4月の新制度」が別物**。額は裁判所の標準算定方式
  （令和元年12月改定）で、改正民法（令和6年法律第33号）でも変わっていない。
  改正で増えたのは法定養育費（月2万円 × 子の数）と先取特権（月8万円 × 子の数まで）で、
  どちらも法務省令（令和7年法務省令第56号）が額を定めている。
  **法定養育費は2026年4月1日以降に成立した離婚にしか適用されない**（遡及なし。
  先取特権のほうは施行前の取決めでも施行後に生ずる分には及ぶ）。
  **先取特権の上限は月8万円で、取り決めた養育費の全額に及ぶわけではない**。
  この2点は誤解が多いので、画面と解説の両方で独立した見出しにしてある
  （[docs/features/yoikuhi-keisan.md](../docs/features/yoikuhi-keisan.md)）。
  算定表の値を持たず方式を実装しているので、`tests/yoikuhi.test.ts` が
  算定表（表1〜表3）の升目と突き合わせて回帰を見張っている
- **たばこは「加熱式の課税方式見直し」と「税率の引き上げ」が別の改正**。前者は
  紙巻たばこへの本数の換算方法の変更で、2026年4月1日・2026年10月1日の2段階。
  上がり幅が製品の重量と定価で決まるので**一律の金額を出せない**。
  「税額を出してよいか」の判断は `ratesFor(kind, asOf)` に集約してあり、揃う前の加熱式には
  `undefined` を返す（0や紙巻と同額で埋めないこと）。`estimateSpending()` の `rates` は
  **省略できない必須キー**にしてある。既定値を持たせると、画面側が何も書かずに紙巻の税額を
  得てしまうため（実際にそれで加熱式に紙巻の内訳が出る不具合を作った）。後者は
  2027年4月から毎年4月に国たばこ税を1本0.5円ずつ3回で、紙巻・加熱式に共通。
  **増税分は税抜10円/箱だが、たばこ税は消費税の課税対象なので小売価格では11円**。
  将来の小売価格は認可制のため確定せず、画面では必ず「想定」と添える
  （[docs/features/tabako-zei-neage.md](../docs/features/tabako-zei-neage.md)）
- **酒税の2026年10月改正は「一本化」なので、上がるものと下がるものが同時にある**。
  ビール系飲料が1klあたり155,000円に揃うため、ビールは350mlで▲9.10円の**減税**、
  発泡酒（麦芽比率25%未満）・第三のビールは+7.26円、チューハイ等は+7.00円の増税。
  `estimateBurden()` の合計は**マイナスにもなる**ので、絶対値や「増加分だけ」に
  丸めないこと（内訳は `annualIncrease` / `annualDecrease`）。
  第三のビールは税率区分としては2023年10月に発泡酒へ統合済みで、計算機では1つにまとめ、
  早見表には行を残してある。**段階の見出しに「現行」と書かない**（静的書き出しなので
  期間そのものを名前にする）。比較する2つの段階は `BEFORE_STAGE_ID` / `AFTER_STAGE_ID`
  で固定してあり、開いた日で切り替わらない
  （[docs/features/shuzei-kaisei-hayamihyo.md](../docs/features/shuzei-kaisei-hayamihyo.md)）
- **坪・畳は法定計量単位ではない**（面積の法定計量単位は㎡）。1坪 = 400/121㎡ は
  1尺 = 10/33m・1間 = 6尺・1坪 = 1間四方から導ける値で、**分数のまま持ち丸めは表示時だけ**
  （`lib/tsubo-heibei.ts`）。畳は規格ごとに違い、既定は不動産広告と同じ
  「1畳 = 1.62㎡以上」（不動産の表示に関する公正競争規約施行規則）。畳の寸法は
  **mmの整数**で持つこと。メートルの小数で掛けると団地間の1.445㎡が1.44㎡に落ちる
  （[docs/features/tsubo-heibei-jo-henkan.md](../docs/features/tsubo-heibei-jo-henkan.md)）
- **失業保険（基本手当）は「およそ50〜80%」で丸めない。** `lib/shitsugyo-hoken.ts` は
  厚労省「基本手当日額の計算式及び金額」の逓減式をそのまま実装している。
  **60〜64歳だけ逓減帯に算式が2本あり、低いほうを採る**（`y = 0.05w + 12,120×0.4`）。
  片方だけだと賃金日額9,000円あたりで200円ほど過大に出る。給付制限は
  **令和7年4月1日以降の離職なら原則1ヶ月**（「2ヶ月」は旧制度）で、5年内に2回以上の
  自己都合離職と重責解雇は3ヶ月。**教育訓練等による解除は重責解雇には効かない**ので、
  `restrictionFor()` は重責解雇を教育訓練の判定より先に返している。
  **所定給付日数の表（category）・給付制限（reason）・受給資格の被保険者期間の要件は
  独立した3つの軸**で、どれか一つからは導けない（`insuredMonthsRequired()` のコメント参照）
  （[docs/features/shitsugyo-hoken-kihon-teate.md](../docs/features/shitsugyo-hoken-kihon-teate.md)）
- **育児休業給付の上限・下限は、失業保険と同じ日に改定される別表。** 賃金日額の上限
  16,540円は基本手当の30〜44歳の上限額とたまたま同額だが、育児休業給付の表には
  **年齢区分そのものが無い**。`lib/ikuji-kyugyo.ts` が `lib/shitsugyo-hoken.ts` から
  借りていないのはこのため（借りると片方だけ改定されたときに黙ってずれる）。
  **支給日数は原則30日で、休業終了日を含む支給単位期間だけ実日数**（一次情報16頁 ※2）。
  暦31日の最終期間は31日で、ちょうど6ヶ月の育休は通算181日になり最後の1日が50%になる。
  **これは制度どおり**（通算180日を超えた日は50%）なので30日に丸めないこと
  （一度丸めてレビューで差し戻した）。
  **支給単位期間の応当日は必ず休業開始日から数える**（前の期間の末日+1ヶ月で数えると、
  応当日の無い月をまたいだあとズレたままになる）。出生後休業支援給付（+13%・最大28日）の
  対象期間は**産後休業をするかどうか**で8週間・16週間に分かれ、父母のどちらかではない
  （[docs/features/ikuji-kyugyo-kyufu.md](../docs/features/ikuji-kyugyo-kyufu.md)）
- **インボイスは「納税額」より「簡易課税の届出期限」のほうが間違えやすい。**
  原則は「適用したい課税期間の初日の前日」＝個人なら前年12月31日だが、
  2割特例・3割特例からの移行には特則があり、**翌課税期間に係る確定申告期限まで**
  間に合う（平成28年法律第15号の附則51の2⑥・51の3⑤。国税庁 インボイスQ&A 問117）。
  2027年分から簡易課税にするなら2026年12月31日ではなく**2028年3月31日**まで。
  `kaniDeadline()` は原則と特則を必ず両方返す（片方だけ出すと1年損する人が出る）。
  また**3割特例は個人事業者限定で令和9年・10年分の2年間だけ**、
  **第3種（みなし仕入率70%）は3割特例と同率**で「安い」ではない
  （[docs/features/invoice-2wari-tokurei-shuryo.md](../docs/features/invoice-2wari-tokurei-shuryo.md)）
- **退職金の「10年ルール」は、解説記事の要約で実装すると2か所間違える**
  （どちらも税額を多く出す方向。`lib/taishokukin.ts`。
  [docs/features/taishokukin-tedori.md](../docs/features/taishokukin-tedori.md)）。
  iDeCo一時金を先に受け取った場合の重複排除が「前年以前4年内」→**「前年以前9年内」**に
  延びたのは確かだが、**9年内で判定するのは一時金と退職金の「両方」が2026年以後のときだけ**。
  施行令70条1項2号ロが対象の一時金を「令和八年一月一日以後に支払を受けたものに限り」と
  限定していて、2025年以前の一時金は同号イの4年内のまま。**退職金の支払年だけで
  切り替えてはいけない**（`lookbackYearsFor()`）。結果、新ルールで答えが変わる最初の人は
  「2026年に一時金 → 2031年に退職金」。
  もう1つは**重複期間の短縮（70条2項）が「年数の上限」ではなく「期間」**であること。
  前の一時金が当時の控除額に満たなければ「**掛金期間の初日から**◯年を経過した日の前日まで」が
  前の勤続期間等になるので、`min(みなし年数, 実際の重複年数)` にすると、転職前からiDeCoに
  入っていた人で重なっていない部分まで差し引く。**みなし期間と勤続期間の重なりを取り直す**こと。
  重複年数は利用者に聞かず `overlapMonths()` が出す。同じ年に受け取った場合は
  69条1項3号の通算という別の計算なので対象外（画面で断る）。
  **端数は所得税が1円未満切捨て・住民税が100円未満切捨て（市町村民税6%と道府県民税4%を
  それぞれ。地方税法20条の4の2第3項＋第8項）**で、混ぜると100円ずれる。
  **条文は e-Gov 法令API（`340CO0000000096`）で現行条文を引ける**ので、
  改正が絡むときは解説記事ではなくこちらを見ること
- **消費税率は `lib/shohizei.ts` が持つ一次情報で、整数のパーセントで扱う。**
  `waribiki-percent.ts` は `TAX_RATE_STANDARD` / `TAX_RATE_REDUCED` をそこから import している
  （「税率は10%と8%の2つ」という前提が2027年4月の1%で崩れるため、数字を1か所に集めた）。
  **小数で割ってはいけない**：`1100 / 1.1` は二進小数の誤差で `999.9999999999999` になり、
  切り捨てで税抜が999円になる（実際にこれで1円ずれる不具合を作った）。
  `amount × 100 ÷ (100 + percent)` の順で計算すること。丸めの部品（`Rounding` / `ROUNDINGS` /
  `roundBy`）は `lib/rounding.ts` に分けてある（`shohizei.ts` ↔ `waribiki-percent.ts` の
  循環importを避けるため。トップレベルで早見表を作っているので、輪があるとTDZで落ちる）。
  **既定の丸めはツールごとに違う**（消費税は切り捨て・割引は四捨五入）。同じ関数を共有するからと揃えないこと
- **2027年4月の飲食料品1%は「法案提出済み・未成立」**（2026-08-05 に基本方針を閣議決定、2026-10-09 に法案を閣議決定・国会提出）。印を出すかどうかは
  `FOOD_RATE_2027.status` の1つの値だけで決まる。**画面の印は検索結果のスニペットに見えない**ので、
  `title` / `description` にも文字列として「（予定）」を入れてある
  （`tests/shohizei.test.ts` が status と文字列の食い違いを落とす）。軽減額は
  `1 − 1.01 / 1.08 ≒ 6.48%` で**「最大で」の目安**（便乗値上げ・値下げの遅れは織り込まない）。
  給付付き税額控除の給付額は制度設計が未公表なので計算しない。
  **定期購読の新聞は法律案 第2条で1%の対象（別表第一 第一号の飲食料品）に入らない**ので、
  `rate2027For()` は `'newspaper-8-bill'`（8%のまま）を返す（出典は報道ではなく法律案）。
  1%の対象範囲は現行の軽減税率の飲食料品と同じ（法律案 第2条第1項）
  （[docs/features/shohizei-keisan-shokuryohin-1percent.md](../docs/features/shohizei-keisan-shokuryohin-1percent.md)）
- 傷病手当金の端数処理は協会けんぽの実務ベース。健保組合により運用差がある
- **出産手当金の日額は傷病手当金と同一**（健康保険法102条2項が99条2項を準用）。
  日額の計算と `SHORT_TENURE_CAP` は `lib/kenpo-daily-amount.ts` に置き、
  `shobyo-teate.ts` / `shussan-teate.ts` の両方がそこから import する（同じ数字を2か所に置かない）。
  出産手当金で新しいのは「予定日・出産日・多胎から支給期間を出す」部分と一時金の分岐だけ。
  **産前は出産予定日が起点**なので、予定日より遅れた日数はそのまま産前に上乗せされ、
  早いときは日数が変わらず開始日が前にずれる（`tests/shussan-teate.test.ts` が4パターンで見張る）。
  **出産費用の無償化（改正法は2026年6月5日公布・施行日は政令待ち）は、法律名・公布日・
  「施行日は政令で定める」までしか書かない。** 一時金が残るのか・全国一律価格がいくらかは
  一次資料で確認できるまで書かない（`lib/shussan-teate.ts` の `REFORM`）
  （[docs/features/shussan-teate-keisan.md](../docs/features/shussan-teate-keisan.md)）
- **国保の料率の表（`KOKUHO_TABLES`）と年額の計算は `lib/kokuho.ts` だけが持つ。** 国民健康保険料 計算機と
  退職後の健康保険 比較の両方が使う（比較の `lib/taishokugo-kenko-hoken.ts` は import して出し直しているだけ）。
  「特別区の共通基準」は**23区のうち20区**で、中野区・江戸川区は料率が違い、目黒区は介護分の所得割率だけ違う
  （東京都の一覧表。`UNIFIED_WARDS_NOTE`）。普通徴収の各期は**10円未満**切り捨てで端数は6月
  （[docs/features/kokuho-hokenryo-keisan.md](../docs/features/kokuho-hokenryo-keisan.md)）
- 壁ちょうどの年収の扱いは壁ごとに違う（`WallDef.inclusive`）。
  社会保険は「130万円未満」が扶養条件なのでちょうどで該当、税金は超えた分に課税なので非該当

## リリースの約束

ルートの CLAUDE.md を参照。**本番タグは運営者の承認必須**（mainへのpushまでが自律範囲）。
