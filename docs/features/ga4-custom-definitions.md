# GA4 のカスタム定義が 0 件のまま 3 か月 — `tool_use` 16,504 件・`web_vitals` 10,553 件を「どの操作か」「どの指標か」で一度も読めていない。登録する一覧をリポジトリに持ち、週次で登録漏れを warning に出す

**状態**：B・C 実装済み（2026-12-29、自動実装ルーティン・セッション `session_012RoU2J3kuwvp1W1979kBjX`。A の画面登録は運営者作業待ち。登録が済めば週次の `gsc-audit.yml` の warning が消える）／提案（2026-12-29 起票。セッション `session_012RoU2EhMju3K29fXDAVJwB`。定期の企画ルーティン。**同日の企画レビュー（#687 のコメント。レビュアー `session_012RoU2HFpvDbFtYQzAwctRv`）の要修正（C で拾う範囲：`*Params()` の戻り値・インターフェースと `trackToolUse` の第 3 引数）と任意 2 点（`metric_value` は `metric_name` で絞って読む・汎用名を使い回さない）を反映**。**このPRは仕様書だけで、コードは触っていない**）
**優先度：高（計測の土台。カスタム定義は登録した日から先しか溜まらず、遅れた日数ぶんのデータは二度と取れない）**
**着手条件**：なし（A は運営者の画面作業 5 分。B・C は `scripts/` だけで直せる）
**公開条件**：B・C は main にマージした時点で週次の `gsc-audit.yml` で動く（サイトの見た目は変わらない。`v*` タグは要らない）
**対象**：`scripts/ga4-custom-definitions.json`（新規・登録する一覧）・`scripts/ga4-custom-definitions.mjs`（新規）・`scripts/lib/ga4.mjs`（メタデータ API の読み取りを1関数足す）・
`.github/workflows/gsc-audit.yml`（1ステップ足す）・`scripts/test/ga4-custom-definitions.test.mjs`（新規）・`scripts/README.md`
**起票**：2026-12-29
**関連**：[web-vitals-phantom-sessions.md](./web-vitals-phantom-sessions.md)（D：カスタム定義の登録。2026-09-29 から「運営者作業待ち」）・
[mobile-lighthouse-third-party.md](./mobile-lighthouse-third-party.md)（E：`web_vitals` の送信）・
[desktop-one-screen-card-games.md](./desktop-one-screen-card-games.md)（`action` の登録を「実装より先に」と求めた）・
[tool-use-coverage.md](./tool-use-coverage.md)・[result-handoff-next-step.md](./result-handoff-next-step.md)（`link_source`）・
[freecell-asobiyasusa.md](./freecell-asobiyasusa.md)・[measurement-hygiene.md](./measurement-hygiene.md)

---

## 背景と根拠

### 計測値（GA4 Data API・プロパティ 548154955、2026-12-29 取得）

**メタデータ API（`properties/548154955/metadata`）で `customDefinition: true` のディメンション・指標は 0 件。**
2026-09-29 の確認（[web-vitals-phantom-sessions.md](./web-vitals-phantom-sessions.md) の「背景」）から何も変わっていない。

**2026-09-28〜12-28 に届いたイベント（パラメータは送っているが、どれも Data API・探索で読めない）**

| イベント | 件数 | ユーザー | 送っているパラメータ | 読めないと困ること |
|---|---|---|---|---|
| `tool_use` | **16,504** | 1,066 | `tool`・`action`（tools は `category`・`rows` も） | 「遊び始めた（`start`・`first-move-*`）」と「勝敗・クリア」「ヒント」「ドラッグ失敗（`drag-miss`）」を分けられない |
| `web_vitals` | **10,553** | 3,259 | `metric_name`・`metric_rating`・`metric_value`・`metric_id` | LCP・INP・CLS の値も良否も1件も見られない（送り始めた目的そのもの） |
| `portal_click` | 51 | 18 | `destination` | ホームのどのカードが押されたか分からない |
| `related_click` | 12 | 10 | `from_tool`・`to_tool`・`link_source` | 「関連ツール」と 12-24 に入れた「次を計算する（`handoff`）」の効きを比べられない |
| `tool_learn_click` / `learn_tool_click` | ― | ― | `from`・`to` | ツール⇄学ぶの往来の向きが分からない |

**ページ別の件数（`pagePath`）までは読めるので、いままでの仕様書はそれで代用してきた。**
ただしそれでは足りない場面が、直近だけで 3 つある。

1. **フリーセル**：12-12 のリリース（v1.33.0）で自動送り・ヒント・最初の1手の案内を本番に出した（[freecell-asobiyasusa.md](./freecell-asobiyasusa.md)）。
   直近 28 日（11-30〜12-27）でも **`/games/freecell/` を見た 29 人のうち `tool_use` を送ったのは 4 人**（1 表示あたりの滞在約 7 秒）。
   その 4 件が「1 手目（`first-move-*`）」なのか「ドラッグの失敗（`drag-miss`）」なのか「ヒント」なのかが分からず、**次に何を直すかを決められない**
2. **大富豪**：[desktop-one-screen-card-games.md](./desktop-one-screen-card-games.md) は `begin-*` の割合を主指標にしたが、`action` が読めないので**指標そのものが測れない**
3. **Core Web Vitals**：`web_vitals` を送り始めて 3 か月、モバイルの改善提案（[mobile-lighthouse-third-party.md](./mobile-lighthouse-third-party.md)）の効果判定ができていない

### なぜ 3 か月止まっているか

- 登録の依頼が**3 本の仕様書の途中に1行ずつ**埋まっていて（web-vitals の D、大富豪の「計測」、tool-use-coverage の「やらないこと」）、
  **「何を登録すれば全部片づくか」の一覧がどこにも無い**
- 登録できたかを機械が見ていない。`gsc-audit.yml` は Secret があれば毎週 GA4 を読んでいるのに、カスタム定義の有無は見ていない
- 送るパラメータを増やす PR（`link_source` など）も、登録のことを書くだけで、登録漏れを検知する仕組みが無い

---

## 変更内容

### A. 運営者が GA4 の管理画面で登録する（5 分・コード変更なし）

管理 → データの表示 → カスタム定義。**下の表をそのまま上から登録する**（B の JSON と同じ内容）。

| 種類 | 表示名（任意） | パラメータ名 | スコープ / 単位 |
|---|---|---|---|
| ディメンション | ツール | `tool` | イベント |
| ディメンション | 操作 | `action` | イベント |
| ディメンション | カテゴリ | `category` | イベント |
| ディメンション | 遷移元ツール | `from_tool` | イベント |
| ディメンション | 遷移先ツール | `to_tool` | イベント |
| ディメンション | リンクの種類 | `link_source` | イベント |
| ディメンション | 遷移元 | `from` | イベント |
| ディメンション | 遷移先 | `to` | イベント |
| ディメンション | ポータルの遷移先 | `destination` | イベント |
| ディメンション | Web Vitals 指標名 | `metric_name` | イベント |
| ディメンション | Web Vitals 評価 | `metric_rating` | イベント |
| 指標 | Web Vitals 値 | `metric_value` | イベント・標準（CLS は 1000 倍で送っている。**LCP・INP（ミリ秒）と CLS が同じ指標に混ざるので、合計・平均は必ず `metric_name` で絞ってから読む**） |

**登録しないもの**（理由も JSON に書く）：`metric_id`（1 ページ表示ごとに一意。高カーディナリティで「(other)」行を増やすだけ）・
`transport_type`（常に `beacon`）・`rows`（tools の一部が件数を送るだけ。必要になってから）。
登録数は 11 ディメンション＋1 指標で、標準プロパティの上限（イベントスコープのディメンション 50・指標 50）に十分収まる。

**運営者に代わりに AI が登録する道（任意）**：サービスアカウントに GA4 の「編集者」を付ければ、Admin API（`analytics.edit` スコープ）の
`properties.customDimensions.create` / `customMetrics.create` で B のスクリプトに `--apply` を付けて登録できる。
**いまのサービスアカウントは閲覧者で、権限を広げることになるので既定にはしない**（A の 5 分の手作業で足りる）。採るなら運営者の判断で。

### B. 登録する一覧をリポジトリに持ち、週次で登録漏れを warning にする

1. `scripts/ga4-custom-definitions.json`（新規）：A の表を JSON で持つ。各項目に `parameterName`・`kind`（`dimension` / `metric`）・`scope`・
   `measurementUnit`（指標だけ）・`sentBy`（どのアプリのどの関数が送るか）・`spec`（関連する仕様書）。登録しないものは `ignored` に理由つきで並べる
2. `scripts/ga4-custom-definitions.mjs`（新規）：メタデータ API（`analytics.readonly`。**いまのサービスアカウントのまま。新しい権限は要らない**）を読み、
   ディメンション側・指標側それぞれに `customEvent:<パラメータ名>` が JSON の全項目ぶんあるかを比べる
   - 足りないものがあれば `::warning::` で「GA4 にカスタム定義が未登録：action, metric_name …（docs/features/ga4-custom-definitions.md の A）」と出し、終了コード 1
   - `--dry-run` は API を叩かずに JSON の一覧だけを出す（`ga4-ai-channel.mjs` と同じ作法。`scripts/lib/cli.mjs` を使う）
3. `.github/workflows/gsc-audit.yml` に 1 ステップ足す：既存の GA4 のステップと同じ Secret・同じ「Secret が無ければ warning で飛ばす」書き方。
   **終了コード 1 でもジョブは落とさない**（warning に出すだけ。ほかの監査と同じ扱い）
4. 結果は Step Summary に表で出す（登録済み ✓／未登録 ✗）

### C. 送るパラメータと一覧がずれたらテストで落とす

`scripts/test/ga4-custom-definitions.test.mjs`（新規）：送っているパラメータのキーを字面で拾い（`scripts/lib/registry.mjs` と同じ「TypeScript を import せず字面で読む」方式）、
**JSON の登録一覧か `ignored` のどちらかに入っていること**を確かめる。**拾う範囲は次の 2 つ**（`trackEvent(` の呼び出しだけを見ると取りこぼすため。2026-12-29 のレビューで指摘）：

1. `tools/lib/analytics.ts`・`games/lib/analytics.ts`・`learn/lib/analytics.ts`・`home/analytics.js` の中の**すべてのオブジェクトリテラルのキー**と、
   **送信パラメータのインターフェース（`WebVitalParams`・`RelatedClickParams` など）のプロパティ名**。
   `web_vitals`・`related_click` は `trackEvent('web_vitals', { ...webVitalParams(metric) })` のようにスプレッドで渡しており、キーは `webVitalParams()` / `relatedClickParams()` の戻り値の側にしか無い
2. `tools/app/**`・`games/app/**`・`learn/app/**` の `trackToolUse(` の**第 3 引数のオブジェクトリテラルのキー**。
   tools の `trackToolUse(tool, action, extra)` は `{ ...extra, tool, action }` で送るので、`extra` のキー（`rows`・`category` など）は呼び出し元（例：`tools/app/shohi-calorie/Calculator.tsx`）にしか書かれていない

GA4 の予約・自動のキー（`page_path` など `trackPageView` が送るもの）と `gtag('config'` の引数は対象外として、テスト側に除外の一覧を持つ。
**`from` / `to` のような汎用名は、既に送っている `tool_learn_click` / `learn_tool_click` の分だけ登録し、新しいイベントでは使い回さない**
（`tools/lib/analytics.ts` のコメントの「汎用名は避ける」に合わせる。新しいイベントは `from_chapter` のように意味の分かる名前で足す）。
これで、新しいパラメータを送る PR が登録の要否を決めずにマージされることが無くなる（決めて `ignored` に入れるのは自由）。

---

## テスト

- `scripts/test/ga4-custom-definitions.test.mjs`：
  - メタデータのレスポンスの模擬（0 件・一部・全部）で、未登録の一覧と終了コード（0 / 1）が仕様どおり
  - `customEvent:metric_value` が指標側に、`customEvent:action` がディメンション側にあるときだけ登録済みと数える（取り違えを登録済みにしない）
  - 上の C（コードのキーが一覧か `ignored` に全部入っている）。わざと一覧から `action` を消すと落ちること
  - **取りこぼしていないことの確認**：模擬のソースで `webVitalParams()` の戻り値から `metric_rating` を消す／足すと結果が変わること、`trackToolUse('x', 'y', { unknown_key: 1 })` を足すと「一覧にも `ignored` にも無いキー：`unknown_key`」で落ちること
  - `--dry-run` で fetch を呼ばない
- 既存の `scripts/test/gsc-audit-workflow.test.mjs` に、新しいステップが Secret 未設定時に warning で飛ばす形になっているかを足す

## やらないこと

- **GA4 の Admin API で自動登録すること**（A の「任意」の道。サービスアカウントの権限を広げるので、運営者の判断なしに入れない）
- 過去分の復元（GA4 のカスタム定義は登録日より前に遡らない。BigQuery エクスポートも未設定なので取り戻せない）
- 送るパラメータの追加・名前の変更（このPRは「いま送っているものを読めるようにする」だけ）
- キーイベント（コンバージョン）の設定

## 期待される効果

- **登録した翌日から**、`tool_use` を `action` 別に読める。フリーセルで「触ったが動かせなかった（`drag-miss`）」のか「触ってもいない」のかを分け、次の直し方を決められる。
  大富豪の `begin-*`・ヨットやスネークの `start` / `gameover` の比など、ゲーム 30 本超の「遊び始めた割合」を初めて同じ物差しで比べられる
- `web_vitals` で LCP・INP・CLS を `metric_rating` 別に読め、モバイル改善（[mobile-one-screen.md](./mobile-one-screen.md) ほか）の効果判定ができる
- 12-24 に入れた「次を計算する（`handoff`）」と既存の関連ツールのクリックを分けて比べられる（[result-handoff-next-step.md](./result-handoff-next-step.md) の判定）
- 今後、送るパラメータを増やす PR で登録漏れが起きない（C）。**遅れれば遅れるほど取り戻せないデータが増える**ので、A だけでも先に行う価値が大きい

## 工数の見積もり

| 作業 | 規模 | 消費トークンの目安 |
|---|---|---|
| A：運営者の画面登録 | 5 分・コード変更なし | 0 |
| B：JSON・スクリプト・ワークフロー 1 ステップ・README | 約 200 行 | 約 60k〜90k |
| C：テスト | 約 120 行 | 約 30k〜40k |
| 合計（B・C を 1 PR） | | **約 100k〜130k トークン** |

## 出典

- Google アナリティクス ヘルプ「[GA4] カスタム ディメンションと指標」 https://support.google.com/analytics/answer/10075209
  （登録前のデータには遡って適用されない・上限の数）
- Google Analytics Data API `properties.getMetadata` https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/getMetadata
- Google Analytics Admin API `properties.customDimensions.create` https://developers.google.com/analytics/devguides/config/admin/v1/rest/v1beta/properties.customDimensions/create
- 計測値：2026-12-29 に本セッションで GA4 Data API（プロパティ 548154955、サービスアカウント `analytics.readonly`）から取得
