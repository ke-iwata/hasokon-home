# 七五三の年を 2027 に上げ忘れ — 本番の title が 11-16 から「2026年は何年生まれ」のまま46日。**2027-01-01 09:00（JST）から tools の npm test が落ち**、テスト環境・本番とも tools のデプロイが止まる

**状態**：実装済み（2026-12-31。`SHICHIGOSAN_YEAR` を 2027 に、`shichigosan` の `updatedAt` を 2026-12-31 に。任意の「11-16〜12-31 は翌年」の見張りは運営者判断のため入れていない。起票セッション `session_012RoU2GUimynCYZy46vYmyE`・実装セッション `session_012RoU2HbgFwn1KkjzSTrtD7`）
**優先度：高（CI が止まる・公開中ページの正確さ）。** **期日は 2026-12-31 中**（UTC で年が変わる 2027-01-01 09:00 JST より前に main へ）
**着手条件**：なし（定数1行と `updatedAt` 1行。2026 年中にマージしても 2027 年になってからマージしても、テストはどちらでも通る）
**公開条件**：実装 PR のマージで test.hasokon.com に出る。本番は次の `v*` タグ（[nenmatagi-2027-rollover.md](./nenmatagi-2027-rollover.md) の「元日の1本」と同じリリースでよい）
**対象**：`tools/lib/toshi-iwai.ts`（`SHICHIGOSAN_YEAR` 2026 → 2027）・`tools/lib/registry.ts`（`shichigosan` の `updatedAt`）・
`docs/features/nenmatagi-2027-rollover.md`（年の定数の表の誤り1行。このPRで直した）
**起票**：2026-12-31
**関連**：[shichigosan-yakudoshi-hayamihyo.md](./shichigosan-yakudoshi-hayamihyo.md)（元の仕様）・[nenmatagi-2027-rollover.md](./nenmatagi-2027-rollover.md)（年の定数の表）・
[r8-12gatsu-1gatsu-shikogo-copy.md](./r8-12gatsu-1gatsu-shikogo-copy.md)（#694。同じ「元日に main が落ちる」件の別の1本）

---

## 背景と根拠

### 1. 元日の CI で落ちるテストを、日付をずらして全部数えた（2026-12-31 実施）

`Date` だけを先に進める前置きモジュール（`NODE_OPTIONS=--require`）で、**いまの main（93251bf、#699 マージ後）**の
`tools` / `games` / `learn` の vitest を `TZ=UTC` で回した（GitHub Actions の runner は UTC）。

| 実行時刻（UTC） | tools | games | learn |
|---|---|---|---|
| 2026-12-31 12:00 | すべて通る（7,505） | すべて通る | すべて通る |
| **2027-01-01 01:00** | **3件落ちる** | すべて通る | すべて通る |

落ちる3件：

| テスト | 扱い |
|---|---|
| `tests/furusato-tax-year.test.ts`「年が明けたら DEFAULT_TAX_YEAR を上げる」 | **予定どおり**。[nenmatagi-2027-rollover.md](./nenmatagi-2027-rollover.md) の「元日の1本」で上げる |
| `tests/nenrei.test.ts`「HAYAMIHYO_BASE_YEAR が今年と一致する」 | **予定どおり**。同上 |
| **`tests/toshi-iwai.test.ts`「SHICHIGOSAN_YEAR・YAKUDOSHI_YEAR は実行した年か翌年」** | **どこにも予定が無い**（本仕様書） |

`toshi-iwai` の検査は `[year, year + 1]` に `SHICHIGOSAN_YEAR` が入っているかを見ている。2027 年に入ると `[2027, 2028]` で、
定数 2026 は入らない。**「元日の1本」をマージしても、この1件が残って tools のデプロイは止まったまま**になる。

（参考：同じ方法で 2027-03-01 に `shokyaku-shisanzei`、04-01 に `kosodate-shienkin` の見張りが落ちることも確かめた。
どちらも各仕様書に書かれた「年度が変わったら差し替える」ための意図した見張りなので、本仕様書の対象外）

### 2. なぜ上げ忘れたか — 年の定数の表が「上げない」と書いていた

`tools/lib/toshi-iwai.ts` のコメントは「**11-16 以降、年内に翌年へ上げる**」と正しく書いている。
一方、[nenmatagi-2027-rollover.md](./nenmatagi-2027-rollover.md) の年の定数の表は

> `toshi-iwai.ts` `SHICHIGOSAN_YEAR`・`YAKUDOSHI_YEAR` | 2026・2027 | 上げない | 「今年か翌年」で見張り済み。七五三は 2027-11-16 以降に 2027→2028

と、**七五三の定数がすでに 2027 になっている前提**で書かれていた（実際は 2026 のまま）。表を見て作業した人は「触らなくてよい」と読む。

### 3. 本番のページが46日間、終わった七五三を title に出している

```
$ curl -s https://hasokon.com/tools/shichigosan/ | grep -o "<title>[^<]*</title>"
<title>七五三はいつ？2026年は何年生まれ｜数え年・満年齢の早見表と計算</title>
```

- title・h1・description・SSR の早見表・FAQ が「2026年」のまま（`page.tsx` は定数をそのまま使う）。
  計算部分だけはマウント後に `defaultShichigosanYear(today)` で 2027 に切り替わるが、**検索結果に出る文字とクローラーが読む表は 2026**
- 11-15 を過ぎた検索は「七五三 2027 何年生まれ」（前撮り・着物レンタルの予約は年明けから始まる）。
  GA4（プロパティ 548154955、直近 90 日＝10-02〜12-30）で `/tools/shichigosan/` は **53 セッション・331 イベント**。季節ものとしては tools の中位で、
  **来年の山（2027-09〜11）に向けて Bing に 2027 の title を早く拾わせるほど得**

## 仕様

### 変えるもの

| ファイル | 変更 |
|---|---|
| `tools/lib/toshi-iwai.ts` | `SHICHIGOSAN_YEAR = 2026` → **`2027`**。コメントの「次の切り替え」を「2027-11-16 以降に 2028 へ」に |
| `tools/lib/registry.ts` | `shichigosan` の `updatedAt` を実装日に（sitemap の `lastmod` → IndexNow の差分送信に乗せるため） |

`YAKUDOSHI_YEAR`（2027）は触らない（厄除けの 1〜2 月はその年のまま。次は 2027-10 に 2028）。

### 変わる表示（2027 年の答え。テストの期待値に使う）

| | 数え年で祝う | 満年齢で祝う |
|---|---|---|
| 3 歳 | 2025 年生まれ | 2024 年生まれ |
| 5 歳 | 2023 年生まれ | 2022 年生まれ |
| 7 歳 | 2021 年生まれ | 2020 年生まれ |

- **2027 年 11 月 15 日は月曜日**（2026-11-15 が日曜で、2027 年は平年）
- title：「七五三はいつ？2027年は何年生まれ｜数え年・満年齢の早見表と計算」

### テスト

- 既存の `shichigosanTable(2026)` などの**年を引数で渡す検査は 2026 のまま残す**（純関数の検査で、定数とは関係ない）
- `tests/toshi-iwai.test.ts` に **`shichigosanTable(2027)` の期待値（上の表）と `shichigosanWeekday(2027) === '月'`** を足す
- 「実行した年か翌年」の検査は変えない（定数を上げれば 2026・2027 のどちらで回しても通る）

### 二度と起きないために（任意・同じ実装PRで）

- `toshi-iwai.test.ts` に **「11-16〜12-31 に回したら SHICHIGOSAN_YEAR は翌年」** の検査を足す
  （`defaultShichigosanYear(todayInJapan(new Date()))` と定数を比べる）。11-16 に CI が落ちて気づける。
  12-20 から落ちる `entaizei` の見張りと同じ考え方（[entaizei-entaikin-keisan.md](./entaizei-entaikin-keisan.md)）。
  **11-16〜11-30 は CI が止まる**ので、入れるかどうかは運営者の判断（入れないなら定数のコメントだけで運用する）
- `nenmatagi-2027-rollover.md` の表の行を、このPRで「**2026・2027 → 七五三は 2027 に上げる（11-16 に上げ忘れ。shichigosan-year-2027.md）**」に直した

## 確かめること（テスト環境）

1. `https://test.hasokon.com/tools/shichigosan/` の title・h1・早見表が 2027 年になっている
2. 早見表の下に「2027年11月15日は月曜日」
3. 生まれ年 2024 を入れたとき、満年齢 3 歳が「2027年」に出る（計算部分の既定の年も 2027）

## 期待される効果

- **2027-01-01 以降も tools のデプロイが止まらない**（「元日の1本」と合わせて main が緑に戻る）
- 来季の「七五三 2027 何年生まれ」の検索に、正しい年の title で出る（Bing の再クロールまで数週間かかるので、早いほど得）

## 工数（消費トークン数の目安）

- 実装：**約 3 万トークン**（定数1行・`updatedAt`・テスト数行。ビルドとテストを1回ずつ）
- 見張りの追加（任意）：＋約 1 万トークン

---

起票セッション：`session_012RoU2GUimynCYZy46vYmyE`（https://claude.ai/code/session_012RoU2GUimynCYZy46vYmyE）
