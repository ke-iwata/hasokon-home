/**
 * ゲームレジストリ
 * ここに追加すると、トップページの一覧と sitemap に自動反映される。
 */

/**
 * 公開の段階。**機能を本番リリースから外すための唯一の切り替え**。
 *
 * 仕様は [docs/features/feature-flags.md](../../docs/features/feature-flags.md)。
 * ここを `public` 以外にすると、一覧・「関連」・sitemap・llms.txt から外れ、
 * ページには `noindex` が付く。**ただしページ自体は建って配られる**ので、
 * URLを知っていれば見える（秘密にはできない）。
 *
 * ファイルごと本番に置きたくない場合は仕様書の「レベル2」が要る（未実装）。
 */
export type Stage =
  /** 作りかけ。手元で見るだけ */
  | 'wip'
  /** テスト環境で見てもらう段階。まだ公開しない */
  | 'preview'
  /** 公開中 */
  | 'public';

/**
 * 一覧（`/games/`）の見出し。**見出し・ページ内リンクの `id`・並び順はここ1か所で持つ。**
 *
 * 仕様: [docs/features/games-ichiran-genre.md](../../docs/features/games-ichiran-genre.md)
 *
 * - `key` は一覧の `<section id>` と目次の `href="#…"` にそのまま使う。
 *   日本語の見出しから作らず ASCII の固定値にする（変えるとページ内リンクが切れる）
 * - 多いと見出しだけが並ぶので4つに絞る。5つ目は「ことば・クイズ」が3本を超えたら別の PR で足す
 */
export const GENRES = [
  { key: 'trump', label: 'トランプ・花札' },
  { key: 'board', label: 'ボード・テーブル' },
  { key: 'puzzle', label: 'パズル・脳トレ' },
  { key: 'action', label: 'アクション・腕だめし' },
] as const;

export type GameGenre = (typeof GENRES)[number]['key'];

export interface GameDef {
  slug: string;
  name: string;
  description: string;
  icon: string;
  /**
   * `/games/llms.txt` にだけ出す、ルール・設定の手がかり。
   *
   * 仕様: [docs/features/ai-assistant-channel.md](../../docs/features/ai-assistant-channel.md) の B-1。
   * AI経由の流入1位が大富豪なのに、llms.txt のゲーム行がツール行より短く、
   * 「どのルールに対応しているか（都落ち・革命・8切り など）」が本文にしか無かった。
   *
   * **ここに新しい説明を書かない。ページ本文にある語を並べるだけ**にする
   * （`tests/llms.test.ts` が、各語がそのゲームの `page.tsx` にあるかを検査する）。
   * 一覧カードや meta description には出ない。
   */
  keywords?: readonly string[];
  /**
   * 一覧の見出し（`GENRES` の `key`）。wip / preview でも必須
   * （公開する PR でジャンルを考え直さないで済むように）
   */
  genre: GameGenre;
  /** 公開の段階。`public` 以外は一覧にも sitemap にも出さない */
  stage: Stage;
  /** 内容を最後に更新した日（sitemap の lastmod。ビルド日ではない） */
  updatedAt: string;
}

// basePath込みのサイトURL。canonical・sitemap・JSON-LDはすべてここから作られる
export const SITE_URL = 'https://hasokon.com/games';
export const SITE_NAME = '無料ミニゲーム集';
export const COPYRIGHT_HOLDER = 'hasokon tools';
export const SITE_UPDATED_AT = '2026-08-04';

/**
 * SNS共有時のサムネイル（OGP画像）。
 *
 * 仕様: docs/features/ogp-image.md（案B・全ページ共通の1枚）
 *
 * 実体は `public/ogp.png`。basePath（/games）が付いて
 * https://hasokon.com/games/ogp.png で配信される。
 * 画像は design/ogp/gen-ogp.mjs で生成しており、直接編集しない
 * （tools と地の色を反転させて、ツールとゲームを見分けられるようにしている）。
 *
 * - **URLは絶対URLにすること。** 相対パスを解決できないクローラーが多い
 * - サイズは 1200×630 固定（X の summary_large_image の前提）
 */
export const OGP_IMAGE = {
  url: `${SITE_URL}/ogp.png`,
  width: 1200,
  height: 630,
  alt: SITE_NAME,
} as const;

export const games: GameDef[] = [
  {
    slug: 'solitaire',
    icon: 'Cards',
    name: 'ソリティア',
    description: '定番のクロンダイク。ドラッグでもタップでも動かせて、2回タップで自動移動。もどす機能つき。',
    keywords: ['クロンダイク', 'ドラッグ', '自動で移動', 'もどす'],
    genre: 'trump',
    stage: 'public',
    updatedAt: '2026-10-17',
  },
  {
    slug: 'spider',
    icon: 'Spade',
    name: 'スパイダーソリティア',
    description: '1スート〜4スートの3段階。KからAまで揃えて8組完成を目指します。',
    keywords: ['1スート', '2スート', '4スート', '8組', 'ドラッグ'],
    genre: 'trump',
    stage: 'public',
    updatedAt: '2026-10-17',
  },
  {
    slug: 'freecell',
    icon: 'Club',
    name: 'フリーセル',
    description: '全部の札が最初から見えている実力型のトランプパズル。まとめて移動にも対応。',
    keywords: ['表向き', 'まとめて移動', 'ドラッグ'],
    genre: 'trump',
    stage: 'public',
    updatedAt: '2026-11-20',
  },
  {
    // 「ピラミッド」は19世紀から遊ばれている伝統的なソリティアの一般名称で、
    // ルールにも名称にも権利者はいない（クロンダイク・スパイダーと同じ扱い）
    // （docs/features/game-pyramid-solitaire.md の「権利関係は無害」）。
    // ソリティア群をまとめて見せたいので、一覧では freecell の直後に置く
    slug: 'pyramid-solitaire',
    icon: 'Pyramid',
    name: 'ピラミッドソリティア',
    description:
      '足して13になる2枚を取り除いてピラミッドを崩すソリティア。Kは1枚で取れます。タップだけの簡単操作。',
    keywords: ['足して13', 'Kは1枚', '引き直し'],
    genre: 'trump',
    stage: 'public',
    updatedAt: '2026-08-17',
  },
  {
    // 「トライピークス」（Tri Peaks / Three Peaks）は1989年に考案された
    // ソリティアの一般名称で、ルールにも名称にも権利者はいない
    // （docs/features/game-tripeaks.md の「権利関係は無害」）。
    // ソリティア群をまとめて見せたいので、一覧ではピラミッドの直後に置く
    slug: 'tripeaks',
    icon: 'TriPeaks',
    name: 'トライピークス',
    description:
      '捨て札と1つ違いの札を取り除いて3つの山を崩すソリティア。AはKにも2にもつながります。連鎖を伸ばすほど高得点。',
    keywords: ['1つ違い', '連鎖', '引き直し'],
    genre: 'trump',
    stage: 'public',
    updatedAt: '2026-08-18',
  },
  {
    // 「ゴルフ（Golf Solitaire）」は古くから遊ばれてきた伝統的なソリティアの
    // 一般名称で、ルールにも名称にも権利者はいない（クロンダイク・スパイダー・
    // ピラミッド・トライピークスと同じ扱い。
    // docs/features/game-golf-solitaire.md の「権利関係」）。
    // ソリティア群をまとめて見せたいので、一覧ではトライピークスの直後に置く。
    slug: 'golf-solitaire',
    icon: 'Golf',
    name: 'ゴルフソリティア',
    description:
      '捨て札と1つ違いの札を手前から取り除くソリティア。取り切れなくても「残り何枚か」が成績になります。KとAをつなぐルールにも切り替え可能。',
    keywords: ['1つ違い', 'KとA', '残り何枚'],
    genre: 'trump',
    stage: 'public',
    updatedAt: '2026-09-05',
  },
  {
    slug: 'minesweeper',
    icon: 'Bomb',
    name: 'マインスイーパー',
    description: '数字をヒントに地雷を避ける定番パズル。初手は必ず安全。初級〜上級。',
    keywords: ['初級', '中級', '上級', '旗モード', '爆発しない'],
    genre: 'puzzle',
    stage: 'public',
    updatedAt: '2026-08-16',
  },
  {
    slug: '2048',
    icon: 'SquaresFour',
    name: '2048',
    description: 'スワイプで同じ数字を合体させて2048を目指すパズル。ベストスコア保存。',
    keywords: ['スワイプ', '合体', 'ベストスコア'],
    genre: 'puzzle',
    stage: 'public',
    updatedAt: '2026-08-16',
  },
  {
    slug: 'nanpre',
    icon: 'GridNine',
    name: 'ナンプレ',
    description: '定番の数字パズル。かんたん・ふつう・むずかしいの3段階。答えは必ず1通りです。',
    keywords: ['かんたん', 'ふつう', 'むずかしい', '答えは必ず1通り'],
    genre: 'puzzle',
    stage: 'public',
    updatedAt: '2026-08-16',
  },
  {
    // 足し算ナンプレ（キラー型）。docs/features/game-tashizan-nanpre.md
    // 「数独」は登録商標なので使わない（keywords にも入れない）。
    // **J-PlatPat での「足し算ナンプレ」「キラーナンプレ」「キラー数独」の確認は
    // `public` に上げる前のタスク**（仕様書の着手条件。運営者が確認する）。
    // 「キラー」が登録されていれば表示名は「足し算ナンプレ」だけにする。
    // ナンプレの変種なので、一覧ではナンプレの隣に置く
    slug: 'tashizan-nanpre',
    icon: 'CageGrid',
    name: '足し算ナンプレ',
    description:
      'ケージの合計だけを手がかりに1〜9を埋めるナンプレの変種。3段階と今日の1問、組み合わせヒントつき。',
    keywords: ['ケージの合計', '45 の法則', '今日の1問', '組み合わせ'],
    genre: 'puzzle',
    stage: 'preview',
    updatedAt: '2026-12-25',
  },
  {
    slug: 'nonogram',
    icon: 'GridFour',
    name: 'ノノグラム',
    description: '数字をヒントにマスを塗ると絵が出るパズル。5×5〜15×15の全30問。答えは必ず1通りです。',
    keywords: ['5×5', '10×10', '15×15', '全30問'],
    genre: 'puzzle',
    stage: 'public',
    updatedAt: '2026-08-11',
  },
  {
    // スターバトル系のルールは2003年の世界パズル選手権で公開された公知のもので、
    // ルール自体に権利者はいない（問題は自前で生成していて、他サイトの転記はしていない）。
    // **使わない名前**：「Queens」（LinkedIn）・「Meowdoku」（Oakever）・
    // 「Two Not Touch」（NYT／krazydad）。「スターバトル」も英語圏の商標を追い切れないので
    // name と slug には入れず、**ジャンル名として h1 と description にだけ併記する**
    // （docs/features/game-hoshioki-puzzle.md の「権利関係は無害」）。
    // **J-PlatPat での「星置き」「ほしおき」「スターバトル」の確認と、名前・slug の
    // 運営者確認は `public` に上げる前のタスク**（仕様書の状態行。「星置」は
    // 札幌市手稲区の地名でもあるため、記述的な別案も一緒に判断する）。
    // ナンプレ・ノノグラムと同じ「盤を見て考える」型なので、一覧ではその隣に置く
    slug: 'hoshioki-puzzle',
    icon: 'Star',
    name: '星置きパズル',
    description:
      '各行・各列・各ブロックに星を1つずつ。斜めも隣り合わない。5×5〜9×9の3段階と、毎日変わる今日の1問。',
    genre: 'puzzle',
    stage: 'wip',
    updatedAt: '2026-09-19',
  },
  {
    // 「1 から順に数字を通り、全マスを 1 本の道で埋める」型（LinkedIn Zip と同型）。
    // ルール自体に権利は及ばない。問題は自前の生成器で作り、他サイトの転記はしない。
    // **使わない名前**：「Zip」（LinkedIn が商標出願）・「Hidato」（登録商標）・
    // 「Numbrix」（Parade 誌）・「ナンバーリンク」（ニコリの登録商標。ルールも別物）。
    // **名称は説明的な「数字つなぎ一筆書き」を採った**（2026-09-27、運営者の判断）。
    // 造語の「ひとふでナンバー」は J-PlatPat を引けないまま公開することになるため、
    // 当たる可能性の低い説明的な名称に寄せて、確認待ちを解いた。
    // 同じ日替わり基盤（lib/daily.ts）を使う星置きパズルの隣に置く
    slug: 'suji-hitofude',
    icon: 'HitofudePath',
    name: '数字つなぎ一筆書き',
    description:
      '1から数字を順にたどり、全マスを1本の道で一筆書き。5×5〜7×7の3段階と、毎日変わる今日の1問。',
    keywords: ['一筆書き', '数字つなぎ', '今日の1問', '連続日数'],
    genre: 'puzzle',
    stage: 'public',
    updatedAt: '2026-09-27',
  },
  {
    // 盤を数字どおりのマス数の長方形に切り分けるロジックパズル（docs/features/game-shikaku-wake.md）。
    // ルールは 1989 年からの古典で、ルール（アイデア）に権利は及ばない。問題はすべて自前の生成器で作る。
    // **使わない名前**：「四角に切れ」（ニコリの作品名）・「Shikaku」・「Patches」（LinkedIn）。
    // 名称・slug・title・description・keywords・本文のどこにも書かない。
    // **J-PlatPat の確認（第9類・第28類・第41類で「四角わけ」「四角わけパズル」「しかくわけ」）は
    // 運営者のタスク**で、済むまで `wip`（slug は公開後に動かせないので、`wip` のうちに確定させる）。
    // 登録があれば name を「長方形に分けるパズル」、slug を `chohokei-wake` にする。
    // 数字つなぎ一筆書きと同じ日替わり基盤（lib/daily.ts）を使うので、その隣に置く
    slug: 'shikaku-wake',
    icon: 'RectSplit',
    name: '四角わけパズル',
    description: '数字の数だけのマスを長方形で囲んで、盤を切り分けるパズル。5×5〜9×9の3段階と、毎日変わる今日の1問。',
    keywords: ['長方形に区切る', '今日の1問', '答えは必ず1通り', '連続日数'],
    genre: 'puzzle',
    stage: 'public',
    updatedAt: '2026-10-16',
  },
  {
    // 島どうしを数字の本数の橋でつなぐロジックパズル（docs/features/game-hashi-kake.md）。
    // ルールは古典のペンシルパズルで、ルール（アイデア）に権利は及ばない。問題はすべて自前の生成器で作る。
    // **使わない名前**：「橋をかけろ」（ニコリの作品名）・「Hashiwokakero」・各アプリの商品名（「Hashi: Island Bridges」など）。
    // 名称・slug・title・description・keywords・本文のどこにも書かない。
    // **J-PlatPat の確認（第9類・第28類・第41類で「橋かけパズル」「橋かけ」「はしかけ」）は
    // 運営者のタスク**で、済むまで `wip`（slug は公開後に動かせないので、`wip` のうちに確定させる）。
    // 登録があれば name を「島をつなぐパズル」、slug を `shima-tsunagi` にする。
    // 四角わけパズルと同じ日替わり基盤（lib/daily.ts）を使うので、その隣に置く
    slug: 'hashi-kake',
    icon: 'Bridges',
    name: '橋かけパズル',
    description: '数字の本数だけ橋を架けて、全部の島を1つにつなぐパズル。3段階と毎日変わる今日の1問。',
    keywords: ['橋', '島をつなぐ', '今日の1問', '答えは必ず1通り', '連続日数'],
    genre: 'puzzle',
    stage: 'public',
    updatedAt: '2026-10-17',
  },
  {
    // 6 つの数と四則演算で目標の数をつくる計算パズル（docs/features/game-target-keisan.md）。
    // ルールは英国のクイズ番組の数字ラウンド（1982年〜）以来のジェネリックなもので権利者はいない。
    // **番組名・他社のゲーム名は表示名・slug・keywords・本文に使わない**（仕様書の「名称と権利」）。
    // 表示名・slug は仮。**`public` の前に運営者が名称を決める**（J-PlatPat で確認するか、
    // 説明的な「目標の数をつくる計算パズル」／`mokuhyo-keisan` に切り替える。仕様書の公開条件）。
    // `preview` の slug は本番に出ないので、改名しても redirect は要らない
    slug: 'target-keisan',
    icon: 'TargetNumber',
    name: 'ターゲット計算パズル',
    description:
      '6つの数を四則演算でつないで目標の数をつくる計算パズル。やさしい〜むずかしいの3段階と、毎日変わる今日の3問。',
    keywords: ['計算パズル', '四則演算', '今日の1問', '連続日数'],
    genre: 'puzzle',
    stage: 'preview',
    updatedAt: '2026-09-29',
  },
  {
    // まちがった式のマッチ棒を1本（むずかしい以上は2本）動かして正しい式にする脳トレ
    // （docs/features/game-matchbou-puzzle.md）。遊びの型は19世紀からの古典で、問題は自前の生成器で作る。
    // **`public` の前に J-PlatPat で「マッチ棒パズル」（第9類・第28類・第41類）を確認する。**
    // 使えない区分があれば表示名を「棒うごかし 計算パズル」にする（仕様書の冒頭）。
    // `public` にする PR で home のカード・GamePreview / GameIcon の絵を足す
    slug: 'matchbou',
    icon: 'Matchsticks',
    name: 'マッチ棒パズル',
    description:
      'まちがった式のマッチ棒を1本動かして、正しい式にする脳トレ。かんたん〜おにの4段、答えが1つの問題だけ。今日の1問と印刷つき。',
    keywords: ['1本動かす', '1本取る', '1本足す', '2本動かす', '今日の1問', 'A4に印刷'],
    genre: 'puzzle',
    stage: 'wip',
    updatedAt: '2026-12-09',
  },
  {
    slug: 'reversi',
    icon: 'Stones',
    name: 'リバーシ',
    description: '挟んで裏返す定番の対戦ゲーム。CPUは かんたん・ふつう・つよい の3段階。先手・後手も選べます。',
    keywords: ['8×8', '先手', '後手', 'もどす'],
    genre: 'board',
    stage: 'public',
    updatedAt: '2026-08-12',
  },
  {
    // 4人打ちの麻雀（CPU 3人と東風戦／半荘戦）。仕様: docs/features/game-mahjong-yonin.md
    // 「麻雀」は遊びの一般名で、一般にリーチ麻雀と呼ばれる標準的な規則だけを使う（特定の作品の名前・画面は使わない）。
    // **`preview` に上げる前に、運営者が J-PlatPat（第9類・第28類・第41類）で「麻雀」「マージャン」を確認し、
    // 赤ドラ・喰いタン・東風／半荘の既定と一覧での名前を決める**（仕様書の着手条件・「決めること」）。
    // 期日は 2027-03-15 に `preview`、2027-04-30 に `public`。`public` にする PR で
    // GamePreview / GameIcon の絵と home のカードを足す（仕様書の段階B）
    slug: 'mahjong',
    icon: 'MahjongTable',
    name: '麻雀（4人打ち）',
    description:
      'CPU 3人と打つ4人打ちの麻雀。東風戦・半荘戦、強さ3段階。役・符・点数は自動で、和了のたびに内訳を1枚で見せます。待ち牌・シャンテン数の初心者モードつき。',
    keywords: ['東風戦', '半荘戦', '赤ドラ', '喰いタン', '初心者モード', '符の内訳'],
    genre: 'board',
    stage: 'wip',
    updatedAt: '2026-12-24',
  },
  {
    // 「五目並べ」は伝統ゲームの一般名称で商標の問題は無い。競技ルールの
    // 「連珠」は禁じ手を実装していないので名乗らない
    // （docs/features/game-gomoku.md の「権利関係」）
    slug: 'gomoku',
    icon: 'FiveInARow',
    name: '五目並べ',
    description:
      '13×13の盤に先に5つ並べたほうが勝ちの定番ボードゲーム。CPUは かんたん・ふつう・つよい の3段階。禁じ手なし。',
    keywords: ['13×13', '5つ並べ', '待った', '投了'],
    genre: 'board',
    stage: 'public',
    updatedAt: '2026-08-14',
  },
  {
    // 1手詰・3手詰の詰将棋（docs/features/game-tsume-shogi.md）。「詰将棋」は将棋のジャンルの一般名称。
    // **名称と slug の J-PlatPat 確認（第9類・第28類・第41類）は運営者のタスク**で、済むまで `wip`
    // （slug は公開後に動かせないので、確認してから `preview` に上げる。仕様書の着手条件）。
    // 問題はすべてプログラムで生成していて、他人の作品は収録しない。ページ本文に他団体・他サイト名を出さない。
    // 盤のボードゲームなので、五目並べ・リバーシの隣に置く。カードの絵（GameIcon の BOARD）は `public` にするPRで描く
    slug: 'tsume-shogi',
    icon: 'ShogiKing',
    name: '詰将棋（1手詰・3手詰）',
    description:
      '1手詰・3手詰の詰将棋を自動生成で何問でも。毎日変わる「今日の1問」は全員同じ3手詰で、解いた秒数と連続日数を記録。',
    keywords: ['1手詰', '3手詰', '今日の1問', '打ち歩詰め', '二歩', '合駒'],
    genre: 'board',
    stage: 'wip',
    updatedAt: '2026-10-02',
  },
  {
    // 9×9の将棋盤ではさんで取る昔ながらの遊び（docs/features/game-hasami-shogi.md）。特定の作品ではない遊びの総称。
    // **名称と slug の J-PlatPat 確認（第9類・第28類・第41類）は運営者のタスク**で、済むまで `wip`
    // （slug は公開後に動かせないので、確認してから `preview` に上げる。仕様書の着手条件。詰将棋と同じ扱い）。
    // 盤と駒の描画は詰将棋と共通（app/_shogi/ShogiBoard.tsx）。カードの絵は `public` にするPRで描く
    slug: 'hasami-shogi',
    icon: 'HasamiShogi',
    name: 'はさみ将棋',
    description:
      '9×9の将棋盤で、縦横に動く駒で相手の駒をはさんで取る昔ながらの遊び。CPUは3段階、隅取りのあり／なしと勝ちの枚数も選べます。',
    keywords: ['隅取り', '5枚', '3枚差', '千日手', '待った', '投了'],
    genre: 'board',
    stage: 'wip',
    updatedAt: '2026-10-14',
  },
  {
    // 囲碁（6路・9路）（docs/features/game-igo.md）。「囲碁」は一般名。
    // **入門の遊び方の呼び名「石取り」の J-PlatPat 確認（第9類・第28類・第41類）は運営者のタスク**で、済むまで `wip`
    // （slug は公開後に動かせないので、確認してから `preview` に上げる。仕様書の着手条件 1）。
    // 既存の囲碁ソフト・団体の教材の名前・絵・詰碁の作品は使わない（着手条件 2）。カードの絵は `public` にするPRで描く
    slug: 'igo',
    icon: 'Igo',
    name: '囲碁（6路・9路）',
    description:
      '6路の「石取り」から始める囲碁。9路盤の対局は地を数えて勝敗、死に石はCPUが推してタップで直せます。CPUは3段階、2人で対面も。',
    keywords: ['石取り', '9路盤', 'あげはま', 'コミ', 'コウ', '置き石', '死に石', 'アタリ'],
    genre: 'board',
    stage: 'wip',
    updatedAt: '2026-11-07',
  },
  {
    // チェス（docs/features/game-chess.md）。数百年前から遊ばれている伝統ゲームの一般名称で、ルールに権利は無い。
    // **名称と slug の J-PlatPat 確認（第9類・第28類・第41類）は運営者のタスク**で、済むまで `wip`
    // （slug は公開後に動かせないので、確認してから `preview` に上げる。仕様書の着手条件 1）。
    // 市販品・アプリ・サービスの名称は表示名にも title にも使わない。駒の絵は自作の SVG（着手条件 2）。
    // カードの絵（GamePreview・GameIcon の BOARD）は `public` にするPRで描く
    slug: 'chess',
    icon: 'ChessKnight',
    name: 'チェス',
    description:
      'CPUは かんたん・ふつう・つよい の3段階、白・黒を選べるチェス。駒をタップすると動ける先が光ります。日替わりの「今日の1手詰め」つき。',
    keywords: ['キャスリング', 'アンパッサン', 'プロモーション', 'ステイルメイト', '今日の1手詰め', '1手もどす', '投了'],
    genre: 'board',
    stage: 'wip',
    updatedAt: '2026-11-03',
  },
  {
    // 将棋（本将棋・CPU 対戦。docs/features/game-shogi.md）。伝統ゲームの一般名称で、ルールに権利は無い。
    // **名称と slug の J-PlatPat 確認（第9類・第28類・第41類）は運営者のタスク**で、済むまで `wip`
    // （slug は公開後に動かせないので、確認してから `preview` に上げる。仕様書の着手条件 1。チェスと同じ順）。
    // アプリ・サービスの名称は表示名にも title にも使わない。駒は自作の SVG（五角形に漢字。着手条件 2）。
    // 盤と駒は詰将棋・はさみ将棋と共通（app/_shogi/ShogiBoard.tsx）。カードの絵は `public` にするPRで描く
    slug: 'shogi',
    icon: 'Shogi',
    name: '将棋',
    description:
      'CPUは かんたん・ふつう・つよい の3段階。先手・後手と駒落ち（香・角・飛車・二枚）を選べる将棋。駒をタップすると動ける先が光り、二歩や打ち歩詰めは理由つきで止めます。棋譜はKIF形式でコピー。',
    keywords: ['駒落ち', '二歩', '打ち歩詰め', '千日手', '持将棋', '棋譜', 'KIF', '1手もどす', '投了'],
    genre: 'board',
    stage: 'wip',
    updatedAt: '2026-12-16',
  },
  {
    // バックギャモン（docs/features/game-backgammon.md）。数千年前からある盤上遊戯の一般名で、ルールに権利は無い。
    // **名称と slug の J-PlatPat 確認（第9類・第28類・第41類）は運営者のタスク**で、済むまで `wip`
    // （支障があれば name を「すごろく（盤双六）」、slug を `ban-sugoroku` にする。`wip` のうちに確定させる）。
    // 他社のアプリ名・サイト名は表示名にも本文にも使わない。評価関数は自前（GPL のコード・重みは移植しない）。
    // カードの絵（GamePreview・GameIcon の BOARD）は `public` にするPRで描く
    slug: 'backgammon',
    icon: 'Backgammon',
    name: 'バックギャモン',
    description:
      'サイコロ2個の目で15個の駒を回し、先に全部上げきったほうが勝つ古典ボードゲーム。CPUは かんたん・ふつう・つよい の3段階、2人で対戦も。動かせる駒と行き先が光ります。',
    keywords: ['ピップカウント', 'ベアオフ', 'ヒット', 'エンター', 'ギャモン', 'ゾロ目', 'ブロット'],
    genre: 'board',
    stage: 'wip',
    updatedAt: '2026-11-10',
  },
  {
    // すごろく（docs/features/game-sugoroku.md）。江戸時代から遊ばれてきた一般名の遊び（絵双六）で、
    // 盤・マスの文言・絵はすべて自前（市販の盤は模写しない）。バックギャモンの代案「すごろく（盤双六）」・
    // `ban-sugoroku` とは別の名前のまま（slug は `sugoroku`）。
    // **J-PlatPat の確認（第9類・第28類・第41類で「すごろく」「双六」）は運営者のタスク**で、済むまで `wip`。
    // **2026-12-20 までに `public`**（`public` にする PR で home のカード・GamePreview・GameIcon の BOARD も描く）
    slug: 'sugoroku',
    icon: 'Sugoroku',
    name: 'すごろく',
    description:
      'サイコロをふってゴールへ。1台の画面を回して2〜4人、1人なら CPU と。長さは3段階、お正月とどうぶつの盤。A4に印刷して紙でも遊べます。',
    keywords: ['みじかい', 'ふつう', 'ながい', 'こえてもOK', 'ぴったり', 'いじわるマス', '今日の盤', '印刷', 'サイコロの展開図'],
    genre: 'board',
    stage: 'wip',
    updatedAt: '2026-11-29',
  },
  {
    // 「大富豪（大貧民）」は日本の伝統的なトランプ遊びの一般名称で、ルールも名称も
    // パブリックドメイン。商標の問題は無い
    // （docs/features/game-daifugo.md の「権利面が完全にクリーン」）
    slug: 'daifugo',
    icon: 'Crown',
    name: '大富豪',
    description:
      'CPU3人と5回戦を戦うトランプの定番。8切り・革命・縛りに対応し、都落ち・11バック・スペ3返しも切り替えられます。',
    keywords: [
      '8切り',
      '革命',
      '縛り',
      '階段',
      '11バック',
      '5飛ばし',
      '9リバース',
      'スペ3返し',
      '都落ち',
    ],
    genre: 'trump',
    stage: 'public',
    updatedAt: '2026-11-19',
  },
  {
    // 「七並べ」（Sevens / Fan Tan）は伝統的トランプゲームの一般名称で、ルールも名称も
    // パブリックドメイン。商標の問題は無い
    // （docs/features/game-shichinarabe.md の「権利関係が無害」）
    slug: 'shichinarabe',
    icon: 'Sevens',
    name: '七並べ',
    description:
      'CPU3人と5回戦を戦うトランプの定番。パスは3回まで、4回目で失格して手札が場に開きます。トンネルも切り替え可能。',
    keywords: ['パスは3回まで', '失格', 'トンネル'],
    genre: 'trump',
    stage: 'public',
    updatedAt: '2026-08-14',
  },
  {
    // 「神経衰弱」（Concentration / Memory）は伝統的なトランプ遊びの一般名称で、
    // ルールも名称もパブリックドメイン。商標の問題は無い
    // （docs/features/game-shinkei-suijaku.md の「権利関係的に無害」）
    slug: 'shinkei-suijaku',
    icon: 'MemoryPair',
    name: '神経衰弱',
    description:
      'めくった2枚が同じ数字ならもらえる定番のカードゲーム。ひとりでタイムアタック、CPU対戦は強さ3段階。12〜52枚から選べます。',
    keywords: ['タイムアタック', '12枚', '20枚', '28枚', '52枚'],
    genre: 'trump',
    stage: 'public',
    updatedAt: '2026-08-14',
  },
  {
    // 「スピード」（Speed / Spit）は伝統的なトランプ2人遊びの一般名称で、ルールも
    // 名称もパブリックドメイン。商標の問題は無い
    // （docs/features/game-speed.md の「権利関係的に無害な題材」）
    slug: 'speed',
    icon: 'SpeedBolt',
    name: 'スピード',
    description:
      '台札と1つ違いの数字を、手番を待たずに出し合うトランプの定番。CPU対戦は反応の速さで強さ3段階。1ゲーム1〜2分。',
    keywords: ['台札', '強さ3段階', 'ベストタイム'],
    genre: 'trump',
    stage: 'public',
    updatedAt: '2026-08-15',
  },
  {
    // ブラックジャックのルールは公有で、ゲーム名も一般名として流通している
    // （docs/features/game-blackjack.md）。同名の著名な漫画があるので、それを連想させる
    // 見た目（人物・配色）は使わず、アイコンは札そのもの（札の枠に「21」）にしている。
    // **名称と slug の J-PlatPat 確認（第9類・第41類）は運営者のタスク**で、済むまで `wip`。
    // 確認が済んだら `preview` に上げ、AdSense のポリシー表示を 2 週間見る（仕様書の手順）。
    // `public` への昇格は google-index-recovery.md の解除判断後。
    // チップは購入・換金の無い点数だけ。説明文にも「カジノ」「必勝」の語は使わない
    slug: 'blackjack',
    icon: 'Cards21',
    name: 'ブラックジャック',
    description:
      '合計を21に近づけて、CPUのディーラーと1対1で勝負するトランプの定番。ヒット・スタンド・ダブルダウン・スプリットに対応。チップは点数だけでお金はかかりません。',
    keywords: ['ヒット', 'スタンド', 'ダブルダウン', 'スプリット', '3:2', 'ソフト17'],
    genre: 'trump',
    stage: 'wip',
    updatedAt: '2026-09-27',
  },
  {
    // 「ダウト」はトランプ遊びの一般名で、特定の会社の作品名ではない。英語圏の同種の遊び
    // （"I Doubt It" ほか）の名称は使わない（docs/features/game-doubt.md の「名称と権利」）。
    // 札の絵柄は自前の CardView.tsx。`public` への昇格は運営者の判断で、絵（GameIcon の BOARD・
    // GamePreview）は `public` にする PR で描く
    slug: 'doubt',
    icon: 'Doubt',
    name: 'ダウト',
    description:
      'A・2・3…Kの順に札を伏せて出し、ウソだと思ったら「ダウト！」。CPU 3人と4人で遊ぶ、読み合いのトランプ。CPUは3段階。',
    keywords: ['ダウト', 'トランプ', 'CPU対戦', 'ウソ', '読み合い'],
    genre: 'trump',
    stage: 'public',
    updatedAt: '2026-10-18',
  },
  {
    // 石を反時計回りに配ってゴールに集める「マンカラ（カラハ）」（docs/features/game-mancala.md）。
    // 石まき遊びの総称で、ルールそのものに権利は無い。**「マンカラ・カラハ」の並び（市販の盤の商品名）と、
    // 日本レクリエーション協会の変種の名前は表示名・title に使わない**。市販の盤の意匠（木目の舟形・宝石風の石）もまねない。
    // **J-PlatPat の確認（第9類・第28類・第41類で「マンカラ」「カラハ」「マンカラ・カラハ」）は運営者のタスク**で、
    // 済むまで `wip`（slug は公開後に動かせない）。登録があれば name を「石まきゲーム」、slug を `ishimaki` にする
    slug: 'mancala',
    icon: 'Mancala',
    name: 'マンカラ',
    description:
      '石を反時計回りに1個ずつ配って、自分のゴールに多く集めたほうが勝ち。CPU対戦は3段階で先手・後手は交互。日替わりの「今日の1手番」は全員同じ局面です。',
    keywords: ['カラハ', 'もう1回', '横取り', 'CPUと対戦', '今日の1手番'],
    genre: 'board',
    stage: 'wip',
    updatedAt: '2026-10-19',
  },
  {
    // 縦 6 × 横 7 の盤の上からコマを落として 4 つ並べる「四目並べ」（docs/features/game-yonmoku-narabe.md）。
    // 19 世紀からある遊びで、ルールに権利は無い。**米国の玩具会社の商品名は表示名・title・description・
    // keywords・slug・本文のどこにも書かない**（仕様書の着手条件 2。`tests/yonmoku-narabe.test.ts` が見張る）。
    // 盤の色もその商品（青い枠・赤と黄のコマ）をまねず、リバーシと同じ黒・白のコマで描く。
    // **J-PlatPat の確認（第9類・第28類・第41類で「四目並べ」）は運営者のタスク**で、
    // 済むまで `wip`（slug は公開後に動かせない）
    slug: 'yonmoku-narabe',
    icon: 'YonmokuNarabe',
    name: '四目並べ',
    description:
      '縦6×横7の盤に上からコマを落とし、縦・横・斜めに4つ並べたら勝ち。CPU対戦は3段階、1台を交互に使う2人対戦も。1局2〜5分です。',
    keywords: ['CPUと対戦', '2人で対戦', '1手もどす', '投了', '斜め'],
    genre: 'board',
    stage: 'wip',
    updatedAt: '2026-11-06',
  },
  {
    // 隣の駒を縦か横に飛び越えて取り、1 本だけ残す一人用パズル（docs/features/game-peg-solitaire.md）。
    // 17 世紀末のフランス宮廷から続く古典で、ルールに権利は無い。**英語圏の市販品・アプリの名前は
    // 名称・title・description・keywords・本文のどれにも書かない**（仕様書の着手条件 2）。
    // **J-PlatPat の確認（第9類・第28類・第41類で「ペグ・ソリティア」「ペグソリティア」）は運営者のタスク**で、
    // 済むまで `wip`（slug は公開後に動かせない）。登録があれば name を「駒とびパズル」、slug を `koma-tobi` にする
    slug: 'peg-solitaire',
    icon: 'PegSolitaire',
    name: 'ペグ・ソリティア',
    description:
      '隣の駒を縦か横に飛び越えて取り、最後に1本だけ残す一人用パズル。毎日かわる今日の1問は必ず解ける局面。英国式33穴（最短18手）と三角15穴も遊べます。',
    keywords: ['今日の1問', '英国式33穴', '三角15穴', '完全クリア', 'ヒント', '待った'],
    genre: 'puzzle',
    stage: 'wip',
    updatedAt: '2026-10-30',
  },
  {
    // 3本の柱の円盤を右端へ移す一人用パズル（docs/features/game-hanoi-no-to.md）。
    // 1883 年にエドゥアール・リュカが出したパズルの一般名で、特定の商品名・アプリ名ではない。
    // 盤も円盤も単色の図形だけで、市販品の木の意匠や特定アプリの画面はまねない。
    // **J-PlatPat の確認（第9類・第28類・第41類で「ハノイの塔」）は運営者のタスク**で、
    // 済むまで `wip` のまま（`preview` に上げない。仕様書の着手条件）。
    // 登録があれば name を「円盤うつしパズル」、slug を `enban-utsushi` にする（slug は公開後に動かせない）
    slug: 'hanoi',
    icon: 'Hanoi',
    name: 'ハノイの塔',
    description:
      '3本の柱の円盤を、小さい円盤の上に大きい円盤を置かずに右の柱へ移す一人用パズル。円盤は3〜8枚。最少手数（2ⁿ−1）との比較、最短の1手を見るヒント、手順の自動再生つき。',
    keywords: ['最少手数', '2ⁿ−1', 'ヒント', '自動再生', '1手戻す'],
    genre: 'puzzle',
    stage: 'wip',
    updatedAt: '2026-11-08',
  },
  {
    // ハーツのルールは公有で、「ハーツ」は英語の一般名 hearts の片仮名
    // （docs/features/game-hearts.md の「名称と権利」）。Microsoft の「Hearts」の画面・札の絵柄・
    // キャラクター名は真似ず、CPU の呼び名は大富豪の SEAT_NAMES に揃えている。
    // 「Windows」は商標なので name・description には入れない（本文の説明の 1 か所だけ）。
    // **名称の J-PlatPat 確認（第9類・第41類）は運営者のタスク**で、登録があれば
    // 表示名「ハートを避けるトランプ（ハーツ）」・slug `heart-yoke` に変える。
    // `public` への昇格は google-index-recovery.md の解除判断後。絵（GameIcon の BOARD）は
    // `public` にする PR で描く
    slug: 'hearts',
    icon: 'Hearts',
    name: 'ハーツ',
    description:
      'ハートと♠Qを取らないように立ち回る、CPU 3人と4人で遊ぶトランプの定番。パス・ハートブレイク・シュートザムーンに対応し、1局だけでも100点までの試合でも遊べます。',
    keywords: ['ハートブレイク', 'シュートザムーン', '♠Q', 'フォロー', 'パス'],
    genre: 'trump',
    stage: 'preview',
    updatedAt: '2026-09-30',
  },
  {
    // 「ナポレオン」は日本で広く遊ばれてきたトランプの遊び方の一般名で、ルールも公有
    // （docs/features/game-napoleon.md の「名称と権利」）。他社のアプリ名はページに出さない。
    // **名称の J-PlatPat 確認（第9類・第41類）は運営者のタスク**で、登録があれば
    // 表示名を「副官を探すトランプ（ナポレオン）」にし、`preview` のうちに slug を変える。
    // `public` にする PR で home のカードと絵（GameIcon の BOARD・GamePreview）を足す
    slug: 'napoleon',
    icon: 'Napoleon',
    name: 'ナポレオン',
    description:
      '宣言で一番強い人がナポレオン。指定カードの副官は出るまで誰か分からない、CPU 4人と5人で遊ぶ日本のトランプ。オールマイティ・正ジャック・裏ジャックの強さを画面で覚えられます。',
    keywords: ['オールマイティ', '正ジャック', '裏ジャック', 'よろめき', 'セイム2', '副官', '単独'],
    genre: 'trump',
    stage: 'preview',
    updatedAt: '2027-01-02',
  },
  {
    // 「ページワン」は日本で古くから遊ばれているトランプ遊びの一般名で、ルールも公有
    // （docs/features/game-page-one.md）。ルールは Wikibooks「トランプ/ページワン」に沿い、
    // 違う点はページの「当サイトの決まり」に並べる。アメリカンページワン（特殊札）は入れない。
    // **名称の J-PlatPat 確認（第9類・第41類）は運営者のタスク**で、登録があれば
    // 表示名を「同じマークを出し合うトランプ（ページワン）」に変える。
    // `public` にする PR で home のカードと絵（GameIcon の BOARD・GamePreview）を足す
    slug: 'page-one',
    icon: 'PageOne',
    name: 'ページワン',
    description:
      '場と同じマークを出し合い、一番強い札を出した人が次の親。出せなければ山札から引き、残り1枚で「ページワン！」。CPU 3段階・2〜4人で遊ぶ日本の定番トランプ。',
    keywords: ['ページワン', 'ジョーカー', '山札', '言い忘れ', 'アメリカンページワン'],
    genre: 'trump',
    stage: 'preview',
    updatedAt: '2026-12-27',
  },
  {
    // 「セブンブリッジ」は日本で古くから遊ばれているラミー系トランプの一般名で、ルールも公有
    // （docs/features/game-seven-bridge.md）。ルールは pagat.com「Seven Bridge」と
    // Wikibooks「トランプ/セブンブリッジ」に沿い、当サイトで選んだ点はページの「当サイトの決まり」に並べる。
    // **名称の J-PlatPat 確認（第9類・第28類・第41類）は運営者のタスク**で、登録があれば
    // 表示名を「7 から始めるラミー（セブンブリッジ）」などに変える。
    // **2027-03-31 までに public。** public にする PR で home のカードと絵（GameIcon の BOARD・GamePreview）を足す
    slug: 'seven-bridge',
    icon: 'SevenBridge',
    name: 'セブンブリッジ',
    description:
      '7枚の手札で同じ数字3枚・同じマークの連番を作って場に出し、手札をなくす日本生まれのラミー。7は1枚でも組。ポン・チーあり、CPU 3段階・2〜4人の5回戦。',
    keywords: ['セブンブリッジ', 'ポン', 'チー', '一度に全部出して上がり', '失点', 'ジョーカー'],
    genre: 'trump',
    stage: 'preview',
    updatedAt: '2026-12-29',
  },
  {
    // 花札のルールも伝統的な絵柄（松に鶴・芒に月など）もパブリックドメインで、
    // 権利者はいない。特定メーカーの製品の絵柄は模写せず、48枚とも自前のSVGで
    // 描き起こしている。ゲーム名も一般名称の「花札 こいこい」だけを使う
    // （docs/features/game-hanafuda-koikoi.md の「権利リスクがない」）
    slug: 'hanafuda-koikoi',
    icon: 'Hanafuda',
    name: '花札 こいこい',
    description:
      '日本の伝統札で遊ぶ2人用の定番。CPU対戦は強さ3段階で、6ヶ月戦と12ヶ月戦を選べます。役の一覧と、あと何枚で役になるかの案内つき。',
    keywords: ['こいこい', '五光', '赤短', '猪鹿蝶', '6ヶ月戦', '12ヶ月戦'],
    genre: 'trump',
    stage: 'public',
    updatedAt: '2026-08-15',
  },
  {
    // 「上海」はサン電子（サンソフト）が国内で商標を保有しているため名前に使わない。
    // 一般名称の「麻雀ソリティア」で統一する
    // （docs/features/game-mahjong-solitaire.md の「権利関係の確認」）
    slug: 'mahjong-solitaire',
    icon: 'Tiles',
    name: '麻雀ソリティア',
    description:
      '亀の形に積んだ144枚から同じ絵柄を2つずつ消す絵合わせパズル。必ず最後まで消せる盤面を配ります。',
    keywords: ['144枚', '亀の形', 'ヒント', '並べ替え'],
    genre: 'puzzle',
    stage: 'public',
    updatedAt: '2026-08-13',
  },
  {
    // 「二角取り」はジャンルの一般名称。商標色の強い「四川省」は名前に使っていない。
    // **J-PlatPat での商標確認が済むまで `preview`**（運営者の判断・2026-08-22）。
    // 色水ソートと違い **slug 自体が未確認の語**で、公開するとURLが動かせなくなる。
    // 確認で問題なければ `public` に上げ、登録があれば slug ごと `pair-tiles` にする
    // （docs/features/game-nikakudori.md の状態行）。
    // 麻雀ソリティアと客層が重なるので、一覧では隣に置く
    slug: 'nikakudori',
    icon: 'TilesPath',
    name: '二角取り',
    description:
      '曲がり角2回以内の経路で同じ麻雀牌を2つずつ消していくパズル。3段階の広さから選べます。必ず最後まで消せる盤面を配り、詰んだら「並べ替え」で解決します。',
    genre: 'puzzle',
    stage: 'preview',
    updatedAt: '2026-08-20',
  },
  {
    // 「Block Blast」「Woodoku」等は他社の固有名なので使わず、一般名詞の
    // 「ブロックパズル」で立てる（docs/features/game-block-puzzle.md の「権利関係」）
    slug: 'block-puzzle',
    icon: 'Blocks',
    name: 'ブロックパズル',
    description:
      '8×8の盤面に配られたピースを置いて、揃った行と列を消すパズル。時間制限なしでじっくり遊べます。',
    keywords: ['8×8', '行と列', '時間制限なし'],
    genre: 'puzzle',
    stage: 'public',
    updatedAt: '2026-08-13',
  },
  {
    // 隣と入れ替えて3つそろえる「マッチ3」は、1994年の Shariki 以来のジェネリックなルールで、
    // 権利者はいない（docs/features/game-match3.md の「権利関係は無害」）。既存タイトルの名称・
    // 宝石やキャンディの絵柄・効果音はなぞらず、6種の幾何図形（色と形が1対1）で描いている。
    // **「マッチ3」「マッチスリー」の J-PlatPat 確認（第9類・第28類・第41類）は運営者のタスク**で、
    // 済むまで `wip`。登録が見つかったら name を「入れ替え3つそろえ」、slug を
    // `irekae-sanzoroe` に切り替える（`wip` のうちに済ませる。公開後はURLを動かせない）。
    // 同じ「格子に置く／消す」型のブロックパズルの隣に置く
    slug: 'match3',
    icon: 'Match3',
    name: 'マッチ3パズル',
    description:
      '隣どうしを入れ替えて、同じ形を3つそろえて消すパズル。今日の盤面は全員同じで、30手のスコア勝負。手数無制限のエンドレスつき。',
    keywords: ['8×8', '30手', '日替わり', '連鎖'],
    genre: 'puzzle',
    stage: 'wip',
    updatedAt: '2026-09-29',
  },
  {
    // 左右 2 枚の絵から違いを見つける「間違い探し」（docs/features/game-machigai-sagashi.md）。
    // 絵は幾何図形をシードから並べて作り、既存タイトルのキャラクター・写真・イラストは使わない。
    // 「間違い探し」は普通名詞だが、**J-PlatPat の確認（第9類・第28類・第41類）は運営者のタスク**で、
    // 済むまで `wip`。登録が見つかったら name を「ちがい見つけ」、slug を `chigai-mitsuke` に切り替える
    // （`wip` のうちに済ませる。公開後はURLを動かせない）。生成・注入・当たり判定のテストはそろっているので、
    // 名称が確定したら `preview` へ上げてよい。同じ「見比べる・覚える」観察系の神経衰弱の近くに置く
    slug: 'machigai-sagashi',
    icon: 'Binoculars',
    name: '間違い探し',
    description:
      '左右2枚の絵から5つの違いを見つける脳トレ。今日の1枚は全員同じ絵で、何秒で見つけたかを競えます。やさしい〜むずかしいのエンドレスつき。',
    keywords: ['脳トレ', '5つの違い', '日替わり', '観察力'],
    genre: 'puzzle',
    stage: 'wip',
    updatedAt: '2026-10-01',
  },
  {
    // 盤の矢印をタップして向きの方向へ抜く「矢印ぬき」（docs/features/game-yajirushi-nuki.md）。
    // ルールは古典の棒取り（ミカド）を方向つきにしたもので、模倣作が数十本ある一般的な型。
    // 海外アプリの名前・ストアの画像・特定アプリの面の配置は使わず、盤はすべて生成する。
    // **J-PlatPat の確認（第9類・第28類・第41類で「矢印ぬき」「やじるしぬき」「矢印パズル」）は
    // 運営者のタスク**で、済むまで `wip`（slug は公開後に動かせないので、`wip` のうちに確定させる）。
    // `preview` は運営者がテスト環境で 7×7（ふつう）を数面遊んで「簡単すぎない」と判断してから
    slug: 'yajirushi-nuki',
    icon: 'ArrowsOutCardinal',
    name: '矢印ぬき',
    description:
      '矢印をタップして向きの方向へ抜くパズル。いま抜けられる矢印を見つけて全部抜けばクリア。今日の1面は全員同じ盤で、ミスの数とタイムを競えます。',
    keywords: ['矢印パズル', 'ハート', '今日の1面', 'ヒント'],
    genre: 'puzzle',
    stage: 'wip',
    updatedAt: '2026-10-06',
  },
  {
    // 盤の数字から「同じ数」か「足して10」の組を消して盤を空にする「数字けし」（docs/features/game-suji-keshi.md）。
    // ルールは紙と鉛筆の古い数字遊びで、同型のアプリが複数の開発元から出ている一般的な型。
    // 海外アプリの名前・ストアの画像・特定アプリの面の並びは使わず、盤はすべて生成する。
    // **J-PlatPat の確認（第9類・第28類・第41類で「数字けし」「すうじけし」）は運営者のタスク**で、
    // 済むまで `wip`（slug は公開後に動かせないので、`wip` のうちに確定させる）。
    // `preview` は運営者がテスト環境の 390×844 と 820×1180 で今日の 1 面を遊んで問題なければ
    slug: 'suji-keshi',
    icon: 'NumberCircleNine',
    name: '数字けし',
    description:
      '同じ数か足して10になる2つの数字を選んで消していく数字パズル。盤を空にすればクリア。詰まったら残りを書き足せます（4回まで）。今日の1面は全員同じ盤です。',
    keywords: ['足して10', '数字パズル', '今日の1面', '書き足し', '脳トレ'],
    genre: 'puzzle',
    stage: 'wip',
    updatedAt: '2026-10-11',
  },
  {
    // 重複なし 3〜4 桁の数を「ヒット」「ブロー」のヒントで当てる数あて（docs/features/game-hit-blow.md）。
    // 原型は紙と鉛筆の「Bulls and Cows」で、ルールそのものに権利は無い。
    // **商品名・テレビ番組名・市販のボードゲームの名前は表示名・slug・keywords・本文に使わない**。色のピンの見た目も使わない。
    // **J-PlatPat の確認（第9類・第28類・第41類で「ヒット＆ブロー」「ヒットアンドブロー」「HIT&BLOW」）は
    // 運営者のタスク**で、済むまで `wip`（slug は公開後に動かせないので、`wip` のうちに確定させる）。
    // 登録があれば name を「数あて」、slug を `kazu-ate` にする（ルールの説明の中でだけ「ヒット」「ブロー」を使う）
    slug: 'hit-blow',
    icon: 'Numpad',
    name: 'ヒット＆ブロー',
    description:
      '相手が隠した重複なしの数を「ヒット」「ブロー」のヒントで当てる数あて推理ゲーム。今日の1問は全員同じ数。CPUと交互に当て合う対戦は3段階。テンキーのタップだけで遊べます。',
    keywords: ['数あて', 'ヒット', 'ブロー', '今日の1問', 'CPUと対戦', '推理ゲーム'],
    genre: 'puzzle',
    stage: 'public',
    updatedAt: '2026-10-15',
  },
  {
    // 色水を注ぎ替えて色ごとにそろえる「ウォーターソート／カラーソート」型は、
    // 同型のアプリ・ブラウザ版が多数共存しているジェネリックなルールで、
    // ルール自体に権利者はいない（docs/features/game-color-sort.md の「権利関係は無害」）。
    // 特定アプリの名称・画面・配色はなぞらず、一般記述の「色水ソート」で立てている。
    // **J-PlatPat での名称の商標確認は未了**（docs/features/game-color-sort.md の状態行）。
    // 登録が見つかったら「色水の並べ替えパズル」等に切り替える
    slug: 'color-sort',
    icon: 'Tubes',
    name: '色水ソート',
    description:
      '色水を試験管に注ぎ分けて同じ色を1本にそろえるパズル。かんたん・ふつう・むずかしいの3段階。時間制限なしでのんびり遊べます。',
    keywords: ['試験管', '同じ色で4段', 'かんたん', 'むずかしい'],
    genre: 'puzzle',
    stage: 'public',
    updatedAt: '2026-08-19',
  },
  {
    // スライドブロックパズルのルールは1900年代はじめの古典で、特許も意匠もとうに切れて
    // いる（docs/features/game-hakoiri-musume.md の「権利関係は無害」）。駒の呼び名と
    // 4×5の標準配置も伝統的なもので、特定社のものではない。市販品のパッケージ絵・
    // 書体・特定アプリの画面はなぞらず、色と文字だけの平面にしている。
    // **英語名「Klotski」は併記しない**（外国での登録状況を追えないため）。
    // **「箱入り娘」の名称の商標確認（J-PlatPat・第28類/第9類）は運営者のタスク**で、
    // 仕様書の状態行のとおり**着手前に確認して名称と slug を確定させる約束**。
    // 登録が見つかったら name を「娘を外に出すスライドパズル」、slug を
    // `slide-out-puzzle` に切り替える（`wip` のうちに済ませる。公開後はURLを動かせない）。
    // 同じ「盤を見て考える」型の色水ソート・ブロックパズルの隣に置く
    slug: 'hakoiri-musume',
    icon: 'SlidingBlocks',
    name: '箱入り娘',
    description:
      '4×5の盤で駒を滑らせ、大きな「娘」を下の出口まで運ぶ古典のスライドパズル。やさしい配置から伝統的な標準配置、むずかしい配置まで全10面。最短手数つき。',
    genre: 'puzzle',
    stage: 'wip',
    updatedAt: '2026-09-18',
  },
  {
    // 15パズルは1870年代に米国で広まったパズルで、ルールにも名前にも権利者はいない
    // （「15パズル」「スライドパズル」は一般名称。docs/features/game-15-puzzle.md）。
    // **名称の J-PlatPat 確認（第9類・第28類）は運営者のタスク**で、`public` にする前に済ませる。
    // 登録が見つかったら name を「数字ならべ」に、slug も合わせて切り替える
    // （`wip` のうちに済ませる。公開後はURLを動かせない）。
    // 同じスライド系の箱入り娘の隣に置く
    slug: '15-puzzle',
    icon: 'FifteenPuzzle',
    name: '15パズル',
    description:
      '空きマスに数字の板をすべらせて順に並べる古典のスライドパズル。3×3・4×4・5×5と今日の1面、自分の写真で絵合わせも。3×3は最短手数とヒントつき。',
    keywords: ['3×3', '4×4', '5×5', '今日の1面', '写真', '最短手数', 'ヒント'],
    genre: 'puzzle',
    stage: 'wip',
    updatedAt: '2026-11-24',
  },
  {
    // 迷路は特定の作品ではなく一般名の遊び。既存作品の面やキャラクターは使わず、
    // 迷路はその場で生成する（docs/features/game-meiro.md）。
    // **名称の J-PlatPat 確認（第9類・第41類）は `public` の前に運営者が済ませる**。
    // 冬休み（12/20〜1/7）の前に `public` にする予定。公開するPRでカードの絵も描く
    slug: 'meiro',
    icon: 'Path',
    name: '迷路',
    description:
      '指やマウスでなぞってゴールへ。ようじ5×5〜おにむず30×30の5段階と今日の1面。必ず解けて道は1本、A4に答えつきで印刷できます。',
    keywords: ['ようじ', 'かんたん', 'ふつう', 'むずかしい', 'おにむず', '今日の1面', '印刷', '4面まとめて'],
    genre: 'puzzle',
    stage: 'wip',
    updatedAt: '2026-11-25',
  },
  {
    // ジグソーパズルは18世紀からある一般名の遊びで、特定の作品の再現ではない。
    // 絵は自前の SVG（lib/jigsaw-art.ts）か遊ぶ人の写真だけ（docs/features/game-jigsaw.md）。
    // **名称の J-PlatPat 確認（第9類・第41類）は `public` の前に運営者が済ませる**（迷路・すごろくと同じ運用）。
    // **2027-01-04（仕事始め）までに `public`**。公開するPRで home のカード・GamePreview・GameIcon の BOARD も描く。
    // 写真の扱いをそろえた 15パズルの隣に置く
    slug: 'jigsaw',
    icon: 'Jigsaw',
    name: 'ジグソーパズル',
    description:
      '12〜150ピースを選んで組み立てるジグソーパズル。季節・どうぶつ・乗りもの・模様の絵と自分の写真（送信しません）、今日の1枚、ふちだけ表示、途中から再開つき。',
    keywords: ['12', '24', '48', '96', '150', '今日の1枚', '写真', 'ふち', '回転あり', '続きから'],
    genre: 'puzzle',
    stage: 'preview',
    updatedAt: '2026-12-06',
  },
  {
    // 六角形のマスに色タイルの山を置き、隣の同じ色が1つの山に寄って10枚で消えるスコアアタック
    // （docs/features/game-rokkaku-kasane.md）。仕組みだけを借り、製品名・アート・レベルは使わない。
    // **名称の J-PlatPat 確認（「六角タイル」「タイル重ね」。第9類・第28類・第41類）は運営者のタスク**で、
    // 済むまで `wip`。使えない区分があれば `wip` のうちに name と slug を変える（公開後はURLを動かせない）。
    // `public` にする PR で home のカード・GamePreview / GameIcon の絵を足す
    slug: 'rokkaku-kasane',
    icon: 'HexaStack',
    name: '六角タイル重ね',
    description:
      '六角形のマスに色タイルの山を置くと、隣の同じ色が集まり、10枚そろうと消えるパズル。連鎖で高得点。毎日の盤つき。',
    keywords: ['19マス', '10枚で消える', '連鎖', '毎日の盤'],
    genre: 'puzzle',
    stage: 'wip',
    updatedAt: '2026-12-17',
  },
  {
    // タングラムは19世紀から広まった七巧板で、型そのものは誰のものでもない。お題は自前
    // （lib/tangram-puzzles.ts。docs/features/game-tangram.md）。
    // **「タングラム」「TANGRAM」の J-PlatPat 確認（第9類・第28類・第41類）は `public` の前に運営者が済ませる**
    // （使えない区分なら表示名を「シルエットパズル（タングラム型）」にする）。
    // 2027-01-07（冬休みの終わり）までに `public` が理想。公開するPRでカードの絵とホームのカードを足す
    slug: 'tangram',
    icon: 'Tangram',
    name: 'タングラム',
    description:
      '7まいの板を回して・裏返して、影の形にぴったり並べる図形パズル。ようじ〜むずかしいの4段、今日の1問、お題と型紙をA4に印刷できます。',
    keywords: ['ようじ', 'かんたん', 'ふつう', 'むずかしい', '今日の1問', 'ヒント', '印刷', '型紙'],
    genre: 'puzzle',
    stage: 'wip',
    updatedAt: '2026-12-08',
  },
  {
    // 日本地図パズル（都道府県）。地図は国土地理院「地球地図日本」を自前の生成器
    // （scripts/gen-nihon-chizu.mjs）で簡略化したもの（docs/features/game-nihon-chizu-puzzle.md）。
    // **`public` の前に運営者が済ませること**：J-PlatPat で「日本地図パズル」（第9類・第28類・第41類）の確認、
    // 印刷物の配布（迷路の案 a / b）と子ども向けと広告の方針の確認。測量法の承認が要らない根拠は games/docs/DECISIONS.md。
    // 2027-01-07（冬休みの終わり）までに `public` が理想、だめなら 2027-03。公開するPRでカードの絵とホームのカードを足す
    slug: 'nihon-chizu',
    icon: 'NihonChizu',
    name: '日本地図パズル',
    description:
      '47都道府県のピースを地図にはめて覚えるパズル。地方ごとの7面と全国、どこ？クイズ、県庁所在地クイズ、今日の1問、A4の白地図の印刷つき。',
    keywords: ['47都道府県', '地方ごと', '全国', 'どこ？クイズ', '県庁所在地', '今日の1問', '白地図', '印刷'],
    genre: 'puzzle',
    stage: 'wip',
    updatedAt: '2026-12-10',
  },
  {
    slug: 'breakout',
    icon: 'Racquet',
    name: 'ブロック崩し',
    description: 'マウスやタッチで操作する定番アクション。面が進むごとに速くなります。',
    keywords: ['パドル', 'ブロック', '速く'],
    genre: 'action',
    stage: 'public',
    updatedAt: '2026-08-16',
  },
  {
    // ヘビゲームは1976年の Blockade 系に始まるジャンルの通称で、ルールにも
    // 「スネーク」という一般名称にも権利者はいない（特定機種の実装名やロゴは使わない）
    // （docs/features/game-snake.md の「権利フリー」）。
    // アーケード系をまとめて見せたいので、一覧ではブロック崩しの直後に置く
    slug: 'snake',
    icon: 'Snake',
    name: 'スネーク',
    description:
      '餌を食べるほど長くなるヘビを操作する定番アーケード。壁と自分の体をよけてハイスコアを狙います。スワイプと矢印キーに対応。',
    keywords: ['スワイプ', '矢印キー', '壁と自分の体'],
    genre: 'action',
    stage: 'public',
    updatedAt: '2026-08-18',
  },
  {
    // 「ヨット（Yacht）」はパブリックドメインの伝統的なダイスゲームの名称で、
    // ルールにも名称にも権利者はいない。同型のボードゲームの商品名（ヤッツィー）は
    // 他社の登録商標なので、名前・slug・見出しには使わない
    // （docs/features/game-yacht.md の「権利面」）。
    slug: 'yacht',
    icon: 'DiceFive',
    name: 'ヨット',
    description:
      '5個のサイコロを3回まで振って役を作る定番のダイスゲーム。フルハウスやストレートなど12の役を埋めて、合計点の高さを競います。CPU対戦は強さ2段階。',
    keywords: ['フルハウス', 'ストレート', '上段', 'ボーナス'],
    genre: 'board',
    stage: 'public',
    updatedAt: '2026-08-21',
  },
  {
    // 「ドミノ」は牌をつなぐ伝統的なテーブルゲームの一般名で、ドロー／ブロックも遊び方の一般名。
    // テスト環境で運営者が仕様書の「確かめること」を見るまで `wip`。
    // 公開は 2027-04-30 まで（docs/features/game-domino.md の状態行）
    slug: 'domino',
    icon: 'Domino',
    name: 'ドミノ',
    description:
      '0〜6の目の牌28枚を、場の両端の目に合わせてつないでいく世界の定番テーブルゲーム。ドローとブロックを選べ、CPU 1〜3人と100点先取で対戦。CPUは3段階。',
    keywords: ['ドロー', 'ブロック', 'ゾロ目', '手詰まり', '100点先取'],
    genre: 'board',
    stage: 'wip',
    updatedAt: '2026-12-30',
  },
  {
    slug: 'pinball',
    icon: 'Pinball',
    name: 'ピンボール',
    description: 'フリッパーで球を打ち返す定番のアクション。バンパーと的で点を稼ぎます。',
    // 打ち出しと打ち返しの手応えを実機で確かめてから公開する。
    // 仕様書（docs/features/game-pinball.md）の状態行に公開の条件を書いてある
    genre: 'action',
    stage: 'preview',
    updatedAt: '2026-08-16',
  },
  {
    // 落として同じもの同士を合体させるメカニクスはアイデアであって
    // 著作権の保護対象ではなく、同系のゲームが各ストアに多数ある。
    // ただし**「スイカゲーム」は Aladdin X 社の商品名（商標）**なので、
    // 名前・slug・見出し・説明のどこにも使わない。
    // **題材はボルダリングのホールド**で、種類名（ガバ・カチ・ピンチなど）は
    // クライミングの一般的な用語。**特定メーカーの商品ホールドの形はなぞらない**
    // （ホールドは造形物なので意匠の話になる。
    // docs/features/game-bouldering-merge.md の冒頭）。
    // **「ボルダリング」の商標確認は運営者のタスク**（J-PlatPat をこの環境から引けない）。
    // **公開の条件は仕様書の判定リスト**（1画面・60個で震えなし・1プレイ3〜10分・
    // 60fps）。満たしたら `preview` → `public` に上げる
    slug: 'bouldering-merge',
    icon: 'BoulderingMerge',
    name: 'ボルダリング合体パズル',
    description:
      '箱にクライミングのホールドを落として、同じホールドどうしをぶつけて大きく育てる物理パズル。カチからトップホールドまで11段階。当たり判定はホールドの形そのままです。',
    genre: 'puzzle',
    stage: 'wip',
    updatedAt: '2026-09-07',
  },
  {
    // **キーボードを必須とする初めてのゲーム**（docs/features/game-typing.md）。
    // 「タイピング練習」は行為そのものを指す一般名称と考えられるが、
    // **商標の確認は運営者のタスク**（この環境から J-PlatPat を引けない。
    // 色水ソート・二角取り・ボルダリングと同じ扱い）。
    // 既存タイトル（寿司打・e-typing 等）の名称・題材・演出は一切参照していない。
    // **公開の条件は仕様書の判定リスト**（表記ゆれの判定・語彙の品質・
    // Escでのリセット・タッチ端末の案内・記録の保存）。満たしたら `preview` → `public`。
    // `public` にするPRでは `home/index.html` のカードと `home/llms.txt` の行も足す
    slug: 'typing',
    icon: 'Keyboard',
    name: 'タイピング練習',
    description:
      'ひらがなのお題をローマ字で打つ60秒トレーニング。KPMと正確率を測ります。shi・si どちらの打ち方でも判定します。パソコンのキーボード向け。',
    genre: 'action',
    stage: 'wip',
    updatedAt: '2026-09-10',
  },
  {
    // 目かくしでまゆ・目・鼻・口を置いて顔を作る正月の遊び「福笑い」（docs/features/game-fukuwarai.md）。
    // 遊び方は江戸時代から続く伝統的な正月遊びで、顔の絵（5種）はすべて自前の SVG（lib/fukuwarai-faces.ts）。
    // **J-PlatPat の確認（第9類・第28類・第41類で「福笑い」「ふくわらい」）は運営者のタスク**で、
    // 済むまで `wip`（登録が見つかったら「顔あわせ」・slug `kao-awase` に変える。slug は公開後に動かせない）。
    // `preview` は確認が済み、テスト環境で 1366×768・390×844・320×568 とタッチ操作を確かめてから。
    // **2026-12-20 までに `public`**（`public` にする PR で home のカード・GamePreview・GameIcon の BOARD も描く）
    slug: 'fukuwarai',
    icon: 'Fukuwarai',
    name: '福笑い',
    description:
      '目かくしで、まゆ・目・鼻・口を置いて顔を作るお正月の遊び。めかくしをとると顔が現れて点数つき。家族で順番に遊べて、できた顔は画像で保存できます。',
    keywords: ['家族で順番に', '画像で保存', '今日のお題', 'かんたん', 'むずかしい'],
    genre: 'action',
    stage: 'wip',
    updatedAt: '2026-11-21',
  },
  {
    // 真ん中の1字で上下左右に二字熟語を作る、新聞・パズル誌で定番の漢字パズル（docs/features/game-jukugo-anaume.md）。
    // 遊びの形に権利は無く、熟語の表（lib/jukugo/words-v1.ts）・意味の1行は自前、字の表（lib/jukugo/kanji.ts）は告示から。
    // 「和同開珎」の呼び名は name・slug・keywords に使わない。
    // **J-PlatPat の確認（第9類・第28類・第41類で「熟語パズル」「漢字パズル」）は運営者のタスク**で、
    // 済むまで `wip`（slug は公開後に動かせないので、`wip` のうちに確定させる。福笑いと同じ運用）。
    // 年末年始（12/27〜1/4）に間に合えば年内に `public`（`public` にする PR で home のカード・GamePreview・GameIcon の BOARD も描く）
    slug: 'jukugo-puzzle',
    icon: 'JukugoCross',
    name: '熟語パズル',
    description:
      '真ん中の空きマスに漢字を1字入れて、上下左右の字とそれぞれ二字熟語を作る漢字パズル。きょうの1問は小学生・中学生・おとなの3段。4択か読みで答え、解くと読みと意味が出ます。',
    keywords: ['漢字パズル', '二字熟語', 'きょうの1問', '小学生', '中学生', 'おとな', '4択', '読み', '別解'],
    genre: 'puzzle',
    stage: 'wip',
    updatedAt: '2026-11-23',
  },
  {
    // 仕様: docs/features/game-mini-crossword.md。問題とカギはすべて自前で書いてデータで持つ
    // （lib/crossword-puzzles.ts・lib/crossword-words.ts。盤の整合は tests/crossword-puzzles.test.ts）。
    // 名前は一般名の「クロスワード」に「ミニ」を付けたもの。特定のアプリ名・海外紙の名前は使わない。
    // **J-PlatPat（第9類・第28類・第41類で「ミニクロスワード」）の確認は運営者のタスク**で、
    // 済むまで `wip`。そのあと運営者が問題のうち10問を解いて確かめたら `preview` → `public`。
    // `public` にする PR で `CROSSWORD_EPOCH`（lib/crossword.ts）を公開日に直し、
    // home のカード・GamePreview・GameIcon の BOARD を描く
    slug: 'mini-crossword',
    icon: 'Crossword',
    name: 'ミニ・クロスワード',
    description:
      'カギ（ヒント）を読んで5×5のマスをカタカナで埋める、毎日1問のクロスワード。PCはローマ字、スマホはかなキーボードで入力。ヒント3種・印刷つき。',
    keywords: ['5×5', '毎日1問', 'カタカナ', 'ローマ字', 'かなキーボード', 'ヒント', '印刷'],
    genre: 'puzzle',
    stage: 'wip',
    updatedAt: '2026-12-19',
  },
  {
    // 仕様: docs/features/game-nakama-wake.md。**問題を 90 日分（3段 × 90 = 270 問）そろえたら public**。
    // それまでは wip（日替わりが数日で尽きると、毎日来る客が離れる）
    slug: 'nakama-wake',
    icon: 'NakamaGrid',
    name: 'ことばのなかま分け',
    description:
      '16個のことばを、4つずつ4つのなかまに分ける日替わりのことばパズル。まちがいは4回まで。こども・ふつう・おとなの3段と、過去の問題で遊べるれんしゅう。',
    keywords: ['ことばパズル', '日替わり', 'なかま分け', 'こども', 'ふつう', 'おとな', 'れんしゅう', 'ひっかけ'],
    genre: 'puzzle',
    stage: 'wip',
    updatedAt: '2026-11-29',
  },
  {
    // 仕様: docs/features/game-shiritori.md。日本の一般名の遊びで、ことばの一覧（lib/shiritori-words.ts・4,000語超）は
    // すべて自前で書いた（案 A）。判定の順番・CPU の3段・ヒント・時計は lib/shiritori.ts の純関数。
    // **J-PlatPat（第9類・第28類・第41類で「しりとり」）の確認は運営者のタスク**で、済むまで `wip`
    // （登録があれば「ことばつなぎ」`kotoba-tsunagi` に変える）。
    // genre は `puzzle`（ことば系の `public` が3本を超えたら、別の PR で新しい見出しへ移す）。
    // 目標は 2027-03-15 までに `public`。そのPRで home のカード・GamePreview・GameIcon の BOARD を描く
    slug: 'shiritori',
    icon: 'Shiritori',
    name: 'しりとり',
    description:
      'CPU（よわい・ふつう・つよい）と対戦、または1台を回して2〜4人で遊べるしりとり。「ー」・小さい字・濁点のルールを選べ、テーマや文字数のしばり、「◯ではじまることば」のヒントつき。',
    keywords: ['CPU と対戦', 'みんなで', 'よわい', 'ふつう', 'つよい', 'ヒント', 'テーマしばり', '3文字しばり', '制限時間', '読み上げ'],
    genre: 'puzzle',
    stage: 'wip',
    updatedAt: '2026-12-22',
  },
  {
    // 仕様: docs/features/game-babanuki.md。「ババ抜き」「ジジ抜き」は遊びの一般名で、商標の確認は要らない（仕様書）。
    // ルールは lib/babanuki.ts の純関数。CPU の呼び名は大富豪・麻雀の SEAT_NAMES（3・5 人だけ seatNames で持つ）。
    // `preview` でテスト環境に出し、運営者が「CPU のくせが見分けられるか」「スマホ 1 画面に収まるか」を確かめて `public`。
    // 目標は 2027-03-15 までに `public`。そのPRで home のカード・GamePreview・GameIcon の BOARD を描く
    slug: 'babanuki',
    icon: 'Babanuki',
    name: 'ババ抜き',
    description:
      'CPU 3人と遊ぶババ抜き（ジジ抜きも・3〜5人）。引く札を持ち上げるとCPUの顔が変わることも。ジョーカーの置き場所も選べ、連勝と勝率を記録します。',
    keywords: ['ババ抜き', 'ジジ抜き', 'ジョーカー', 'トランプ', '捨て札の一覧', 'CPU の顔', '連勝'],
    genre: 'trump',
    stage: 'wip',
    updatedAt: '2026-12-29',
  },
];
/**
 * 公開中のゲームだけ。**一覧・「他のゲーム」・sitemap はすべてここを通す。**
 * `games` を直に filter しないこと（見落としが公開事故になる）
 */
export const publicGames = games.filter((g) => g.stage === 'public');

/**
 * 一覧（`/games/`）に出すジャンルごとの公開中のゲーム。並びは `GENRES` の順、
 * ジャンル内は registry の並び順のまま。**`publicGames` を通す**（`games` を直に filter しない）。
 * 公開中のゲームが1本も無いジャンルは出さない（空の見出しを置かない）。
 */
export function publicGamesByGenre(): { key: GameGenre; label: string; games: GameDef[] }[] {
  return GENRES.map(({ key, label }) => ({
    key,
    label,
    games: publicGames.filter((g) => g.genre === key),
  })).filter((section) => section.games.length > 0);
}

/**
 * `stage` から検索避けを決める規則。**`robotsFor` と分けてあるのは、
 * registry の中身に関係なく規則そのものをテストできるようにするため**
 * （いま全部 `public` なので、規則を registry 越しにしか見られないと
 * 「非公開なら noindex」の確認が書けない）。
 */
export function robotsForStage(stage: Stage): { index: false; follow: false } | undefined {
  return stage === 'public' ? undefined : { index: false, follow: false };
}

/**
 * ページの検索避け。公開前のものは `noindex` にする。
 *
 * 一覧にも sitemap にも出していなくても、URLは配られている。
 * 誰かが共有すれば拾われうるので、ページ側でも断っておく。
 * 各 `page.tsx` の `metadata` に `robots: robotsFor('<slug>')` を書く
 * （書き忘れは `tests/stage.test.ts` が落とす）。
 *
 * registry に無い slug は `undefined`（＝既定のまま）。ここで noindex にすると、
 * registry に載せない特設ページまで巻き込んで検索から消える
 */
export function robotsFor(slug: string): { index: false; follow: false } | undefined {
  const found = games.find((x) => x.slug === slug);
  return found ? robotsForStage(found.stage) : undefined;
}
