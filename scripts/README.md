# scripts — 運用の計測スクリプトとデプロイ時の生成

サイトには配信されません（`.github/workflows/deploy.yml` が同期するのは `home/` の中身だけ）。
依存パッケージはゼロで、Node.js 22 以降があれば動きます。

registry（`tools` / `games` の `lib/registry.ts`）の読み取りは
`lib/registry.mjs` に集約してあります。TypeScript をそのまま import できないので
字面から拾っていますが、**同じ読み取りを2か所に書かない**ためのものです。

## gsc-canonical-audit.mjs

旧サブドメイン（`tool` / `game` / `roulette.hasokon.com`）からの
**検索インデックス統合が、どこまで進んだかを数える**スクリプトです。

仕様: [docs/features/search-index-consolidation.md](../docs/features/search-index-consolidation.md)

`/sitemap.xml` に載っている全URLを Search Console の URL検査API にかけ、
Googleが選んだ正規URL（`googleCanonical`）がまだ旧サブドメインを指しているページを数えます。
**この件数が0になったら統合完了**、という仕様書の判定をそのまま機械にやらせるものです。

```bash
# 対象URLの一覧だけ見る（APIを叩かないので認証も不要）
node scripts/gsc-canonical-audit.mjs --dry-run

# 計測する。--out を付けると結果をJSONで残せる
export GOOGLE_SERVICE_ACCOUNT_JSON="$(cat service-account.json)"
node scripts/gsc-canonical-audit.mjs --out baseline-2026-08-10.json
```

出力の例:

```
検査したURL: 86 件

  旧サブドメインが正規URL (legacy) : 12
  新URLが正規URL (consolidated)    : 61
  インデックス未登録 (unindexed)   : 13
  想定外のホスト (foreign)         : 0
  検査に失敗 (error)               : 0

Google側の状態 (coverageState) 別:
  Crawled - currently not indexed: 30
    https://hasokon.com/tools/saitei-chingin/
    ...
  URL is unknown to Google: 91
    ...
  Submitted and indexed: 1
    https://hasokon.com/

旧サブドメインを指したままのURL:
  https://hasokon.com/tools/nenshu-kabe/
    → https://tool.hasokon.com/nenshu-kabe/（最終クロール: 2026-08-07T00:00:00Z）
  ...

統合は未完了。残り 12 件
```

### coverageState 別の内訳と、復旧の判定

仕様: [docs/features/google-index-recovery.md](../docs/features/google-index-recovery.md)

ドメイン統合そのものは済みましたが、**統合先の hasokon.com が Google に
登録されないまま**という別の問題が残っています（2026-09-16 時点で 123件中 1件）。
これを追うために、`legacy` / `consolidated` / `unindexed` の3区分とは別に、
**Googleが返した `coverageState` ごとの件数とURL一覧**を出します。

3区分だけだと、意味の違う2つが同じ `unindexed` に潰れてしまうためです。

| coverageState | 意味 | 読み方 |
|---|---|---|
| `Submitted and indexed` | 登録済み | **これが増えるのが復旧** |
| `Crawled - currently not indexed` | クロールしたうえで「登録しない」と判断された | Google の判断。ページ側の問題 |
| `URL is unknown to Google` | URLの存在を認識していない | 未発見。サイトマップは読まれているのに、ここに居る |

文字列は**Googleが返したまま**数えています（訳しも束ねもしません）。
プロパティの言語設定によって英語にも日本語にもなるので、
Search Console の画面と突き合わせるときはそのまま比べてください。

**復旧の判定は「登録 1 → 増加」を見ます。** 具体的には次の2つが揃ったとき:

1. `Submitted and indexed` の件数が **4週連続で増える**
2. Search Console の表示が **1日 10 を超える**（2026-08-12〜16 の水準に戻る）

`--out` のJSONには `coverageByState` として残るので、週ごとのファイルを並べれば
増減が追えます。逆に、**登録リクエストした URL が2週間たっても
`Crawled - currently not indexed` のまま**なら、仕様書の「原因1（サイト単位の品質判定）」が
ほぼ確定、という見切りかたをします。

### サイトマップがサイトマップ レポートに出ているか

仕様: [docs/features/sitemap-discovery-audit.md](../docs/features/sitemap-discovery-audit.md)

`URL is unknown to Google` は「未発見」ですが、**サイトマップが読まれていれば
起きないはず**のものです。2026-09-19 に Sitemaps API を手で叩いたところ、
`/learn/sitemap.xml`（39 URL）は **Google のサイトマップ レポートに存在すらせず**、
index に並べただけの子がレポートに出ないことがある、と分かりました。
URL検査の結果だけ見ていても気づけないので、監査にも入れてあります。

サイトマップ index を辿って見つけた1本ごとに Sitemaps API を叩き、
**読まれた日・送信URL数・登録URL数**を標準エラーに1行ずつ出します。

```
サイトマップが読まれたかを見ます（Sitemaps API）…
  https://hasokon.com/sitemap.xml：読まれた日 2026-09-14T00:00:00.000Z / 送信 — / 登録 —
  https://hasokon.com/sitemap-home.xml：読まれた日 2026-09-08T19:37:21.507Z（14日より古い） / 送信 2 / 登録 0
  https://hasokon.com/learn/sitemap.xml：サイトマップ レポートに無い（robots.txt 経由の発見はここに出ない）
  レポートに無い／14日より古いサイトマップ: 2 本
```

- 1本でも「レポートに無い」「一度も読まれていない」「最終ダウンロードが **14日**より古い」なら
  **終了コード 1**（統合の未完了と同じ扱い。ジョブは落ちません）
- Sitemaps API の **404 は「このレポートに無い」という答え**なので、
  投げ直さずそのまま `known: false` にします。401/403/5xx は再試行し、
  それでも駄目なら終了コード 2（URL検査は始めません）
- `--out` のJSONには `sitemaps` として1本ずつ残ります

```json
"sitemaps": [
  { "path": "https://hasokon.com/learn/sitemap.xml", "known": false, "lastDownloaded": null, "submitted": null, "indexed": null },
  { "path": "https://hasokon.com/sitemap-home.xml", "known": true, "lastDownloaded": "2026-09-08T19:37:21.507Z", "submitted": 2, "indexed": 0 }
]
```

#### `known` で測れるもの・測れないもの

**このAPIに出るのは「レポートから送信したサイトマップ」と「送信済み index の子」だけです。**

> This report shows only sitemaps that were submitted using this report or the API.
> It does not show any sitemaps discovered through a robots.txt reference or other discovery methods.
> — [Sitemaps report - Search Console Help](https://support.google.com/webmasters/answer/7451001)

つまり **`robots.txt` 経由で見つかったサイトマップは、Google が読んで使っていても
ここには出てきません**。`known` を「Google が読んだか」と読むと間違えます。

| 知りたいこと | 見るもの |
|---|---|
| `robots.txt` に足した経路が効いたか | `coverageByState` の `URL is unknown to Google` に占める **learn の件数が減るか**（`rows` にURLごとの `coverageState` があるので learn だけ数えられます） |
| 仕様書の C（画面からの個別送信）が済んだか・効いたか | `sitemaps` の `known` と `lastDownloaded` |

#### 終了コード 1 は、C を済ませるまで毎週立ちます

**`learn` と `home` の2本**が恒常的に引っかかります。`/learn/sitemap.xml` は個別送信が
無いのでレポートに出ず（`known: false`）、`/sitemap-home.xml` は送信済み index の子として
出てはいるものの読み直しが遅く、最終ダウンロードが 14日より古くなるためです。
仕様書の C をやって2本ともレポートに載れば収まります。
**「1 はふつうの状態」の中身がこのぶん増えた**ことだけ、頭に入れておいてください。

発見経路そのものは `home/robots.txt` に子サイトマップ4本を `Sitemap:` で
直接書いて増やしてあります（index の処理と独立した経路）。
**子を増減したら `home/sitemap.xml` と `home/robots.txt` の両方を直してください**
（`scripts/test/robots-sitemaps.test.mjs` が落ちます）。

### 週1回の自動実行

`.github/workflows/gsc-audit.yml` が**毎週月曜 09:00 JST**に回します
（`workflow_dispatch` で手動実行もできます）。
結果は Actions のログと artifact（90日保持）に残るだけで、
**リポジトリにはcommitしません**。

動かすには Secret `GOOGLE_SERVICE_ACCOUNT_JSON` の登録（運営者作業）が要ります。
**未登録のうちは警告を出して計測を飛ばす**ので、ジョブは緑のままです
（登録するまで毎週失敗のメールが飛ぶのを避けるため）。

登録の手順：リポジトリの **Settings → Secrets and variables → Actions → New repository secret**。
Name は `GOOGLE_SERVICE_ACCOUNT_JSON`、Secret にはサービスアカウントの JSON を
**そのまま貼り付け**ます（下の「認証」のとおり base64 で包んでも読みます）。
登録したら **Actions → GSC audit → Run workflow** で1回手で回し、
artifact（`gsc-audit-<run_id>`）が残ることを確認してください。

終了コード 1（統合が未完了・検査に失敗したURLがある・サイトマップ レポートに
出ていないサイトマップがある）ではジョブを落としません。
いまは 1 がふつうの状態だからです。落とすのは 2（実行できなかった）のときだけです。

### 終了コード

| コード | 意味 |
|---|---|
| 0 | 旧サブドメインを指すURLが0件（統合完了）。`--dry-run` の成功も0 |
| 1 | 旧サブドメインを指すURLが残っている、検査に失敗したURLがある、またはサイトマップ レポートに出ていない／14日より古いサイトマップがある（C を済ませるまでは learn と home の2本で毎週立ちます） |
| 2 | 実行できなかった（認証の失敗、サイトマップを読めない、など） |

「1件でも失敗したら完了とは言わない」ようにしてあります。
403（権限不足）を「legacy 0件」と読み違えると、統合が終わったと誤解するためです。

### いつ回すか

統合の進み（`counts.legacy`）を見るときは、
[search-index-consolidation.md](../docs/features/search-index-consolidation.md)
の「効果の測り方」に沿って、実施前（ベースライン）・1週間後・4週間後の3回です。

登録の復旧（`coverageByState`）を見るいまは、上の週1回の自動実行がこれに当たります。

### 認証

環境変数 `GOOGLE_SERVICE_ACCOUNT_JSON` に、Search Console の閲覧権限を持つ
サービスアカウントのJSONを入れてください（生のJSONでも、base64で包んだものでも読みます）。
使うスコープは `https://www.googleapis.com/auth/webmasters.readonly` の読み取りのみです。

現状 `claude@hasokon-site.iam.gserviceaccount.com` は `https://hasokon.com/` プロパティの
権限しか持っていません。旧サブドメインのプロパティを追加したら、
仕様書の手順3のとおりサービスアカウントにも閲覧権限を付けてください。

### 注意

URL検査APIには **1日2000件 / 1分600件** の上限があります。
123URL（2026-09-16 時点）を週1回なら余裕がありますが、
手で何度も回すときは日をまたいでください。
`--concurrency` の既定値（4）は上限に当てないための値です。

## ga4-ai-channel.mjs

AIアシスタント経由の流入（GA4 の `AI Assistant` チャネル）を週1回数えます。

仕様: [docs/features/ai-assistant-channel.md](../docs/features/ai-assistant-channel.md)

2026-09-24 の計測で 1 → 68 セッションに増えていて、**直近28日で2番目に大きいチャネル**
（全体の約17%）でした。**落ちているチャネルの立て直しではなく、
いま伸びているチャネルへの投資**なので、llms.txt を書き換える前に
「効いたかどうかを毎週見られる場所」を先に作ってあります。

```bash
# 何を投げるかだけ見る（APIを叩かない）
node scripts/ga4-ai-channel.mjs --dry-run

# 計測して結果を残す
GOOGLE_SERVICE_ACCOUNT_JSON="$(cat sa.json)" \
  node scripts/ga4-ai-channel.mjs --out ga4-ai-$(date -u +%Y-%m-%d).json
```

出すのは次の3つです。

- `AI Assistant` のセッション数（直近28日と、その前の28日・増減・全体に占める割合）
- チャネル別・参照元別（上位）の内訳
- **AI 経由のランディング上位5件。** AI に選ばれているページと検索で読まれているページは
  別物（2026-09 時点の1位は大富豪、2位はインターバルタイマー）なので、
  ここが動いたら llms.txt の書き方を見直す材料になります

認証は `gsc-canonical-audit.mjs` と同じサービスアカウント（`GOOGLE_SERVICE_ACCOUNT_JSON`）で、
スコープだけ `analytics.readonly` に替えています。**新しい権限は要りません。**
週1回の実行は `.github/workflows/gsc-audit.yml` に相乗りしています
（GA4 側が失敗しても Search Console の計測は落としません）。

終了コードは 0（計測できた）と 2（実行できなかった）だけです。
**権限が無いときに「AI経由0セッション」と読めてしまわないよう、失敗は必ず2で返します。**

### 読むときの注意

`sessionSource: google` を「Google 検索が回復した」根拠にしないでください。
Search Console の表示回数がほぼゼロなのと食い違っており、Discover や
アプリ内ブラウザが混ざっているとみられます。判断には Search Console の実数を使います。

## ga4-custom-definitions.mjs

GA4 のカスタム定義（ディメンション・指標）が、**登録する一覧のとおりに登録されているか**を見ます。

仕様: [docs/features/ga4-custom-definitions.md](../docs/features/ga4-custom-definitions.md)

`tool_use` の `action` や `web_vitals` の `metric_name` は、GA4 の管理画面でカスタム定義に
登録しないと Data API でも探索でも読めません。**登録した日から先しか溜まらない**ので、
登録漏れを週1回の監査で warning に出します。

```bash
# 登録する一覧だけ見る（APIを叩かない）
node scripts/ga4-custom-definitions.mjs --dry-run

# GA4 のメタデータ API と突き合わせる
GOOGLE_SERVICE_ACCOUNT_JSON="$(cat sa.json)" node scripts/ga4-custom-definitions.mjs
```

- **登録する一覧は `ga4-custom-definitions.json`**（11 ディメンション＋1 指標）。運営者はこの表を上から
  GA4 の管理画面（管理 → データの表示 → カスタム定義）で登録します。登録しないもの（`metric_id` など）は
  `ignored` に理由つきで並べてあります
- メタデータ API（`properties.getMetadata`）で `customEvent:<パラメータ名>` を探し、
  **ディメンションはディメンション側、指標は指標側にあるときだけ**登録済みと数えます
- スクリプトは読むだけで、登録はしません（Admin API で登録するにはサービスアカウントの権限を
  広げる必要があり、仕様書で「やらない」としています）
- 週1回の実行は `.github/workflows/gsc-audit.yml` に相乗りし、表（✓／✗）は Job Summary に出ます

終了コードは 0（全部登録済み）・1（未登録あり。`::warning::` を出す）・2（実行できなかった）です。
ワークフローではどれもジョブを落としません。

**送るパラメータを増やすときは、この JSON に登録するか `ignored` に入れてください。**
`test/ga4-custom-definitions.test.mjs` が、`{tools,games,learn}/lib/analytics.ts`・`home/analytics.js`
（`*Params()` の戻り値・`*Params` インターフェース・送信の呼び出し）と
`{tools,games,learn}/app/**` の `trackToolUse(` の第 3 引数からキーを字面で拾い
（`lib/analytics-params.mjs`）、一覧にも `ignored` にも無いキーがあれば落とします。
`from` / `to` のような汎用名は既存の `tool_learn_click` / `learn_tool_click` の分だけで、
新しいイベントでは `from_chapter` のように意味の分かる名前を使います。

## release-gap.mjs

「直したのに本番が古い」を数えます。最後の `v*` タグ（＝本番の最終リリース）以降に
main に入った `feat:` を、本番で見えるものに効くかどうかで分けて出します。

仕様: [docs/features/honban-release-gap-2026-11-16.md](../docs/features/honban-release-gap-2026-11-16.md) の B

```bash
# 全履歴とタグが要る（shallow だと数えずに警告だけ出す）
git fetch --unshallow --tags origin main   # clone が浅いときだけ
node scripts/release-gap.mjs
node scripts/release-gap.mjs --max-days 7   # warning のしきい値を変える
```

| 区分 | 判定 |
|---|---|
| `public-fix` | 公開中のものに効き、**件名**に「正確さ」「誤り」「ずれ」「条文」を含むか、**仕様書の優先度**が誤りの修正を示す（下） |
| `public-update` | 件名は当たらないが、公開中のものに効く（`home/`・`learn/` の本文を含む） |
| `deps` | `package.json` / `package-lock.json` だけ |
| `unlisted` | `wip` / `preview` の slug だけ（本番に出しても一覧には出ない） |
| `other` | どれにも効かない（`scripts/`・`docs/`・テストだけ など。0 本なら出さない） |

「誤りの修正」かどうかは、件名と仕様書の優先度の **OR** です
（仕様: [docs/features/honban-release-gap-2026-11-30.md](../docs/features/honban-release-gap-2026-11-30.md) の B）。

- コミット本文の行頭の `仕様: docs/features/<name>.md`（最初の 1 本）から仕様書を引き、
  **コミットした時点の**版（`git show <sha>:<path>`）の最初の `**優先度：…**` の太字の中を読む
- 先頭が `高` か `最優先` で、`誤`（誤り・誤った）か `正確`（正確さ・正確な）を含めば `public-fix`
- `A は高、B は中` のように区分ごとに分けた行は判定しない（件名に任せる）。
  `仕様:` 行が無い・仕様書が読めないときも件名の判定だけ
- public-fix の行には根拠（`件名` か `仕様書の優先度`）を添える

「公開中のものに効く」はファイルの置き場所の字面だけで決めます（import はたどりません）。

- `app/<slug>/` と、名前が slug で始まる `lib/<slug>*.ts`・`lib/<slug>/` は、その slug の `stage` に従う
- slug に結びつかない `app/`・`lib/`・`public/` の**既存**ファイルは、安全側で公開中扱い
- そのコミットで**新しく足した**共通ファイルと、台帳（`lib/registry.ts`・`ToolIcon.tsx` /
  `GameIcon.tsx`・`globals.css`）は、同じコミットの他のファイルに従う。
  公開前のものを足す PR はほぼ必ずここを触るので、これを安全側に倒すと `unlisted` が全部
  `public-update` に化けるためです（台帳だけを触ったコミットは公開中扱い）

`public-fix` が `--max-days`（既定 3 日、`scripts/lib/release-gap.mjs` の `DEFAULT_MAX_DAYS`）を
超えて本番に届いていなければ `::warning::` を出します。**終了コードは 0 のまま**で、
自動リリースもしません（リリースは運営者の判断。CLAUDE.md「リリースの約束」）。
週1回の実行は `.github/workflows/gsc-audit.yml` に相乗りしていて、本文は Job Summary に出ます
（チェックアウトは `fetch-depth: 0`）。定時の企画ルーチンも、起動時にこれを回せば同じ数字で知らせられます。

終了コードは 0（数えた・shallow で数えられなかった）と 2（git や registry が読めなかった）です。

## bing-search-stats.mjs

Bing の検索パフォーマンス（表示回数・クリック・検索語・ページ）を週1回残します。

仕様: [docs/features/bing-search-performance-audit.md](../docs/features/bing-search-performance-audit.md)

2026-09-28 の計測で、Search Console は4プロパティ合計で28日に表示1回、GA4 の
Organic Search は 358 セッションのうち 319 が bing でした。**「どの語で・どのページが」
出ているかの実測値は Bing にしかない**ので、画面作業をやめて API で毎週取ります。

```bash
# 何を投げるかだけ見る（APIを叩かない。キーは伏せる）
node scripts/bing-search-stats.mjs --dry-run

# 計測して結果を残す
BING_WEBMASTER_API_KEY=... \
  node scripts/bing-search-stats.mjs --site https://hasokon.com/ --out bing-$(date -u +%Y-%m-%d).json
```

出すのは次の3つです（`GetRankAndTrafficStats` → `GetQueryStats` → `GetPageStats`）。

- サイト全体の表示回数とクリック。点の間隔が1日なら直近7日・28日、週単位なら28日だけ
  （見出しに粒度を書きます。週の点から「7日」は作りません）
- 上位の検索語。**表示5回以上のものを上位20件まで。** それより細かい行は `--out` の JSON にも残しません
  （このリポジトリは public で、Actions のログと artifact は誰でも見られます。
  検索語には人名など個人に関わる語がまれに混ざるため）
- 上位のページ20件。GA4 の `pagePath` と突き合わせやすいよう、`hasokon.com` からの相対パスにします

**API キーは URL のクエリに載るので、エラー文・`--dry-run` のどこにも出しません**（`apikey=***`）。
週1回の実行は `.github/workflows/gsc-audit.yml` に相乗りしていて、Bing が失敗しても
Search Console・GA4 の計測は落としません。`BING_WEBMASTER_API_KEY` が未設定の週は警告だけ出して飛ばします。

終了コードは 0（計測できた）と 2（実行できなかった）だけです。3本のうち1本でも取れなければ 2 で、
取れた本は表に出します。**「0件」（登録直後はふつう）と「取れなかった」は表で区別します。**

## indexnow-submit.mjs

**更新したURLを IndexNow に通知する**スクリプトです。本番デプロイ（`v*` タグ）の
最後に `.github/workflows/deploy.yml` から動きます。

仕様: [docs/features/indexnow.md](../docs/features/indexnow.md)

IndexNow は Bing・Yandex・Naver・Seznam・Yep が共同で受け付ける更新通知で、
1つのエンドポイントに送れば参加エンジン全部に共有されます（Googleは参加していません）。
**「変更したURLの通知」**なので、変わっていないURLは送りません。
デプロイ前に取っておいた本番サイトマップ（`--before`）と、いま同期するサイトマップ（`--after`）を
`<loc>` ＋ `<lastmod>` で突き合わせ、**新規または `lastmod` が動いたURLだけ**を送ります
（`lastmod` は registry の `updatedAt` から出ているので、既存の
「内容を変えたら `updatedAt` を上げる」運用にそのまま乗ります。
`home/sitemap-home.xml` だけはビルド工程が無いので手で上げます）。

```bash
# 送る予定のURLと本文だけ見る（POSTしない）
node scripts/indexnow-submit.mjs \
  --key-file home/bd59c05dafed335478f48aefb1c0ec57.txt \
  --before /tmp/sitemaps-before --after /tmp/sitemaps-after --dry-run
```

- **「後」側は `--after` のファイルから読みます。** 配信中のサイトマップをHTTPで取ると、
  CloudFront の無効化が終わる前だとデプロイ前と同じものが返り、差分が0件になって
  **黙って送り漏れます**（無効化の完了待ちは権限不足やタイムアウトで飛びうる）。
  `--after` を渡すとサイトマップのGETは1回も飛びません
- **鍵は `home/<key>.txt` の1か所だけ**です。`deploy.yml` にも Secrets にも同じ値を
  複製しません（2か所がずれた瞬間に全送信が403になり、しかも下の終了コードのとおり
  誰も気づけません）。スクリプトは鍵をこのファイルから読み、
  **中身＝ファイル名（拡張子を除く）**でなければ実行しません
- **前のサイトマップが取れなかったとき（初回・取得失敗）は全件送ります。**
  送り漏れ側には倒しません

### 終了コード

| コード | 意味 |
|---|---|
| 0 | 送信した／送る対象が0件だった／**送信に失敗した** |
| 2 | 実行できなかった（引数の誤り、鍵ファイルを読めない・中身がファイル名と違う） |

通知は「あれば嬉しい」であってデプロイの成否ではないので、**送信の失敗では落としません**。
代わりに `::warning::` のワークフロー注釈を出します（終了コード0でもActionsの画面で見えます）。
デプロイ側の該当ステップは `continue-on-error: true` なので、鍵の取り違え（2）でも
リリースは止まりません。

## cf-logs-crawlers.mjs

CloudFront のアクセスログ（標準ログ v2）を手元で数え、**クローラーの挙動**を表にします。

仕様: [hasokon-infra/docs/features/cloudfront-access-logs.md](https://github.com/ke-iwata/hasokon-infra/blob/main/docs/features/cloudfront-access-logs.md)
（ログの配信設定は hasokon-infra #15。本番と旧サブドメイン3面のログが
S3 バケット `hasokon-cloudfront-logs` に JSON で届きます。IP・Cookie・クエリは記録していません）

URL検査API（`gsc-canonical-audit.mjs`）は「最終クロール日時」を1URLに1つしか返しません。
**Googlebot が1日に何回・どのURLを取りに来て何を返されたか**は、このログでしか分かりません。
[google-index-recovery.md](../docs/features/google-index-recovery.md) の「見切り」
（本文を厚くする方向へ切り替えるか）と、旧サブドメインの301をいつ外すかの判断に使います。

```bash
# 1. ログを手元に落とす（配信は最大12時間遅れる）
aws s3 sync s3://hasokon-cloudfront-logs/ ./cflogs --quiet

# 2. 直近14日を数える。--out で JSON も残せる
node scripts/cf-logs-crawlers.mjs --dir ./cflogs --days 14 --out cflogs-$(date -u +%Y-%m-%d).json
```

出すのは次の5つで、Markdown の表なので仕様書の「経過」にそのまま貼れます。

1. **クローラー別の日次リクエスト数。** UA と ASN の両方が一致したものだけを本物と数えます
   （Googlebot は ASN 15169、bingbot は 8075）。UA だけ名乗っているものは `-spoof` として別の列
2. **Googlebot が取りに来たURLの上位と、`/tools/r/*`・`/tools/guide/*` の比率**（復旧計画の B の判断材料）
3. **旧サブドメイン3面への要求数と外部の参照元**（301 解除の判断材料）
4. **404 になったパス**（`root-path-legacy-redirects` で救い漏れたもの）
5. **HTML の `x-edge-result-type`**（キャッシュヒット率）

終了コードは 0（集計できた）と 2（ディレクトリが無い・ログが1件も無い）だけです。
ログには IP が無く、このスクリプトも IP を扱いません（`test/cf-logs.test.mjs` が見張っています）。

## build-test-home.mjs

**テスト環境に配るときだけ**、トップ（`home/index.html`）の一覧に
公開前（`stage` が `public` 以外）のツール・ゲームを足すスクリプトです。

仕様: [docs/features/test-home-unreleased.md](../docs/features/test-home-unreleased.md)

`home/` にはビルド工程が無く `stage` が効かないため、公開前のものを見るには
URLを直接打つしかありませんでした。デプロイ時に差し込むことで、
テスト環境のトップからも辿れるようにしています。

```bash
# 手元で結果を見る（コピーに対してかける。home/index.html を直接書き換えない）
cp home/index.html /tmp/index.html && node scripts/build-test-home.mjs --file /tmp/index.html
```

- 未公開のカードは**破線の枠・フラスコのアイコン・「本番未公開」の印**が付きます
- `.quicknav` の件数は差し込み後の枚数で数え直します
- 同じファイルに2回かけても増えません

**生成結果を `home/index.html` にcommitしないでください。** 本番のトップから
`noindex` のページへリンクすることになります（`test/build-test-home.test.mjs` が落とします）。

## sync-home-card-art.mjs

トップ（`home/index.html`）のカードの絵とタイルの色を、tools / games の
**ビルド結果**から写すスクリプトです。一覧ページ（`tools/out/index.html`・`games/out/index.html`）の
大きい絵（「結果の形」「遊んでいる画面」）を写します。原本は `tools/app/ToolArt.tsx` と
`games/app/GameIcon.tsx` の `BOARD` で、このスクリプトは原本を書き換えません。

仕様: [docs/features/card-illustrations.md](../docs/features/card-illustrations.md)

```bash
(cd tools && npm run build) && (cd games && npm run build)
node scripts/sync-home-card-art.mjs
```

- カードの `<a class="card">` の `style` と `.card-icon` の中身だけを差し替えます。何度かけても同じ結果です
- 一覧に無いカード（公開前・削除済み）が残っていれば終了コード1、一覧から絵を拾えなければ2
- ツールやゲームのカードをトップに足したら、足したあとに回してください

## テスト

```bash
node --test "scripts/test/*.test.mjs"
```

ネットワークもGoogleの認証情報も使いません（すべて差し替えて動かしています）。
`.github/workflows/test.yml` で push 時にも走ります。

`test/indexnow-submit.test.mjs` の末尾だけは、スクリプトではなく
**`home/` の鍵ファイル**（1枚あるか・中身がファイル名と一致するか・`deploy.yml` が
それを指しているか）を見ています。用途の分からない1枚は消されやすいためです。

次の6つだけは scripts/ 自身のテストではありません。home/ とリポジトリ直下の
生成物はビルド工程を持たず npm も vitest も無いので、
リポジトリ唯一の `node --test` にここで相乗りしています。

- `test/home-analytics.test.mjs` … **`home/analytics.js`（ポータルのアクセス解析）**。
  仕様は [docs/features/measurement-hygiene.md](../docs/features/measurement-hygiene.md)
- `test/ogp.test.mjs` … **OGP画像の実ファイルと home のOGPタグ**。
  仕様は [docs/features/ogp-image.md](../docs/features/ogp-image.md)、
  生成スクリプトは [design/ogp/](../design/ogp/)
- `test/llms-txt.test.mjs` … **`home/llms.txt`（AIアシスタント向けのサイト案内）**。
  個々のツール・ゲーム・章の行は各アプリ（`{tools,games,learn}/lib/llms.ts`）が
  registry / curriculum から生成するので、ここで見張るのは
  **`home/llms.txt` が入口だけの案内板であり続けること**です
  （個々の行と日付を持たない・子ファイル3本を指している）。
  仕様は [docs/features/llms-txt.md](../docs/features/llms-txt.md) と
  [docs/features/ai-assistant-channel.md](../docs/features/ai-assistant-channel.md)
- `test/manifest-icons.test.mjs` … **「ホーム画面に追加」用アイコンの実ファイル**と
  生成スクリプト。仕様は
  [docs/features/games-pwa-manifest.md](../docs/features/games-pwa-manifest.md)、
  生成スクリプトは [design/manifest-icons/](../design/manifest-icons/)
- `test/home-card-art.test.mjs` … **トップのカードの絵とタイルの色**。
  `sync-home-card-art.mjs` の写し忘れ（古い線画・地色なし）と、ツールの分類と色のずれを落とします。
  仕様は [docs/features/card-illustrations.md](../docs/features/card-illustrations.md)
- `test/sitemap-home-lastmod.test.mjs` … **`home/sitemap-home.xml` の `lastmod` が
  据え置かれていないか**。`git log` で各HTMLの最終変更日を見て、それより古ければ落とします。
  IndexNow は `lastmod` が動いたURLだけを Bing へ送るので、据え置きは黙った不送信になります。
  仕様は [docs/features/sitemap-lastmod-guardrail.md](../docs/features/sitemap-lastmod-guardrail.md)

  **このテストだけは git の履歴を必要とします。** 浅いクローン（`--depth 1`）では
  「全ファイルが今日変更された」ことになるため、判定できないと明示して落とします。
  `.github/workflows/test.yml` の checkout は `fetch-depth: 0`、手元で落ちたら
  `git fetch --unshallow` を。

## stage-deadline.mjs

公開待ち（`stage` が `public` 以外）の tools の「公開の期日」を見張る。
仕様: [docs/features/tools-kokai-kijitsu-kire.md](../docs/features/tools-kokai-kijitsu-kire.md) の B

```bash
node scripts/stage-deadline.mjs
node scripts/stage-deadline.mjs --today 2027-01-05   # 日付を差し替えて見る
```

- registry のコメント `仕様: docs/features/<name>.md` から仕様書を開き、`**公開の期日**：YYYY-MM-DD`
  （期日が無ければ `なし`）を読む。期日切れ・14日以内・それより先・行が無い・書式違いに分ける
- 期日切れがあれば `::warning::`。**終了コードは 0 のまま**（期日を過ぎて出さないのは運営の判断でありうる）。
  `stage` を自動で上げることはしない
- 週次の `.github/workflows/gsc-audit.yml` が回し、本文を Job Summary に出す
- 行が無い新しい公開待ちは `scripts/test/stage-deadline.test.mjs` が CI で落とす
  （registry に自分の仕様書が無い既存の 5 本は `scripts/lib/stage-deadline.mjs` の `MISSING_ALLOWLIST`）
