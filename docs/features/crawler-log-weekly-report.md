# 週次の監査ジョブで CloudFront ログを数え、Googlebot・bingbot の巡回を毎週残す

**状態**：提案（2026-12-22 起票。提案セッション `session_012RoU2FhYvQ3WVPqqqRWEaV`）。
実装は運営者の承認後。**hasokon-infra 側のロール（[hasokon-infra#48](https://github.com/ke-iwata/hasokon-infra/pull/48)）の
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
3. **直近 8 日ぶんだけ**を日付のプレフィックスで落とす。全部を `sync` すると 180 日ぶんを毎週落とすことになる

   ```sh
   for face in hasokon-com tool-hasokon-com game-hasokon-com; do
     for i in 0 1 2 3 4 5 6 7; do
       d=$(date -u -d "-$i day" +%Y/%m/%d)
       aws s3 cp --recursive --quiet \
         "s3://hasokon-cloudfront-logs/AWSLogs/973776200248/CloudFront/$face/$d/" "cflogs/$face/$d/" || true
     done
   done
   ```

4. `node scripts/cf-logs-crawlers.mjs --dir cflogs --days 7 --out "audit-out/cf-logs-$(date -u +%Y-%m-%d).md"` を回し、
   Markdown を `$GITHUB_STEP_SUMMARY` にも足す。artifact は既存の「結果を artifact に残す」がまとめて拾う
5. **失敗しても他の計測を落とさない**（終了コードは `::warning::` にとどめる）。リポジトリには commit しない

### B. 初回だけ 90 日ぶんを記録する

`workflow_dispatch` に入力 `cf_log_days`（既定 7）を足し、apply 後の初回だけ 90 で回す。
結果（クローラー別の日次件数・Googlebot の取得 URL 上位とステータス・404 の上位）を
[google-index-recovery.md](./google-index-recovery.md) の「経過」に貼る。**180 日で消える前に 10 月の時期を残す**ため。

### C. テスト

`scripts/test/gsc-audit-workflow.test.mjs` に次を足す：

- `permissions` に `id-token: write` がある
- ログのステップが `AWS_LOGS_READER_ROLE_ARN` の空チェックを持ち、空なら `exit 0`
- `aws s3 cp` のパスが `AWSLogs/` 配下に限られている（ロールの権限範囲と揃える）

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
| `gsc-audit.yml` のステップ・`permissions`・`workflow_dispatch` の入力 | 10k |
| `gsc-audit-workflow.test.mjs` の追記と `node --test` | 10k |
| apply 後の初回（90 日）の実行と google-index-recovery.md への記録 | 10k |
| **合計** | **約 30k**（hasokon-infra 側の約 20k は infra#48 の見積り） |

---

## やらないこと

- **デプロイロールにログの読み取りを足して流用する。** 本番に書ける権限を週次ジョブに渡さない（infra#48 で別ロール）
- **集計結果を commit する。** 既存の週次ジョブと同じく Actions の Summary と artifact だけ
- **集計スクリプトを書き直す。** `cf-logs-crawlers.mjs` の出力（集計 1〜5）をそのまま使う
- **IP を扱う。** ログに IP は最初から無い

---

## 経過

- 2026-12-21：hasokon-infra#48 を起票。この時点で hasokon-home の open PR が 10 本あり、こちらの起票を見送った
- 2026-12-22：hasokon-home の open PR が 5 本に減ったので、この仕様書を起票
