# tools の公開待ち 52本のうち 7本が「本番に出す期日」を過ぎて `wip` のまま、さらに 7本の期日が 1月15日までに来る — 期日の近い順に 3回に分けて `public` にし、期日切れを週次の見張りで知らせる

**状態**：B（期日の見張り）を実装済み（2026-12-22。セッション `session_012RoU2Ghj7SnHFbRNczUgJC`）。A（陣ごとの公開）は未着手。以下は起票時の記録：提案（2026-12-22 起票。セッション `session_012RoU2E4FZgfUp3syg896Dk`。定期の企画ルーティン。**このPRは仕様書だけで、コードは触っていない**）
2026-12-22 に企画レビュー（#646 のコメント。レビュアー `session_012RoU2EvHMrpKgMKCrvESHU`）の 1〜4 と任意 2 点を反映：第3陣はホームに新しい節「開発・テキスト変換ツール」を足す／陣の PR で registry のコメントにある「public にする PR で〜」のデータ更新も行い、確かめる一覧に列を足す／`missing` は 5 本（`shussan-yoteibi` を追加）／`jisa` の期日を 2026-12-19 に固定し、1 本の仕様書が複数の slug を持つときの扱いを決めた／CI で落ちる条件と warning の区別／第3陣の効果の記録
**優先度：高（作り終えたページが、検索の山の前に本番へ出ていない。年末年始〜確定申告の山が近い）**
**着手条件**：第1陣・第2陣は**運営者がテスト環境で下の「確かめる一覧」を見る**こと（各仕様書の公開条件）。期日の見張り（B）は無し
**いつ `public` にするか**：第1陣（期日切れ・年末年始に効く 5本）＝**2026-12-26 まで**／第2陣（1月前半が期日の 7本）＝**2027-01-05 まで**／第3陣（エンジニア向け 16本）＝**2027-02-26 まで**（`csv-json`・`mojibake` の仕様書の期日にそろえる）
**対象**：A＝`tools/lib/registry.ts` の `stage`（陣ごとに 1 PR）・`home/index.html` / `home/404.html` のカード（CLAUDE.md「公開の段階」）・カードの絵（`scripts/sync-home-card-art.mjs`）。B＝`scripts/stage-deadline.mjs`（新規）・`scripts/lib/stage-deadline.mjs`（新規）・`scripts/test/stage-deadline.test.mjs`（新規）・`.github/workflows/gsc-audit.yml`（週次の出力に 1 節足す）
**起票**：2026-12-22
**関連**：[feature-flags.md](./feature-flags.md)（「フラグは腐る。仕様書の `**状態**：` 行に『いつ public にするか』を書き、公開するPRで `stage` を上げる」）・[kokai-machi-shohyo-kakunin.md](./kokai-machi-shohyo-kakunin.md)（games 側の同じ詰まり。J-PlatPat 確認待ち。**この仕様は tools だけを扱い、games は触らない**）・[honban-release-gap-2026-12-11.md](./honban-release-gap-2026-12-11.md)（main と本番タグの遅れ。こちらは「main に入っているが `wip` のまま」の遅れ）・[google-index-recovery.md](./google-index-recovery.md)・[card-illustrations.md](./card-illustrations.md)・[test-home-unreleased.md](./test-home-unreleased.md)

---

## 背景と根拠

### 計測値1：公開しているものより、公開していないもののほうが増え続けている（2026-12-22 の main `ff9968c`）

| | `public` | `preview` | `wip` | 公開していない計 |
|---|---|---|---|---|
| tools | 76 | 8 | 44 | **52** |
| games | 28 | 5 | 30 | 35 |

- 2026-11-20 以降の main で、`stage` を `public` に上げた PR は **#618 の 1 本（4 ツール）だけ**。同じ期間に新ツール・新ゲームの提案（docs PR）は 10 本以上マージされ、その多くが `wip` で実装された
- [feature-flags.md](./feature-flags.md) は「フラグは腐る」と書き、各仕様書に「いつ `public` にするか」を書かせている。**書いてある期日を、誰も見ていない**のがこの詰まりの原因（期日を機械で読む仕組みが無い）

### 計測値2：期日を過ぎた `wip`（tools。各仕様書の「いつ `public` にするか」の行。2026-12-22 時点）

| slug | 仕様書の期日 | 遅れ | 期日の理由（仕様書から） | いま出す意味 |
|---|---|---|---|---|
| `gasoline-dai` | 2026-12-02 | 20日 | 補助の縮小（12-03）の前 | 年末年始の帰省の割り勘（〜1/7）。**補助の額が今日の時点で正しいかを先に確かめる**（下の「確かめる一覧」） |
| `danbohi-hikaku` | 2026-12-08 | 14日 | 冬の暖房費 | 1〜2月が暖房費の山。まだ間に合う |
| `menkyo-koshin` | 2026-12-15 | 7日 | 期限が年末年始に落ちる人 | 12/29〜1/3 が期限の人は 1/4 まで延びる。**年末年始がまさに山** |
| `shiharai-kijitsu` | 2026-12-20 | 2日 | 12月末締めの支払条件・施行1年 | 施行1年（2027-01-01）の前 |
| `mahjong-tensu` | 2026-12-20 | 2日 | 年末年始に家族で卓を囲む | 12/27〜1/4 の前 |
| `jisa` | 2026-12-19（仕様書は「12/20 の前」。B の書式に合わせて前日に固定） | 3日 | 年末年始の海外旅行（12/20〜1/7） | 1/7 まで |
| `tanka-hikaku` | 2026-12-20 | 2日 | 年末の買いだめ・年明けの値上げの発表 | 1〜2 月の値上げの発表に間に合う |

### 計測値3：2027-01-15 までに期日が来るもの

| slug | stage | 期日 | 理由（仕様書から） |
|---|---|---|---|
| `gensen-hoshu` | wip | 2027-01-05 | 仕事始めの請求書から源泉の内訳（防衛1%＋復興1.1%）の呼び方が変わる |
| `kiso-taisha`（`bmi` と同時） | wip | 2027-01-08 | 年明けの「ダイエット 始める」の山 |
| `shinsu-henkan` | wip | 2027-01-08 | 共通テスト（2027-01-16・17）の「情報Ⅰ」 |
| `hensachi` | wip | 2027-01-10 | 共通テストの自己採点 |
| `entaizei` | preview | 2027-01-15 | 年明けに延滞税の割合が変わる |
| `hotei-chosho` | preview | 2027-01-15 | 法定調書の期限 2027-02-01 の 2 週間前 |
| `kaden-denkidai` | wip | 2027-01-15 | 1月使用分から電気代の補助が上がる |

### 計測値4：検索の山と流入の実績（GA4 Data API・プロパティ 548154955、2026-12-22 取得。直近 28 日）

- セッション 1,338。Organic Search 1,169（**うち Bing 1,131**）・Direct 77・AI Assistant 69。desktop 1,252 / mobile 73
- 上位の入口は養育費 182・住民税非課税 169・年金の源泉 140・子ども・子育て支援金 131・ふるさと納税 83 と、**期日・制度改正に合わせて出したツール**が並ぶ。期日に合わせて出すことが、このサイトの流入をつくってきた。**期日を過ぎて出さないと、その山を丸ごと逃す**
- Search Console（`https://hasokon.com/`）は直近 90 日で表示 22・クリック 0（#481 で追跡中）。いまの流入は Bing がほぼすべてで、Bing は IndexNow で**出した翌日から**拾う（[indexnow.md](./indexnow.md)）。出すのが遅れたぶんは取り戻しにくい

### なぜ止まっているか（推定）

1. 各仕様書の公開条件が「テスト環境で運営者が確かめる」で、**確かめる項目が仕様書ごとに散らばっている**。1本ずつ仕様書を開くのは運営者の負担が大きい
2. `stage` を上げる PR は小さいが、**ホームのカード・カードの絵**（CLAUDE.md の約束）が付くので 1 本ずつ出すと手間がかさむ
3. 期日を見張る仕組みが無い。`release-gap.mjs` は「main と本番タグの差」を見るが、「main で `wip` のまま期日を過ぎたもの」は見ない

---

## 提案

### A. 3回に分けて `public` にする（陣ごとに `stage` を上げる PR を 1 本）

| 陣 | 期日 | slug | 本数 |
|---|---|---|---|
| **第1陣** | **2026-12-26** | `menkyo-koshin`・`mahjong-tensu`・`jisa`・`shiharai-kijitsu`・`gasoline-dai`（補助の額を確かめてから。合わなければ外して第2陣へ） | 5 |
| **第2陣** | **2027-01-05** | `gensen-hoshu`・`kiso-taisha`・`bmi`・`shinsu-henkan`・`hensachi`・`danbohi-hikaku`・`tanka-hikaku`、preview の `entaizei`・`hotei-chosho`・`kaden-denkidai` のうち確認が済んだもの | 7〜10 |
| **第3陣** | **2027-02-26** | エンジニア向けの 16 本（`json-seikei`・`csv-json`・`mojibake`・`markdown-table`・`base64`・`url-decode`・`hash-keisan`・`jwt`・`uuid`・`seiki-hyogen`・`cron-shiki`・`unix-jikan`・`subnet`・`chmod`・`color-code`・`text-hikaku`） | 16 |

- 1 月後半〜2 月が期日の確定申告もの（`haito-kazei`・`kabu-sonshitsu-kurikoshi`・`kaji-anbun`・`pdf-ketsugo`・`juminzei-keisan`・`konin-hiyo-keisan`・`jido-teate`・`nenkin-kurisage`）は**各仕様書の期日どおり**に出す。ここでは陣にまとめない（B の見張りが期日の 14 日前から知らせる）
- エンジニア向けは「波に同じ時期に並べる」と各仕様書に書いてあるのに、波が一度も来ていない（14〜16 本がすべて `wip`）。期日を 1 つ（2027-02-26）に決めて切る
- **第3陣はホームに新しい節を足す。** いまの `home/index.html` の節（「お金・社会保険」「生活の計算機・変換ツール」「決める・選ぶ」ほか）に 16 枚を足すと、一般の読者向けの節が縦に大きく伸びる。第3陣の PR で節「**開発・テキスト変換ツール**」（`section-head`・`section-desc` は既存の書式どおり）を新しく足し、16 枚はそこに置く。`home/404.html` も同じ並びにし、`scripts/test/home-nav.test.mjs` の見張り（節とカードの並び）を通す
- **公開の PR は陣ごとに 1 本**：`stage` の変更・`home/index.html` と `home/404.html` のカード・カードの絵の同期（`node scripts/sync-home-card-art.mjs`）・`home/sitemap-home.xml` の `lastmod`（ホームを変えるので）を同じ PR に入れる。PR タイトルは `feat:`
- 陣の中で確認が済まないものがあれば、**その 1 本だけ外して次の陣に送る**。全部を待たない

### 「確かめる一覧」（運営者用。陣ごとに 1 枚）

公開 PR の本文に、陣のツールごとに次の 3 行を表で載せる（実装担当が各仕様書の「確かめること」から抜き出す）。運営者はテスト環境で **1 本あたり 3〜5 分**で見られる形にする。

1. 開く URL（テスト環境）と、入れる例（仕様書の例の数値そのまま）
2. 出るべき答え（仕様書の検算済みの値）
3. 日付で変わる文面があれば、今日の日付でどちらが出るべきか（例：`gasoline-dai` の補助の額は今日いくらか。**出典の URL と取得日を添える**）
4. **公開前に更新したデータ**（出典 URL・取得日）。registry のコメントに「public にする PR で〜を更新」と書いてある作業は、**陣の PR の中で済ませる**（確認だけでは足りない）。たとえば：
   - `gasoline-dai`：`FUEL_PRICES` を最新の週の値に更新
   - `danbohi-hikaku`：灯油の値（`gasoline-dai.ts` の `kerosene18L`・`KEROSENE_BY_PREF`）を最新の週に更新
   - そのほか、陣に入る slug の registry のコメントを `grep -n "public にする PR で" tools/lib/registry.ts` で全部拾い、表に 1 行ずつ載せる

第1陣の 5 本なら 15〜25 分で終わる（データの更新は実装担当が PR の中で行い、運営者は値と出典を見るだけ）。

### B. 期日の見張り（`scripts/stage-deadline.mjs`）

**期日を機械で読めるようにする。** 各仕様書の「いつ `public` にするか」は自由文で、そのままでは読めないので、次の 1 行を足す約束にする。

```
**公開の期日**：2027-01-08
```

- 書式は `**公開の期日**：YYYY-MM-DD`（期日なしは `**公開の期日**：なし`）。既存の自由文の行はそのまま残す（理由が書いてあるため）
- 自由文が日付を 1 つに決めていないもの（例：`jisa` の「12/20 の前」）は、**その前日を書く**（`jisa` は 2026-12-19）
- **1 本の仕様書が複数の slug を持つとき**（registry のコメントで、別々の slug が同じ仕様書を指している場合）は、**その仕様書の期日を、参照している全部の slug に使う**。slug ごとに期日を変えたいときは仕様書を分ける。`kiso-taisha` と `bmi` のように仕様書が別でも「同じリリースで出す」と書いてあるものは、**早いほうの期日を両方の仕様書に書く**（`kiso-taisha`・`bmi` とも 2027-01-08）
- 既存の `wip` / `preview` の仕様書（tools 52 本ぶん）には、**B の実装 PR でこの行を足す**（上の表の値をそのまま。期日なしは「なし」）
- `scripts/lib/stage-deadline.mjs`：`tools/lib/registry.ts` を正規表現で読み（`scripts/build-test-home.mjs` と同じ読み方）、`stage !== 'public'` の slug ごとに、registry のコメント `仕様: docs/features/<name>.md` から仕様書を開いて `**公開の期日**` を読む。純関数 `classify(entries, today)` が `overdue`（期日 < 今日）・`soon`（今日 ≤ 期日 ≤ 今日+14日）・`ok`・`missing`（仕様書が無い・行が無い）に分ける
- `.github/workflows/gsc-audit.yml`（週次）の出力に「公開の期日」の節を足し、`overdue` があれば **warning**（`::warning::`）にする。**ジョブは落とさない**（期日を過ぎるのは運営の判断でありうる。止めると他の計測まで止まる）
- `missing` は情報として件数だけ出す（いま registry のコメントに自分の仕様書が無い `hoshu-kyugen-tokurei`・`kosei-nenkin-jogen`・`jutaku-loan-kojo`・`shussan-yoteibi`（コメントは `google-index-recovery.md` を指していて、ツールの仕様書ではない）・`hinode-hinoiri` の **5 本**。この 5 本を除外の一覧に入れる）
- games は [kokai-machi-shohyo-kakunin.md](./kokai-machi-shohyo-kakunin.md) の流れ（J-PlatPat 確認）があるので、**B は tools だけで始める**。games・learn に広げるのは別の PR

### 新しい提案（docs PR）の約束（`tools/CLAUDE.md` に 1 行）

- 新ツールの仕様書には `**公開の期日**：` の行を必ず書く（「なし」も可）。B のテストが「`wip` で `missing`」の新規を落とす（既存の 5 本は除外の一覧に入れる）

### テスト（`scripts/test/stage-deadline.test.mjs`）

1. `classify` が `overdue` / `soon` / `ok` / `missing` を境界日（期日＝今日、期日＝今日+14、今日+15）で正しく分ける
2. `public` の slug は対象にしない
3. 仕様書のパスが registry のコメントに無い slug は `missing`
4. `**公開の期日**：なし` は `ok`（期日なし）として扱い、warning にしない
5. 書式違い（`2027/1/8` など）は `missing` ではなく「書式エラー」として出す
6. 除外の一覧にない新しい `wip` が `missing` ならテストを落とす

**CI（`test.yml`）で落ちるのは、テスト 6＝「新しく足した `wip` に `**公開の期日**` の行が無い」ときだけ。** 期日を過ぎた（`overdue`）ものは週次の gsc-audit の warning に出すだけで、どこも落とさない（期日を過ぎて出さないのは運営の判断でありうる）

---

## やらないこと

- `stage` を自動で上げること（公開は運営者の確認を経る。[feature-flags.md](./feature-flags.md) のとおり）
- 期日を過ぎたら一覧から外す・ページを消すこと（`wip` は URL を直接開けば見える。消す理由は無い）
- games の公開（[kokai-machi-shohyo-kakunin.md](./kokai-machi-shohyo-kakunin.md) が扱う）
- 本番のリリース（`v*` タグ）。陣の公開 PR が main に入ったあとのリリースは、運営者の「リリースして」で `release.yml` を起動する（CLAUDE.md「リリースの約束」）

## 期待される効果

- **第1陣・第2陣で 12〜15 本が年末年始〜1月前半の検索の山に間に合う。** 免許の更新（年末年始に期限が落ちる人）・時差（年末年始の旅行）・源泉の内訳（仕事始めの請求書）・基礎代謝／BMI（年明けのダイエット）・偏差値／進数（共通テスト）は、山が 1〜3 週間で終わる。いま出さないと来年まで待つことになる
- 公開数が tools 76 → 約 90（第2陣まで）→ 約 106（第3陣まで）。Bing 経由の入口の数がそのまま増える
- B で、**期日を過ぎた `wip` が毎週の見張りに出る**。今回のように 7 本が黙って期日を過ぎることがなくなる
- 第3陣（エンジニア向け）は競合の多い分野なので、公開の 4 週後に GA4 で 16 本の入口のセッション数を取り、この仕様書の「実装の記録」に残す。入口がほとんど無ければ、次の同じ種類の新ツール提案を慎重にする材料にする
- 運営者の確認が「仕様書を 1 本ずつ開く」から「陣ごとの 1 枚の表を 15〜25 分で見る」に変わる

## 工数の見積もり（消費トークン）

| 作業 | 内容 | 目安 |
|---|---|---|
| A 第1陣の公開 PR | `stage` 5 行・ホームのカード 5 枚・絵の同期・確かめる一覧（`gasoline-dai` の補助の額の確認を含む） | 約 15万トークン |
| A 第2陣の公開 PR | 同上 7〜10 本 | 約 20万トークン |
| A 第3陣の公開 PR | 同上 16 本と、ホームの新しい節「開発・テキスト変換ツール」（index・404） | 約 30万トークン |
| B 見張り | `stage-deadline.mjs`・lib・テスト・workflow の 1 節・既存 52 本の仕様書に 1 行ずつ | 約 20万トークン |
| 計 | | **約 85万トークン**（陣ごとに分けて実施） |

運営者の作業：陣ごとにテスト環境の確認 15〜40 分、陣の PR がマージされたあとの「リリースして」。

## 実装の記録

### B（期日の見張り）— 2026-12-22（セッション `session_012RoU2Ghj7SnHFbRNczUgJC`）

- `scripts/lib/stage-deadline.mjs`（`parseToolSpecs`・`parseDeadline`・`classify`・`formatReport`・`warningLine`）・`scripts/stage-deadline.mjs`・`scripts/test/stage-deadline.test.mjs`（テスト 1〜6 と、gsc-audit のステップの検査）
- `.github/workflows/gsc-audit.yml` に「公開待ちの tools の期日を見る」を足した（`!cancelled()`・終了コードで落とさない）
- registry が指す公開待ちの仕様書 48 本の冒頭（見出しの直下）に `**公開の期日**` を足した。値は上の表と、各仕様書の「いつ `public` にするか」／「期日」の行から：
  - 第3陣のエンジニア向け 16 本は 2027-02-26。`kiso-taisha`・`bmi` は 2027-01-08、`jisa` は 2026-12-19
  - 表に無いもの：`bingo` 2026-12-04（「12月第1週（2026-12-04 ごろ）」）・`inshi-zei` 2026-12-20（「2026-12 第3週」）・`kodomo-nisa` 2026-12-15・`jidosha-zei` 2026-12-31（「12月末までに大綱が公表されなければ…`public`」）・`jido-teate`／`konin-hiyo-keisan`／`haito-kazei`／`kabu-sonshitsu-kurikoshi` 2027-01-31・`shukuhakuzei` 2027-01-15・`kaji-anbun`／`pdf-ketsugo` 2027-02-05・`juminzei-keisan` 2027-02-10・`hiwari-keisan`／`nenkin-kurisage` 2027-02-26・`komuin-bonus` 2027-05-31・`otc-ruijiyaku`／`jikan-keisan` なし（期日のない恒常需要）
- 2026-12-22 に回した結果：**期日切れ 10 本**（計測値2 の 7 本に、`bingo`・`inshi-zei`・`kodomo-nisa` が加わった。この 3 本は期日を「いつ `public` にするか」以外の行に書いていたので、起票時の数えに入っていなかった）・14日以内 2 本（`jidosha-zei`・`gensen-hoshu`）・行が無い 5 本（除外の一覧）
- A（陣ごとの公開 PR）はこの PR に入れていない（運営者のテスト環境での確認が前提のため、陣ごとに別 PR）
