# 週次の監査ジョブで CloudFront ログを数え、Googlebot・bingbot の巡回を毎週残す

**状態**：実装済み（2026-12-22。A・C を実装、実装セッション `session_012RoU2FVCXp4dz6dshPBbSx`。B の初回 `cf_log_days=all` は Secret の登録後）。
2026-12-22 起票（提案セッション `session_012RoU2FhYvQ3WVPqqqRWEaV`）。**hasokon-infra 側のロール（[hasokon-infra#48](https://github.com/ke-iwata/hasokon-infra/pull/48)）の
apply と、Secret `AWS_LOGS_READER_ROLE_ARN` の登録のあとで効く**。Secret が無いうちは警告を出して飛ばすので、
先にマージしてもジョブは落ちない
**対象**：`.github/workflows/gsc-audit.yml`（ステップ 1 つと `permissions` 1 行）・
`scripts/test/gsc-audit-workflow.test.mjs`（ステップの存在と分岐の検査）。
集計スクリプト `scripts/cf-logs-crawlers.mjs` は**既存のまま使う**（変更なし）
**依存**：[hasokon-infra#48](https://github.com/ke-iwata/hasokon-infra/pull/48)（ログバケットを読むだけのロール。
仕様書は hasokon-infra の `docs/features/crawler-log-weekly-report.md`）
**関連**：[google-index-recovery.md](./google-index-recovery.md)・[bing-search-performance-audit.md](./bing-search-performance-audit.md)・
[indexnow.md](./indexnow.md)

---

## 背景と根拠

### 1. ログはあるが、数える人がいない

hasokon-infra の `cloudfront-access-logs.md` で、本番・tool・game の 3 面のアクセスログが
**2026-09-29 から** `s3://hasokon-cloudfront-logs/` に溜まっている。集計スクリプト
`scripts/cf-logs-crawlers.mjs` も入っている。しかし使い方は手作業だけ：

```
aws s3 sync s3://hasokon-cloudfront-logs/ ./cflogs --quiet
node scripts/cf-logs-crawlers.mjs --dir ./cflogs --days 14
```

- 提案・実装を回しているクラウドの AI セッションは AWS の認証を持たない
- [google-index-recovery.md](./google-index-recovery.md) に、ログから数えたクロール回数の記録は**1 回も無い**
- ログは **180 日で消える**。最初の分は **2027-03-28** に消え始め、Google の登録が崩れた 10 月の
  巡回実績が数えないまま失われる

### 2. Google の状況（2026-12-21、Search Console API）

| 指標 | 値 |
|---|---|
| 検索パフォーマンス（11-21〜12-19） | クリック 0・表示 10（トップだけ） |
| サイトマップ 4 本（tools 74・games 30・learn 39・home 3） | **indexed はすべて 0** |
| URL 検査 `/tools/yoikuhi-keisan/`（GA4 閲覧 1 位） | Crawled - currently not indexed、最終クロール 10-08 |
| URL 検査 `/games/reversi/` | URL is unknown to Google |

URL 検査は「最後の 1 回」しか返さない。Googlebot が**どの URL を何回取りに来て、何を返されたか**は
CloudFront のログにしか無い。

### 3. 集客の 97% は Bing

GA4（2026-11-22〜12-20）の Organic Search 1,156 セッションのうち 1,117 が bing。次が chatgpt.com / openai（計 103）。
IndexNow を送ったあとに bingbot が本当に取り直しているかも、ログでしか確かめられない。

---

## 提案する仕様

### A. `gsc-audit.yml` に「CloudFront ログを数える」ステップを足す

- ジョブの `permissions` に `id-token: write` を足す（OIDC でロールを引き受けるため。`contents: read` はそのまま）
- 「Bing の検索パフォーマンスを取る」の後ろに、次のステップを足す（`if: ${{ !cancelled() }}`。GSC が飛ばされた週でも動く）

1. `secrets.AWS_LOGS_READER_ROLE_ARN` が空なら `::warning::` を出して飛ばす（既存の Bing と同じ作法）
2. `aws-actions/configure-aws-credentials` で引き受ける（リージョン `us-east-1`。デプロイと同じ action とバージョン）
3. **数える日数 `DAYS` を決め、`DAYS + 1` 日ぶん**（配信遅れで前日分が翌日のフォルダに入るぶん）を日付のプレフィックスで落とす。
   schedule では `DAYS=7`。`workflow_dispatch` の入力 `cf_log_days`（下記 B）があればそれを使う。
   全部を `sync` すると 180 日ぶんを毎週落とすことになるので、日付ごとに取る。
   **アカウント ID はハードコードしない**（このリポジトリは public）。引き受けたロールから取る

   ```sh
   ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
   mkdir -p cflogs
   for face in hasokon-com tool-hasokon-com game-hasokon-com; do
     for i in $(seq 0 "$DAYS"); do            # 0..DAYS = DAYS+1 日
       d=$(date -u -d "-$i day" +%Y/%m/%d)
       aws s3 cp --recursive --quiet \
         "s3://hasokon-cloudfront-logs/AWSLogs/$ACCOUNT/CloudFront/$face/$d/" "cflogs/$face/$d/" || true
     done
   done
   n=$(find cflogs -type f | wc -l)
   if [ "$n" -eq 0 ]; then
     echo "::warning::CloudFront のログを1件も落とせませんでした。ロール（AWS_LOGS_READER_ROLE_ARN）の権限と、S3 のプレフィックスが hasokon-infra の logs.tf と揃っているかを確認してください。docs/features/crawler-log-weekly-report.md を参照"
     exit 0
   fi
   ```

   日ごとの `cp` は「その日はまだログが無い」で失敗しうるので `|| true` で受けるが、
   **落とせたファイルが 0 件なら AccessDenied かプレフィックスのずれとみなして警告する**
   （`cf-logs-crawlers.mjs` の「ログが1件もありません」で終了コード 2 になるだけだと原因が分からないため）。

   **プレフィックスの根拠**（実装時に hasokon-infra と一字一句照らすこと）：
   - `AWSLogs/<account>/CloudFront/` は標準ログ v2 の S3 配信で AWS が自動で前に付ける部分
     （hasokon-infra `docs/features/cloudfront-access-logs.md` の「実装メモ」）
   - `<面>/{yyyy}/{MM}/{dd}` は hasokon-infra `modules/cloudfront-access-logs/main.tf` の
     `suffix_path = "${var.log_prefix}/{yyyy}/{MM}/{dd}"`
   - 面の名前 `hasokon-com`・`tool-hasokon-com`・`game-hasokon-com` は hasokon-infra `logs.tf` の `log_prefix`
   - infra#48 のロールが読めるのは `AWSLogs/*`（GetObject と ListBucket の `s3:prefix`）。上のパスはその内側にある。
     C のテストは hasokon-home 側の文字列しか見ないので、**infra 側の `suffix_path`・`log_prefix`・ロールの許可範囲を
     変えるときは、このステップも同じ PR の組で直す**（両方の仕様書にこの一文を置く）

4. 集計する。`--out` は**集計の JSON スナップショット**を書くオプションで、Markdown の表は stdout に出る
   （`scripts/cf-logs-crawlers.mjs` は変更しない）。JSON は gsc / ga4 / bing の週次スナップショットと並べて残す

   ```sh
   day=$(date -u +%Y-%m-%d)
   mkdir -p audit-out
   code=0
   node scripts/cf-logs-crawlers.mjs --dir cflogs --days "$DAYS" \
     --out "audit-out/cf-logs-$day.json" > "audit-out/cf-logs-$day.md" || code=$?
   if [ "$code" -ne 0 ]; then
     echo "::warning::CloudFront ログの集計に失敗しました（終了コード $code）。docs/features/crawler-log-weekly-report.md を参照"
   else
     cat "audit-out/cf-logs-$day.md" >> "$GITHUB_STEP_SUMMARY"
   fi
   ```

   artifact は既存の「結果を artifact に残す」が `audit-out/` ごと拾う
5. **失敗しても他の計測を落とさない**（終了コードは `::warning::` にとどめる）。リポジトリには commit しない
6. **Step Summary と artifact は公開される**（このリポジトリは public。Summary は誰でも、artifact は GitHub に
   ログインしていれば取得できる）。出すのは集計値だけで、個別のアクセスを特定できる情報は出さない。
   ログ自体にクエリ・IP・Cookie は無く（DECISIONS 2026-09-27）、参照元はホスト名に丸めてある。
   **集計 4（404 の上位パス）には利用者が入力した任意の文字列がそのまま入りうる**が、パスだけで、
   誰がいつ要求したかとは結び付かない。artifact の保持は既存どおり 90 日で、`home/privacy.html` の
   「アクセスログは180日で自動的に削除」の範囲内（2026-12-22 に本文を確認済み）。
   落としたログそのもの（`cflogs/`）は artifact に入れない

### B. 初回だけ 2026-09-29 からの全期間を記録する

`workflow_dispatch` に入力 `cf_log_days`（文字列。空なら 7）を足す。

- 数字ならその日数を数える（A-3 の `DAYS` にそのまま渡す。落とす日数も `DAYS + 1` になる）
- **`all` なら 2026-09-29（配信開始日）から当日までの日数を計算して `DAYS` にする**

  ```sh
  DAYS=$(( ( $(date -u +%s) - $(date -u -d 2026-09-29 +%s) ) / 86400 + 1 ))
  ```

apply と Secret の登録を待つと初回は年明けになる見込みで、固定の 90 日では 09-29 に届かない
（届くのは 2026-12-28 ごろまでに回した場合だけ）。**初回は `cf_log_days=all` で回す**。
結果（クローラー別の日次件数・Googlebot の取得 URL 上位とステータス・404 の上位）を
[google-index-recovery.md](./google-index-recovery.md) の「経過」に貼る。**180 日で消え始める 2027-03-28 より前に**、
10 月の時期を含めて残すため。

### C. テスト

`scripts/test/gsc-audit-workflow.test.mjs` に次を足す：

- `permissions` に `id-token: write` がある
- ログのステップが `AWS_LOGS_READER_ROLE_ARN` の空チェックを持ち、空なら `exit 0`
- `aws s3 cp` のパスが `AWSLogs/` 配下に限られている（ロールの権限範囲と揃える）
- アカウント ID（12 桁の数字）がワークフローに直書きされていない
- `workflow_dispatch` に `cf_log_days` の入力があり、`all` の分岐がある
- 落としたファイルが 0 件のときの `::warning::` がある
- `cf-logs-crawlers.mjs` の `--out` が `.json` で、stdout を `.md` に受けている

---

## 期待される効果

| 効果 | 測り方 |
|---|---|
| Googlebot の巡回回数・取得 URL・ステータスが毎週残る。google-index-recovery の次の打ち手（本文の厚み／内部リンク／サイトマップ）を実測で選べる | Summary の集計 1・2 |
| IndexNow 送信後に bingbot が取り直しているかが分かる（集客の 97%） | 集計 1 の bingbot 行をリリース日の前後で比べる |
| 404 の救い漏れ・旧サブドメインの残存アクセスを手作業なしで追える | 集計 3・4 |
| 消える前のログ（2026-09-29〜）を記録として残せる | B の初回結果 |

---

## 工数の見積り

| 作業 | 消費トークン（目安） |
|---|---|
| `gsc-audit.yml` のステップ・`permissions`・`workflow_dispatch` の入力・0 件の警告 | 12k |
| `gsc-audit-workflow.test.mjs` の追記（7 項目）と `node --test` | 13k |
| apply 後の初回（`cf_log_days=all`）の実行と google-index-recovery.md への記録 | 10k |
| **合計** | **約 35k**（hasokon-infra 側の約 20k は infra#48 の見積り） |

---

## やらないこと

- **デプロイロールにログの読み取りを足して流用する。** 本番に書ける権限を週次ジョブに渡さない（infra#48 で別ロール）
- **集計結果を commit する。** 既存の週次ジョブと同じく Actions の Summary と artifact だけ
- **集計スクリプトを書き直す。** `cf-logs-crawlers.mjs` の出力（集計 1〜5）をそのまま使う
- **IP を扱う。** ログに IP は最初から無い
- **落としたログそのものを artifact に残す。** 公開リポジトリの artifact になるため、出すのは集計値だけ（A-6）

---

## 経過

- 2026-12-21：hasokon-infra#48 を起票。この時点で hasokon-home の open PR が 10 本あり、こちらの起票を見送った
- 2026-12-22：hasokon-home の open PR が 5 本に減ったので、この仕様書を起票
- 2026-12-22：企画レビュー（#654 のコメント）を反映。`--out` は JSON で Markdown は stdout（A-4）、落とす日数を `DAYS + 1` に連動させ初回は `cf_log_days=all` で 09-29 から（A-3・B）、S3 プレフィックスの根拠と 0 件の警告・アカウント ID を直書きしない（A-3）、Summary と artifact が公開される前提の一文（A-6）、テストを 7 項目に
- 2026-12-22：A・C を実装（`gsc-audit.yml` に確認→認証→集計の3ステップと `cf_log_days` の入力、テスト13項目）。Secret が無い・ロールを引き受けられない・`cf_log_days` が不正のときは、どれも警告を出して飛ばす
