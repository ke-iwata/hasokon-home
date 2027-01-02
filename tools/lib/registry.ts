/**
 * ツールレジストリ
 * ここに追加すると、トップページの一覧と sitemap に自動反映される。
 */
export type ToolCategory = 'お金・社会保険' | '生活・健康' | '計算・変換' | '決める・選ぶ';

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

export interface ToolDef {
  /** URLパス（先頭・末尾スラッシュなし） */
  slug: string;
  /** ツール名（一覧・タイトルに使用） */
  name: string;
  /** 一覧カードと meta description に使う短い説明 */
  description: string;
  category: ToolCategory;
  /**
   * アイコン名。Phosphor Icons のコンポーネント名をそのまま書く。
   * 実際の描画は app/ToolIcon.tsx が名前から解決する。
   * 絵文字は端末ごとに絵柄も色も変わり、サイトの配色に馴染まないので使わない。
   */
  icon: string;
  /** 公開の段階。`public` 以外は一覧にも sitemap にも出さない */
  stage: Stage;
  /**
   * 内容を最後に更新した日（'YYYY-MM-DD'）。sitemap の lastmod に使う。
   * ビルド日時ではなく実際に中身を変えた日を入れること。
   * 毎ビルド現在時刻にすると全ページが「更新された」ことになり lastmod が信用されなくなる。
   */
  updatedAt: string;
  /**
   * 「次に使うもの」。並べた順にページ下部の関連ツールの先頭へ出す（slug のみ。3〜5本）。
   * 6本に満たないぶんは同カテゴリ → 他カテゴリの順で埋める（lib/related.ts）。
   * 公開前（wip / preview）のものも書いてよい。出すときに publicTools で落とすので、
   * 公開した日から自動で出る。仕様: docs/features/related-tools-topical.md
   */
  related?: string[];
}

// basePath込みのサイトURL。canonical・sitemap・JSON-LDはすべてここから作られる
export const SITE_URL = 'https://hasokon.com/tools';

/** サイト名。ヘッダー・ページタイトル・OGPに表示される */
export const SITE_NAME = '無料計算ツール集';

/** 著作権表記に使う名称。表示名とは別に権利の帰属先を明示するためのもの */
export const COPYRIGHT_HOLDER = 'hasokon tools';

/** 固定ページ（トップ・プライバシー・お問い合わせ）の最終更新日 */
export const SITE_UPDATED_AT = '2026-08-02';

/**
 * SNS共有時のサムネイル（OGP画像）。
 *
 * 仕様: docs/features/ogp-image.md（案B・全ページ共通の1枚）
 *
 * 実体は `public/ogp.png`。basePath（/tools）が付いて
 * https://hasokon.com/tools/ogp.png で配信される。
 * 画像は design/ogp/gen-ogp.mjs で生成しており、直接編集しない。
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

export const tools: ToolDef[] = [
  {
    slug: 'roulette',
    icon: 'Target',
    name: 'ルーレット',
    description:
      '項目を入れて回すだけ。ランチ・当番・順番決めに。当たった項目を除いて回せば順番決めにも使えます。',
    category: '決める・選ぶ',
    stage: 'public',
    updatedAt: '2026-08-16',
  },
  {
    slug: 'group',
    icon: 'UsersThree',
    name: 'グループ分け',
    description: '名前を入れるだけで班分け・チーム分けをランダムに作成。人数は自動で均等に振り分けます。',
    category: '決める・選ぶ',
    stage: 'public',
    updatedAt: '2026-11-06',
  },
  {
    // 仕様: docs/features/shiharai-kijitsu-toriteki.md
    slug: 'shiharai-kijitsu',
    // 事業者間の取引なので Handshake。ほかで使っていない
    icon: 'Handshake',
    name: '支払期日・遅延利息 計算機（取適法・フリーランス法の60日ルール）',
    description:
      '納品日（受領日）と「○日締め・翌月○日払い」から、取適法（旧下請法）・フリーランス法の支払期日（受領日から60日目）、その条件で最も遅く払われる日が60日を超えるか、遅れたときの遅延利息（年14.6%）を日付と金額で出します。',
    category: 'お金・社会保険',
    // テスト環境で仕様書の「確かめること」を通したら public（2026-12-20 まで）
    stage: 'wip',
    updatedAt: '2026-11-18',
  },
  {
    // 仕様: docs/features/amidakuji.md
    // 公開条件：テスト環境で 2〜30 人を通しで試し（スマホ幅 360px・30 人で名前と当たりが重ならない、
    // みんなの線を指で置ける）、wip → public（2027-01-08 の 3 学期始業ごろまで）。
    // public にする PR でカードの絵（ToolPreview / ToolArt）とホームのカードを足す
    slug: 'amidakuji',
    icon: 'Ladder',
    name: 'あみだくじ',
    description:
      '名前と当たりを入れるだけの公平なあみだくじ。結果は乱数で先に決めるので誰がどこに当たる確率も同じ。席替え・プレゼント交換に。最大30人。',
    category: '決める・選ぶ',
    stage: 'wip',
    related: ['roulette', 'group', 'bingo', 'dice'],
    updatedAt: '2026-12-22',
  },
  {
    // 仕様: docs/features/bingo-chusenki.md
    slug: 'bingo',
    icon: 'GridFour',
    name: 'ビンゴ抽選機・ビンゴカード',
    description:
      'ビンゴの番号を重複なく引いて大きく映せる抽選機。番号つきのカードをA4に4枚ずつ印刷でき、カード番号を入れると本当にビンゴかを確かめられます。',
    category: '決める・選ぶ',
    stage: 'wip',
    updatedAt: '2026-11-09',
  },
  {
    // 仕様: docs/features/mahjong-tensu-keisan.md（2026-12-20 までに public）
    slug: 'mahjong-tensu',
    icon: 'Calculator',
    name: '麻雀 点数計算（符計算・早見表）',
    description:
      '符と翻を選ぶだけで麻雀の点数が出る点数計算。面子・雀頭・待ちを選んで符を内訳つきで数え、子・親×ロン・ツモの早見表も印刷できます。',
    category: '計算・変換',
    stage: 'wip',
    updatedAt: '2026-11-22',
  },
  {
    slug: 'dice',
    icon: 'DiceFive',
    name: 'サイコロ',
    description: 'サイコロをブラウザで。1〜10個まで同時に振れて、合計も出ます。',
    category: '決める・選ぶ',
    stage: 'public',
    updatedAt: '2026-08-16',
  },
  {
    slug: 'kosodate-shienkin',
    icon: 'Baby',
    name: '子ども・子育て支援金 計算機',
    description:
      '「独身税」とも呼ばれる子ども・子育て支援金の給与天引き額を計算。2026〜2028年度対応。',
    category: 'お金・社会保険',
    stage: 'public',
    related: ['kokuho-hokenryo', 'yoikuhi-keisan', 'koko-jugyoryo', 'shussan-teate', 'ikuji-kyugyo-kyufu'],
    updatedAt: '2026-12-07',
  },
  {
    // 仕様: docs/features/jido-teate-keisan.md
    // 公開条件：テスト環境で「確認のチェックリスト」（375px で年表がカードの縦並び・横スクロールなし、
    // 下がる月と最初に減って振り込まれる月が2か月ずれる）を確かめたら wip → public（2027-01-31 まで。
    // 次の支給日 2027-02-10 の前）。public にする PR でカードの絵（ToolPreview / ToolArt）とホームのカードを足す
    slug: 'jido-teate',
    icon: 'UsersFour',
    name: '児童手当 計算機',
    description:
      '子どもの生年月日を並べると、児童手当の月額・次の支給月（偶数月）の振込額・年間の合計と、第3子以降の数え方（大学生の兄姉・確認書）を判定。上の子の卒業で第3子が外れて月3万円→1万円に下がる月を年表で示します。',
    category: 'お金・社会保険',
    stage: 'wip',
    related: ['kosodate-shienkin', 'yoikuhi-keisan', 'shussan-teate', 'shussan-yoteibi', 'nenrei-keisan'],
    updatedAt: '2026-12-07',
  },
  {
    slug: 'furusato-nozei',
    icon: 'Gift',
    name: 'ふるさと納税 控除額計算機',
    description:
      '自己負担2,000円で寄付できる上限額と、所得税・住民税それぞれからいくら控除されるかを内訳まで計算。住宅ローン控除との併用にも対応。',
    category: 'お金・社会保険',
    stage: 'public',
    related: [
      'nenmatsu-chosei',
      'kakutei-shinkoku-hantei',
      'iryohi-kojo',
      'tedori-keisan',
      'juminzei-hikazei',
    ],
    updatedAt: '2027-01-01',
  },
  {
    slug: 'nenmatsu-chosei',
    icon: 'HandCoins',
    name: '年末調整 還付金 計算機',
    description:
      '年末調整でいくら戻るかを計算。給与明細の源泉徴収税額を入れるだけで差額が出ます。令和8年分の基礎控除104万円・給与所得控除74万円への引き上げで、令和7年分よりいくら軽くなったかも表示します。',
    category: 'お金・社会保険',
    stage: 'public',
    related: [
      'furusato-nozei',
      'seimei-hokenryo-kojo',
      'kakutei-shinkoku-hantei',
      'iryohi-kojo',
      'nenshu-kabe',
    ],
    updatedAt: '2026-10-17',
  },
  {
    // 仕様: docs/features/gensen-choshuhyo-kenzan.md
    slug: 'gensen-choshuhyo',
    // 源泉徴収票＝紙の明細なので Receipt
    icon: 'Receipt',
    name: '源泉徴収票の見方と検算',
    description:
      '支払金額・給与所得控除後の金額・所得控除の額の合計額・源泉徴収税額を入れると、各欄の意味と計算が合っているかを表示。令和8年分の基礎控除104万円・給与所得控除74万円に対応。入力は送信しません。',
    category: 'お金・社会保険',
    // 運営者がテスト環境で検算ケースを画面でも確かめたら public（遅くとも 2026-12-20）。
    // `public` にする PR で home/index.html・home/404.html のカードと ToolArt.tsx・ToolPreview.tsx の絵を足す
    stage: 'public',
    updatedAt: '2026-11-08',
  },
  {
    // 仕様: docs/features/entaizei-entaikin-keisan.md
    slug: 'entaizei',
    // 納期限を過ぎた日の計算なので CalendarX
    icon: 'CalendarX',
    name: '延滞税・延滞金 計算機（国税／住民税・自動車税ほか地方税）',
    description:
      '本税・納期限・納付日から、延滞税（国税）・延滞金（地方税）の見込み額を計算。2027年1月からの割合 3.2%／9.5% と、国税2か月・地方税1か月の境目、年またぎ、端数処理（本税と延滞金の切り捨て）を自動で区切って内訳を出します。',
    category: 'お金・社会保険',
    // 公開は 2027-01-15 まで（仕様書の「いつ public にするか」。年明けに 2027 年の割合が効き始める）。
    // 間に合わなければ 2027-04（自動車税の納税通知の前）。
    // `public` にする PR で home/index.html・home/404.html のカードと ToolArt.tsx・ToolPreview.tsx の絵を足し、
    // jidosha-zei・juminzei-hikazei・kakutei-shinkoku-hantei・shokyaku-shisanzei の related に entaizei を足す
    stage: 'preview',
    updatedAt: '2026-12-14',
    related: ['jidosha-zei', 'kakutei-shinkoku-hantei', 'juminzei-hikazei', 'shokyaku-shisanzei'],
  },
  {
    // 仕様: docs/features/hotei-chosho-teishutsu-hantei.md
    slug: 'hotei-chosho',
    // 何種類もの調書の束なので Files（Receipt は源泉徴収票ほかで使用済み）
    icon: 'Files',
    name: '法定調書の提出 判定（e-Tax 30枚基準・源泉徴収票のみなし提出）',
    description:
      '2027年1月の提出（令和8年分）から、e-Tax 等の義務は種類ごとに前々年30枚以上に。給与支払報告書を出せば源泉徴収票は税務署に出したものとみなされます。種類ごとの枚数から、何を・何枚・紙か電子か・期限（2027年2月1日）を判定します。',
    category: 'お金・社会保険',
    // 公開は遅くとも 2027-01-15 まで（仕様書の「いつ public にするか」。期限 2027-02-01 の2週間前）。
    // 国税庁の手引（一次資料）で金額基準とみなし提出を照合し、lib/hotei-chosho.ts の
    // PRIMARY_SOURCE_CHECKED を true にするまで上げない（テストが落とす）。
    // `public` にする PR で home/index.html・home/404.html のカードと ToolArt.tsx・ToolPreview.tsx の絵を足す
    stage: 'preview',
    updatedAt: '2026-12-10',
    related: ['gensen-choshuhyo', 'gensen-hoshu', 'nenmatsu-chosei'],
  },
  {
    // 仕様: docs/features/seimei-hokenryo-kojo.md
    slug: 'seimei-hokenryo-kojo',
    // 保険の絵で Umbrella（傘＝備え）
    icon: 'Umbrella',
    name: '生命保険料控除 計算機',
    description:
      '控除証明書の支払額を新・旧契約×3区分で入れると、保険料控除申告書に書く生命保険料控除（所得税・住民税）を計算。令和8年分から始まる「23歳未満の扶養親族がいると一般の上限6万円」の特例と、新旧の有利な採り方を自動で当てはめます。',
    category: 'お金・社会保険',
    // 公開は遅くとも 2026-10-31 まで（仕様書の「公開条件」。保険料控除申告書を書く10月下旬〜11月に間に合わせる）。
    // `public` にする PR で home/index.html・home/404.html のカードと ToolArt.tsx・ToolPreview.tsx の絵を足す
    stage: 'public',
    updatedAt: '2026-10-12',
  },
  {
    // 仕様: docs/features/shukuhakuzei-keisan.md
    slug: 'shukuhakuzei',
    // 宿泊の絵で Bed
    icon: 'Bed',
    name: '宿泊税 計算機',
    description:
      '泊まる場所と1人1泊の料金を入れると宿泊税がいくらかを計算。東京都の2027年4月からの3%（13,000円未満は非課税）、沖縄県の2027年2月からの2%（上限2,000円）、京都市・大阪府に対応し、改正前との差も出します。',
    category: 'お金・社会保険',
    // 公開は遅くとも 2027-01-15 まで（仕様書の「公開条件」。沖縄の施行 2027-02-01 の2週間前）。
    // 東京 3% の端数処理・上限と沖縄の県＋市町村の内訳を確認するまで上げない
    // （lib/shukuhakuzei.ts の TOKYO_RATE_DETAILS_CONFIRMED / OKINAWA_SPLIT_CONFIRMED。テストが落とす）。
    // `public` にする PR で home/index.html・home/404.html のカードと ToolArt.tsx・ToolPreview.tsx の絵を足す
    stage: 'preview',
    updatedAt: '2026-10-19',
  },
  {
    slug: 'yukyu-fuyo',
    // 休みの島の絵で Island
    icon: 'Island',
    name: '有給休暇 付与日数 計算機',
    description:
      '入社日と週の勤務日数から、有給休暇の次の付与日と日数を計算。パート・アルバイトの比例付与、繰越を足した残り（最大40日）、2年の時効で消える日、年5日の取得義務の期限まで出します。',
    category: 'お金・社会保険',
    // 2026-11 中に preview、12-01 までに public（仕様書の「状態」。年末の取得調整が 11〜12 月に集中する）。
    // `public` にする PR で home/index.html・home/404.html のカードと ToolArt.tsx・ToolPreview.tsx の絵を足す
    stage: 'public',
    updatedAt: '2026-11-03',
  },
  {
    slug: 'yubin-ryokin',
    // 封筒の絵で Envelope
    icon: 'Envelope',
    name: '郵便料金 計算機',
    // 年賀状の日付や額は書かない（page.tsx の title・description は RATE_TABLES・NENGA_* から組み立てる）
    description:
      '封筒の大きさと重さから定形・定形外（規格内・規格外）を判定し、はがき・封書の郵便料金を計算。速達・書留・特定記録の加算、手持ちの古い切手（84円・63円など）にあと何円足すか、レターパックのほうが安いかも表示。',
    category: '生活・健康',
    // 2026-11-15 までに preview、11 月中に public（仕様書の「状態」。年賀状の受付開始 12-20 より前に Bing に拾わせる）。
    // `public` にする PR で home/index.html・home/404.html のカードと ToolArt.tsx・ToolPreview.tsx の絵を足す
    stage: 'public',
    updatedAt: '2026-12-26',
  },
  {
    slug: 'zaishoku-rorei-nenkin',
    icon: 'PiggyBank',
    name: '在職老齢年金 計算機',
    description:
      '働きながら年金をもらうと、いくら止まるかを計算。令和8年4月から基準額が月51万円→65万円に引き上げられました（「62万円」ではありません）。改正前との差額と、あといくら稼げるかも出ます。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-08-13',
  },
  {
    // 仕様: docs/features/aoiro-shinkoku-tokubetsu-kojo-r9.md
    slug: 'aoiro-shinkoku-kojo',
    // 個人事業の帳簿と申告。Briefcase は事業の絵として使える
    icon: 'Briefcase',
    name: '青色申告特別控除 判定（令和9年分から）',
    description:
      '2027年分から書面申告の青色申告特別控除は上限10万円に。e-Taxで65万円、優良な電子帳簿かデジタルシームレス保存で75万円、簡易簿記で前々年の収入1,000万円超は0円。帳簿と申告の方法から控除額・令和8年分との差・税額の目安を判定します。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-10-16',
  },
  {
    // 仕様: docs/features/genka-shokyaku-keisan.md
    slug: 'genka-shokyaku',
    // 買った物（パソコンがいちばん多い）を経費にする計算なので Laptop
    icon: 'Laptop',
    name: '減価償却 計算機（40万円未満の特例・一括償却）',
    description:
      '買った物の値段・買った日・青色か白色かから、全額経費・一括償却（3年）・少額減価償却資産の特例（2026年4月1日以後の取得は40万円未満、3月までは30万円未満）・通常の減価償却のどれが使えるかと、今年の経費・年ごとの償却表を出します。中古の耐用年数・事業割合・定率法にも対応。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-12-25',
  },
  {
    // 仕様: docs/features/kaji-anbun-keisan.md
    // 公開条件：通達 45-2 の改正の適用年分（lib/kaji-anbun.ts の KAISEI_TEKIYO_NENBUN）を一次資料で確かめ、
    // テスト環境で「確かめること」1〜3 を通したら、確定申告の受付（2027-02-16）の前、2027-02-05 までに public に。
    // public にする PR でホームのカードと ToolPreview・ToolArt の絵を足す
    slug: 'kaji-anbun',
    // 自宅兼事務所の按分なので HouseLine（家の間取り）
    icon: 'HouseLine',
    name: '家事按分 計算機（家賃・電気代・通信費）',
    description:
      '自宅兼事務所の家賃・電気代・通信費を、費目ごとに面積・時間・日数などの基準で按分し、経費にする額と事業主貸の額を計算。根拠のメモもコピーできます。50% 以下でも明らかに区分できれば経費にできる（所得税基本通達 45-2）ことも。',
    category: 'お金・社会保険',
    stage: 'wip',
    updatedAt: '2026-12-17',
    related: ['genka-shokyaku', 'aoiro-shinkoku-kojo', 'kakutei-shinkoku-hantei', 'tsubo-heibei'],
  },
  {
    // 仕様: docs/features/inshi-zei-keisan.md
    // 公開条件：テスト環境で境目（5万円・10万円・100万円・2027-04-01）を確かめたら public に
    // （2026-12 第3週の令和9年度税制改正大綱までに本番へ）。public にする PR でホームのカードと ToolPreview・ToolArt の絵を足す
    slug: 'inshi-zei',
    // 文書に貼る収入印紙なので Stamp
    icon: 'Stamp',
    name: '収入印紙（印紙税）計算機',
    description:
      '領収書・不動産の売買契約書・工事の請負契約書・請負契約書に貼る印紙の額を、金額・作成日・通数から計算。2027年3月31日で切れる軽減措置を作成日で出し分け、税抜で判定できる書き方・電子契約は不要なこと・貼り忘れの過怠税まで答えます。',
    category: 'お金・社会保険',
    stage: 'wip',
    updatedAt: '2026-11-11',
  },
  {
    // 仕様: docs/features/shokyaku-shisanzei.md
    slug: 'shokyaku-shisanzei',
    // 事業で持っている物（資産）にかかる税なので Package
    icon: 'Package',
    name: '償却資産税 計算機（免税点180万円対応）',
    description:
      '事業用の資産の取得価額・取得年月・耐用年数から、1月1日時点の評価額・課税標準・税額（1.4%）を計算。令和9年度から免税点が150万円→180万円に上がる改正の前後で「かかる／かからない」を並べ、40万円未満の特例で経費にした資産の申告と申告期限も出します。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-12-25',
  },
  {
    // 仕様: docs/features/kotei-shisanzei-keisan.md
    // 公開条件：テスト環境で運営者が課税明細書の数字と突き合わせ、改正地方税法（例年3月末公布）で
    // 令和9〜11年度の負担調整の下限率を確かめたら public に（2027-04-01 までに本番へ）。
    // public にする PR でホームのカードと ToolPreview・ToolArt の絵を足す
    slug: 'kotei-shisanzei',
    // 土地・家屋の所有者に届く税なので House
    icon: 'House',
    name: '固定資産税・都市計画税 計算機（土地・家屋）',
    description:
      '課税明細書の評価額・前年度の課税標準額・地積・床面積から、土地（住宅用地の1/6・1/3、負担調整）と家屋（新築住宅の1/2減額）を分けて今年度の固定資産税・都市計画税を検算。令和9年度の評価替えで「評価額は下がったのに税額が上がった」理由も数字で出します。',
    category: 'お金・社会保険',
    stage: 'wip',
    updatedAt: '2026-12-30',
    related: ['shokyaku-shisanzei', 'jutaku-loan-kojo', 'sozokuzei-keisan', 'entaizei'],
  },
  {
    // 仕様: docs/features/kyuyo-nenkin-kojo-280man.md
    slug: 'kyuyo-nenkin-kojo',
    // 控除の合計に天井（280万円）がかかる絵で ArrowLineUp
    icon: 'ArrowLineUp',
    name: '給与と年金の控除 280万円上限 計算機',
    description:
      '2027年分から、給与所得控除と公的年金等控除の合計が280万円を超えると年金の控除が削られます。給与と年金の年額を入れると、削られる控除・増える所得税と住民税の目安・上限にかかり始める給与を出します。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-10-11',
  },
  {
    // 仕様: docs/features/nenkin-gensen-12gatsu-seisan.md・nenkin-gensen-1-3gatsu-seisango.md（1〜3月向け）
    slug: 'nenkin-gensen',
    // 12月の精算で取りすぎた分が戻る絵で ArrowCounterClockwise
    icon: 'ArrowCounterClockwise',
    name: '年金の源泉徴収税額 計算機',
    description:
      '2027年2月15日の年金から引かれる所得税を1回あたりで計算。214万円未満（65歳未満164万円未満）なら天引きなし。2月の振込額が12月より減る理由、令和8年分の源泉徴収票の「源泉徴収税額」が12月の精算後の1年分であることの確かめ方、確定申告が要る場合も。',
    category: 'お金・社会保険',
    // 公開は遅くとも 2026-12-01 まで（仕様書の「公開条件」。12月の支払通知書が届く前）。
    // `public` にする PR で home/index.html・home/404.html のカードと ToolArt.tsx・ToolPreview.tsx の絵を足す
    stage: 'public',
    updatedAt: '2027-01-01',
  },
  {
    // 仕様: docs/features/nenkin-seikatsusha-shien-kyufukin.md
    slug: 'nenkin-shien-kyufukin',
    // HandCoins は年末調整、Coins は iDeCo、PiggyBank・Wallet・MoneyWavy も使用済み。
    // 年金に上乗せされる硬貨の絵で CoinVertical
    icon: 'CoinVertical',
    name: '年金生活者支援給付金 対象判定・月額 計算機',
    description:
      '2026年10月分から所得基準が826,500円に上がった年金生活者支援給付金を判定。生年月日・前年の年金収入・保険料の納付済／免除の月数を入れると、対象か・補足的給付か・月いくら（満額5,620円）かを日本年金機構の式どおりに出します。障害・遺族にも対応。',
    category: 'お金・社会保険',
    // 公開は遅くとも 2026-11-15 まで（仕様書の「公開条件」。12 月の初回支給の前）。
    // `public` にする PR で home/index.html・home/404.html のカードと ToolArt.tsx の絵を足す
    stage: 'public',
    updatedAt: '2026-10-05',
  },
  {
    slug: 'hoshu-kyugen-tokurei',
    icon: 'TrendDown',
    name: '報酬急減の特例改定 判定・保険料計算機',
    description:
      '療養・育児・介護のための時短や残業の抑制で給料が下がったら、2027年1月から翌月に標準報酬月額を下げられる特例に当たるかを判定。保険料が月いくら・何か月早く下がるかと、引き換えに減る年金・傷病手当金・出産手当金（3歳未満の子は養育特例で年金を守れる）を出します。',
    category: 'お金・社会保険',
    stage: 'wip',
    updatedAt: '2026-11-13',
  },
  {
    slug: 'kosei-nenkin-jogen',
    icon: 'TrendUp',
    name: '厚生年金 上限引き上げ 計算機',
    description:
      '2027年9月から厚生年金の標準報酬月額の上限が65万→68万→71万→75万円と3段階で上がります。月給を入れると、いつの給与から保険料が月いくら増えるか（最大9,150円）と、将来の年金がいくら増えるかの目安が出ます。',
    category: 'お金・社会保険',
    stage: 'preview',
    updatedAt: '2026-09-29',
  },
  {
    slug: 'ideco',
    icon: 'Coins',
    name: 'iDeCo 拠出限度額・節税額 計算機',
    description:
      '2026年12月の改正でiDeCoの上限は会社員なら月6.2万円になりました。ただし「6.2万円 − 事業主掛金」があなたの上限です。勤め先の事業主掛金を入れて、上限と年間の節税額、70歳までの累計を計算します。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-12-05',
  },
  {
    slug: 'koko-jugyoryo',
    icon: 'GraduationCap',
    name: '高校授業料 実質負担 計算機',
    description:
      '「高校無償化」でも結局いくら払うのかを計算。2026年4月に所得制限が撤廃され私立は年45万7,200円まで支援されますが、超過分と対象外の入学金・制服・教材は残ります。公立と比べた3年間の総額が出ます。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-08-14',
  },
  {
    // 仕様: docs/features/shugaku-shien-hantei.md（公開の期日 2027-02-15）
    // 公開条件：テスト環境で仕様書の「確かめること」を見る → JASSO・文科省の令和9年度の資料で定数を照合し
    // lib/shugaku-shien.ts の PRIMARY_SOURCE_CHECKED を true にする（false の間は public にできない。テストが落とす）→ public。
    // public にする PR で home/index.html・home/404.html のカードと ToolPreview.tsx・ToolArt.tsx の絵を足す
    slug: 'shugaku-shien',
    // 大学生（学生）なので Student（GraduationCap は高校授業料で使用済み）
    icon: 'Student',
    name: '大学無償化（修学支援新制度）判定',
    description:
      '住民税の課税証明書の「課税標準額」「調整控除額」から支給額算定基準額を出し、第I〜第IV区分・多子世帯のどれに当たるか、授業料・入学金の減免と給付型奨学金の月額、4年間の合計を判定。上の子が扶養を外れて多子世帯でなくなる半期も表で示します。',
    category: 'お金・社会保険',
    stage: 'wip',
    related: ['juminzei-hikazei', 'juminzei-keisan', 'koko-jugyoryo', 'jido-teate'],
    updatedAt: '2027-01-01',
  },
  {
    slug: 'yoikuhi-keisan',
    icon: 'HandHeart',
    name: '養育費 計算ツール',
    description:
      '裁判所の標準算定方式で養育費の月額の目安と算定表のレンジを計算。2026年4月施行の改正民法で新設された法定養育費（子1人あたり月2万円）と、先取特権の上限（子1人あたり月8万円）にも対応しています。',
    category: 'お金・社会保険',
    stage: 'public',
    related: [
      'konin-hiyo-keisan',
      'kosodate-shienkin',
      'koko-jugyoryo',
      'tedori-keisan',
      'nenshu-kabe',
    ],
    updatedAt: '2026-12-16',
  },
  {
    // 仕様: docs/features/konin-hiyo-keisan.md。テスト環境で算定表の升目との突き合わせを
    // 確かめたら wip → public（2027-01-31 まで）。public にする PR でカードの絵
    // （ToolPreview / ToolArt）と home/index.html・404.html のカードを足す
    slug: 'konin-hiyo-keisan',
    // HandHeart は養育費。別居中の2つの世帯の生活費なので「家」の絵
    icon: 'HouseSimple',
    name: '婚姻費用 計算ツール',
    description:
      '別居中の配偶者に払う・もらう生活費（婚姻費用）の月額の目安を、裁判所の標準算定方式（表10〜19）で計算。算定表の欄、子が双方に分かれて住む場合、離婚後の養育費との比較まで出ます。',
    category: 'お金・社会保険',
    stage: 'wip',
    related: ['yoikuhi-keisan', 'tedori-keisan', 'juminzei-hikazei'],
    updatedAt: '2026-12-16',
  },
  {
    slug: 'tabako-zei-neage',
    icon: 'Cigarette',
    name: 'たばこ値上げ早見表・負担額計算',
    description:
      'たばこ税は2027年4月から毎年4月に1本0.5円ずつ、3回に分けて上がります（1箱20本で1回あたり税込11円）。銘柄の価格を入れると2029年4月までの想定価格が分かり、1日の本数から月間・年間の負担額と増える分、買わなくなった場合に浮く額まで計算できます。加熱式たばこは2026年10月から紙巻と同じ課税です。',
    category: 'お金・社会保険',
    stage: 'public',
    related: ['shuzei-kaisei', 'boei-tokubetsu-shotokuzei', 'shohizei-keisan'],
    updatedAt: '2026-10-02',
  },
  {
    // 2027年4月の「飲食料品1%」は閣議決定済みで法案は未成立。
    // 公開（`public`）への昇格は google-index-recovery.md の解除判断後。
    // 仕様: docs/features/shohizei-keisan-shokuryohin-1percent.md
    slug: 'shohizei-keisan',
    // Receipt はインボイス納税額・医療費控除・割り勘が使っている。
    // 同じ一覧でインボイスと並ぶと見分けがつかないので買い物かごにした
    icon: 'ShoppingCart',
    name: '消費税 計算機・軽減税率チェッカー',
    description:
      '税込・税抜をどちらの向きにも計算し、10%／8%／1%を横並びで比べられます。「これは8%か10%か」を約50項目の一覧から引ける軽減税率チェッカーと、2027年4月からの食料品1%（予定）でいくら安くなるかの計算つき。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-10-19',
  },
  {
    slug: 'shuzei-kaisei',
    icon: 'BeerStein',
    name: '酒税改正 早見表・負担額計算',
    description:
      '2026年10月1日にビール系飲料の酒税が1klあたり155,000円に一本化されました。ビールは350mlで9.10円の減税、発泡酒・第三のビールは7.26円、チューハイ等は7.00円の増税。週に飲む本数を入れると、種類ごとに1本あたり・年間でいくら変わったかが分かります。',
    category: 'お金・社会保険',
    stage: 'public',
    related: ['boei-tokubetsu-shotokuzei', 'nenshu-kabe', 'tedori-keisan', 'tabako-zei-neage'],
    updatedAt: '2026-10-15',
  },
  {
    slug: 'nenshu-kabe',
    icon: 'Wall',
    name: '年収の壁 計算機',
    description:
      '119万・130万・178万…あなたに関係する「年収の壁」と影響を判定。2026年10月の106万円の壁撤廃（週20時間の壁）と保険料調整制度に対応。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-10-12',
  },
  {
    // 仕様: docs/features/juminzei-hikazei-hantei.md
    slug: 'juminzei-hikazei',
    // 6月に届く住民税の通知書。EnvelopeOpen はほかで使っていない
    icon: 'EnvelopeOpen',
    name: '住民税 非課税 判定',
    description:
      '令和9年度（2026年の収入）から単身・給与だけの線は119万円に。給与・年金・扶養人数・級地から、住民税が均等割も所得割もかからないか・所得割だけかからないか・かかるかを判定。扶養1人・年金155万円・世帯全員の「非課税世帯」も。',
    category: 'お金・社会保険',
    stage: 'public',
    related: ['nenkin-shien-kyufukin', 'nenshu-kabe', 'furusato-nozei', 'kogaku-ryoyohi'],
    updatedAt: '2026-10-17',
  },
  {
    // 仕様: docs/features/juminzei-keisan.md（2027-02-10 までに本番へ。確定申告の前に）
    // `public` にする PR で home/index.html・home/404.html のカードと ToolArt.tsx・ToolPreview.tsx の絵を足す
    slug: 'juminzei-keisan',
    // 住民税を課す市区町村。City はほかで使っていない
    icon: 'City',
    name: '住民税 計算機（令和8年度・令和9年度）',
    description:
      '給与・年金・副業の収入と控除から、住民税の所得割と均等割を決定通知書の欄と同じ内訳で計算。令和8年度と令和9年度を並べて差と理由を出し、6月からの月々の額、所得税0円でも住民税がかかる帯、ふるさと納税（ワンストップ）・住宅ローン控除・指定都市にも対応。',
    category: 'お金・社会保険',
    stage: 'preview',
    related: ['juminzei-hikazei', 'furusato-nozei', 'tedori-keisan', 'iryohi-kojo', 'kakutei-shinkoku-hantei'],
    updatedAt: '2026-12-18',
  },
  {
    slug: 'jutaku-loan-kojo',
    icon: 'House',
    name: '住宅ローン控除 計算機',
    description:
      '令和8年度税制改正で2030年末入居まで5年延長された住宅ローン控除を計算。入居年・住宅の種類・省エネ区分・子育て世帯かどうかから借入限度額と控除期間を出し、「控除額」と「実際に戻る額（所得税＋住民税）」を分けて表示します。改正前との比較と早見表つき。',
    category: 'お金・社会保険',
    stage: 'wip',
    updatedAt: '2026-09-24',
  },
  {
    // 仕様: docs/features/loan-hensai-simulation.md
    slug: 'loan-hensai',
    icon: 'CurrencyJpy',
    name: 'ローン返済シミュレーション',
    description:
      '借入額・返済期間・金利から毎月の返済額・総返済額・利息の合計・年末残高を計算。元利均等と元金均等の比較、ボーナス払い、繰上返済（期間短縮／返済額軽減）、変動金利の5年ルール・125%ルールで金利が上がったときの返済額と払いきれない利息まで出します。',
    category: 'お金・社会保険',
    // テスト環境で運営者が仕様書「テスト」の表の8ケースを確かめたら `public`。
    // `public` にする PR で home/index.html・home/404.html のカードと ToolArt.tsx・ToolPreview.tsx の絵を足す
    stage: 'public',
    updatedAt: '2026-10-12',
  },
  {
    slug: 'invoice-nozeigaku',
    icon: 'Receipt',
    name: 'インボイス 納税額 比較計算機',
    description:
      '2割特例が終わったあと、3割特例・簡易課税・本則課税のどれが一番安いかを1画面で比較。簡易課税の届出期限（原則と、2割特例からの移行の特則）と業種別みなし仕入率の早見表つき。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-10-05',
  },
  {
    // 2027年1月開始の新税。公開期限は2026年11月（源泉切替の検索が立つ前）。
    // `public` に上げるPRで home/index.html のカードを足す。仕様の「公開条件」参照。
    // 仕様: docs/features/boei-tokubetsu-shotokuzei.md
    slug: 'boei-tokubetsu-shotokuzei',
    icon: 'Shield',
    name: '防衛特別所得税 計算機・早見表',
    description:
      '2027年1月から始まる防衛特別所得税（所得税額の1%）を年収から計算。復興特別所得税が2.1%→1.1%に下がるので2027年の手取りは変わらないことを金額で示し、改正で新たに生じる2038年以降の負担（終期の定めなし）と年収別の早見表を出します。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-09-27',
  },
  {
    slug: 'tedori-keisan',
    icon: 'Wallet',
    name: '手取り計算機',
    description:
      '年収（額面）から手取りを計算。月あたりの手取りと、健康保険・厚生年金・雇用保険・所得税・住民税の内訳が出ます。2026年（令和8年分）の基礎控除引上げで手取りがいくら増えるかを併記し、年収100万〜1,000万円の早見表つき。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-12-31',
  },
  {
    // 仕様: docs/features/komuin-bonus-keisan.md。2027-05-31 までに public（間に合えば 2027-01 中）
    slug: 'komuin-bonus',
    // 職員証なので IdentificationBadge。ほかで使っていない
    icon: 'IdentificationBadge',
    name: '公務員のボーナス（期末手当・勤勉手当）計算機',
    description:
      '俸給月額・扶養手当・地域手当・役職段階別加算・在職期間から、公務員の期末手当と勤勉手当を別々に計算。2026年人事院勧告（年4.70月）を受けた改正給与法の月数（12月期2.375月）に対応し、地方公務員は条例の月数に差し替えられます。共済の掛金・源泉所得税を引いた手取りと、改正前との差額まで。',
    category: 'お金・社会保険',
    stage: 'wip',
    updatedAt: '2026-12-05',
    related: ['shoyo-tedori', 'tedori-keisan', 'nenmatsu-chosei', 'furusato-nozei'],
  },
  {
    // 仕様: docs/features/shoyo-tedori-keisan.md。冬賞与の前（遅くとも2026-11-20）に public にする
    slug: 'shoyo-tedori',
    icon: 'MoneyWavy',
    name: '賞与（ボーナス）手取り計算機',
    description:
      '賞与（ボーナス）の手取りを計算。前月の給与と扶養の数から「賞与に対する源泉徴収税額の算出率の表」で所得税の率を引き、健康保険・厚生年金・雇用保険・子ども・子育て支援金の内訳と、住民税が引かれない理由まで出します。賞与 手取り・ボーナス 手取り・賞与 所得税 率の早見表つき。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-09-27',
  },
  {
    slug: 'hatarakizon',
    icon: 'Scales',
    name: '社会保険 損得計算機',
    description:
      '社会保険に加入すると手取りがいくら減り、いくら稼げば取り戻せるかを計算。働き損ゾーンと損益分岐点、増える厚生年金まで金額で出します。2026年10月の賃金要件撤廃と保険料調整制度（本人負担25〜48%）に対応。',
    category: 'お金・社会保険',
    stage: 'public',
    related: ['nenshu-kabe', 'tedori-keisan', 'shoyo-tedori', 'juminzei-hikazei'],
    updatedAt: '2026-10-19',
  },
  {
    slug: 'shitsugyo-hoken',
    icon: 'Briefcase',
    name: '失業保険（基本手当）計算機',
    description:
      '退職したら失業保険がいくら・いつからもらえるかを計算。令和8年8月1日改定の日額（上限7,450〜9,110円）に対応し、基本手当日額・所定給付日数・総額に加えて、待期7日と給付制限を踏まえた支給開始日まで出します。自己都合の給付制限は2ヶ月ではなく原則1ヶ月です。65歳以上の高年齢求職者給付金（一時金）にも対応。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-11-22',
  },
  {
    slug: 'ikuji-kyugyo-kyufu',
    icon: 'BabyCarriage',
    name: '育児休業給付金 計算機',
    description:
      '育休でいくらもらえるかを支給単位期間ごとの推移で計算。出生後休業支援給付（+13%）を足した最初の28日の80%から、67%・50%への段差までを出します。令和8年8月1日改定の上限額（賃金日額16,540円）に対応。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-09-10',
  },
  {
    slug: 'taishokukin-tedori',
    icon: 'Suitcase',
    name: '退職金の税金・手取り計算機',
    description:
      '退職金にかかる所得税・住民税と手取りを計算。退職所得控除の式を「40万円 × 12年」の形で見せます。2026年からiDeCo一時金を先に受け取った場合の重複排除が5年→10年に延びた「10年ルール」に対応し、一時金が当時の控除額に満たないときの重複期間の短縮まで織り込みます。',
    category: 'お金・社会保険',
    // 公開の判断は docs/features/google-index-recovery.md の運営者確認のあと。
    // `public` にする PR で home/index.html・home/404.html・home/llms.txt も一緒に足す
    stage: 'public',
    updatedAt: '2026-10-19',
  },
  {
    slug: 'shobyo-teate',
    icon: 'FirstAidKit',
    name: '傷病手当金 計算機',
    description: '病気やケガで休職したときにもらえる傷病手当金の日額・総額を計算。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-10-18',
  },
  {
    slug: 'shussan-yoteibi',
    icon: 'CalendarPlus',
    name: '出産予定日・妊娠週数 計算機',
    description:
      '最終月経開始日から出産予定日と「今日は妊娠何週何日」を計算。産前休業を請求できる日（予定日の6週間前・多胎14週間前）と産後休業が明ける日まで日付で出し、出産手当金の計算にそのまま引き継げます。',
    category: '生活・健康',
    // 公開の判断は docs/features/google-index-recovery.md の解除判断のあと。
    // `public` にする PR で home/index.html・home/404.html・home/llms.txt も一緒に足す
    stage: 'wip',
    updatedAt: '2026-09-19',
  },
  {
    slug: 'shussan-teate',
    icon: 'CalendarHeart',
    name: '出産手当金・出産育児一時金 計算機',
    description:
      '産休中にもらえる出産手当金と出産育児一時金を、出産予定日と月給から計算。産前42日（多胎98日）・産後56日の支給期間と、予定日より遅れた分の上乗せまで日付で出します。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-09-18',
  },
  {
    // 仕様: docs/features/kokunen-ikuji-menjo.md
    slug: 'kokunen-ikuji-menjo',
    // Baby・BabyCarriage は出産予定日・育休給付が使っている。免除の届出（印）から Stamp にした
    icon: 'Stamp',
    name: '国民年金 産前産後・育児期間の保険料免除 計算機',
    description:
      '2026年10月から、自営業・フリーランスなど国民年金第1号被保険者の親は、子が1歳になるまでの保険料が所得に関係なく免除されます。子の生年月日（予定日）と実母・実父を選ぶと、産前産後免除と育児免除の月と免除額を出します。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-11-04',
  },
  {
    // 仕様: docs/features/kokunen-zenno-keisan.md
    slug: 'kokunen-zenno',
    // 「先にまとめて払う」の絵で FastForward。ほかで使っていない
    icon: 'FastForward',
    name: '国民年金保険料の前納 計算機',
    description:
      '国民年金保険料を毎月払い・早割・6か月／1年／2年前納で払ったときの合計と割引額を、口座振替・現金・クレジット別に比較。申出の期限、途中で就職・60歳到達したときの還付の見込み、2年前納の社会保険料控除を全額その年に入れるか按分するかの税の差まで出します。',
    category: 'お金・社会保険',
    // 公開は 2027-02-10 までに（2年前納の申出の2月末に2週間以上残す）。令和9年度の前納額表
    // （例年1月下旬）を PUBLISHED_ZENNO に足してから。`public` にする PR で
    // home/index.html・home/404.html のカードと ToolPreview.tsx・ToolArt.tsx の絵を足す
    stage: 'preview',
    updatedAt: '2026-12-25',
    related: ['kokunen-ikuji-menjo', 'taishokugo-kenko-hoken', 'kakutei-shinkoku-hantei', 'tedori-keisan'],
  },
  {
    // 仕様: docs/features/ikuji-jitan-kyufu.md
    slug: 'ikuji-jitan-kyufu',
    // Baby・BabyCarriage は出産予定日・育休給付、Timer・ClockCountdown は別ツールが使っている。
    // 「短い勤務時間」の絵で ClockAfternoon
    icon: 'ClockAfternoon',
    name: '育児時短就業給付金 計算機',
    description:
      '2歳未満の子のために時短勤務をすると、時短中の月給の10%が雇用保険から支給されます。時短前と時短後の月給を入れると、90%超での逓減・支給限度額（484,121円）まで厚労省の式どおりに月の支給額を出し、子が2歳になるまでの支給対象月と合計の目安を計算します。',
    category: 'お金・社会保険',
    // 公開は 2027-01-15 までに（仕様書の「公開条件」）。`public` にする PR で
    // home/index.html・home/404.html のカードと ToolArt.tsx の絵を足す
    stage: 'public',
    updatedAt: '2026-09-30',
  },
  {
    // 仕様: docs/features/zoyozei-keisan.md
    slug: 'zoyozei-keisan',
    // Gift はふるさと納税、HandCoins は年末調整、HandHeart は養育費が使っている。「手渡す」の絵で HandArrowDown
    icon: 'HandArrowDown',
    name: '贈与税 計算機・生前贈与加算チェッカー',
    description:
      '2027年1月1日以後の相続から、相続税に足し戻す生前贈与の期間が3年から段階的に7年へ延びます。贈与日と相続開始日（想定）を入れると、その贈与が加算されるか・延長4年分（100万円の枠）に当たるかを判定。暦年課税の贈与税（一般・特例税率）と相続時精算課税の税額も計算します。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-09-27',
  },
  {
    // 仕様: docs/features/sozokuzei-keisan.md
    slug: 'sozokuzei-keisan',
    // 相続人の構成（家系図）から数えるツールなので TreeStructure。ほかで使っていない
    icon: 'TreeStructure',
    name: '相続税 計算機',
    description:
      '遺産額と相続人の構成から、基礎控除（3,000万円＋600万円×法定相続人）・相続税の総額・1人ずつの納付額を計算。養子の数の上限、放棄した人、死亡保険金の非課税枠、配偶者の税額軽減、2割加算、未成年者控除まで。加算する生前贈与の額も入れられます（判定は贈与税の計算機）。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-10-16',
  },
  {
    // 仕様: docs/features/jutaku-shutoku-shikin-hikazei.md
    slug: 'jutaku-shutoku-shikin',
    // House は住宅ローン控除、HandArrowDown は贈与税が使っている。同じ住宅購入層で並ぶので、別の家の絵 HouseLine
    icon: 'HouseLine',
    name: '住宅取得等資金の贈与税 非課税 判定・計算機',
    description:
      '父母・祖父母からの住宅資金の贈与は、省エネ等住宅なら1,000万円、それ以外は500万円まで贈与税が非課税です。令和9年度税制改正大綱どおりに改正法が成立すれば2029年12月31日までの贈与に延長され、子育て世帯等は最大1,500万円に。住宅の種類・性能・床面積・所得・贈与額から、使えるか・いくら非課税か・残りの贈与税（暦年課税と相続時精算課税）・申告の期限を出します。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-12-22',
  },
  {
    // 仕様: docs/features/mochu-kibiki-hayami.md
    slug: 'mochu-kibiki',
    // 弔事のページなので蓮の花（FlowerLotus）。ほかで使っていない
    icon: 'FlowerLotus',
    name: '喪中・忌引き・法要 早見',
    // 年賀状の日付は書かない（page.tsx の title・description は NENGA_SCHEDULES から組み立てる）
    description:
      '亡くなった方の続柄と命日から、何親等か・喪中はがきを出す範囲と時期・寒中見舞いの期間・忌引きの日数（国家公務員の基準）・初七日や四十九日、一周忌・三回忌の日付と直前の土日を一度に表示。',
    category: '生活・健康',
    // 2026-11-15 に public（喪中はがきの検索の山の前。docs/features/kokai-tool-seikaku-2026-11-15.md の E）
    stage: 'public',
    updatedAt: '2026-11-15',
  },
  {
    // 仕様: docs/features/sozoku-toki-kigen.md
    slug: 'sozoku-toki-kigen',
    // 期限（残り日数）のツールなので砂時計。Hourglass はほかで使っていない
    icon: 'HourglassMedium',
    // 「過料」は判定するように読めるので名前に入れない（仕様書「ページ構成」）
    name: '相続登記の期限チェッカー',
    description:
      '相続登記は2024年4月から義務になり、それより前の相続も2027年3月31日が期限です。死亡日と不動産を相続したことを知った日を入れると、相続登記の期限と残り日数、遺産分割後の期限を日付で出します。相続放棄（3か月）・準確定申告（4か月）・相続税申告（10か月）の期限も同じ画面で。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-11-04',
  },
  {
    // 仕様: docs/features/jusho-henko-toki-kigen.md
    slug: 'jusho-henko-toki',
    // 引っ越しの日から数えるツールなので Truck。ほかで使っていない
    icon: 'Truck',
    // 「過料」は判定するように読めるので名前に入れない（相続登記と同じ）
    name: '住所変更登記の期限チェッカー',
    description:
      '不動産の住所・氏名の変更登記は2026年4月から義務になり、変わった日から2年以内、それより前の変更は2028年3月31日が期限です。引っ越し・改姓の日を入れると、期限と残り日数を日付で出します。未登記の変更が2回あるときは早いほうの期限を、登録免許税（1個1,000円）の目安も。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-11-04',
  },
  {
    // 仕様: docs/features/menkyo-koshin-kikan.md
    // テスト環境で仕様書「確かめること」を通してから public（2026-12-15 までに本番へ）。
    // public にする PR で home/index.html・home/404.html のカードと ToolPreview / ToolArt の絵を足す
    slug: 'menkyo-koshin',
    // ハンドルなので SteeringWheel。Car は速度違反・自動車税・通勤手当で使用中
    icon: 'SteeringWheel',
    name: '運転免許の更新期間 計算機',
    description:
      '生年月日と免許証の有効期限から、更新できる期間（誕生日の1か月前〜）、土日祝・年末年始（12/29〜1/3は1/4まで）で延びる最終日、70歳以上の高齢者講習・75歳以上の認知機能検査を受けられる期間、次の有効期限、失効したときの6か月の期限を道路交通法の条文どおりに日付で出します。',
    category: '生活・健康',
    stage: 'wip',
    updatedAt: '2026-11-14',
  },
  {
    // 仕様: docs/features/mynumber-card-yuko-kigen.md
    slug: 'mynumber-kigen',
    // カードの期限なので IdentificationCard。ほかで使っていない
    icon: 'IdentificationCard',
    // 「マイナ」の略称を商品名のように使わない（仕様書「公開条件」）
    name: 'マイナンバーカード・電子証明書の有効期限チェッカー',
    description:
      '生年月日とカード表面の有効期限を入れると、カード本体（10回目の誕生日）と電子証明書（5回目の誕生日）の期限、更新できる日、通知書が届く目安を日付で出します。期限切れのときはマイナ保険証の3か月の猶予がいつまでかも。',
    category: '生活・健康',
    stage: 'public',
    updatedAt: '2026-10-03',
  },
  {
    // 仕様: docs/features/kakutei-shinkoku-hitsuyo-hantei.md
    slug: 'kakutei-shinkoku-hantei',
    // 申告書なので ClipboardText。Receipt は医療費控除・年末調整などで使用中
    icon: 'ClipboardText',
    name: '確定申告が必要か 判定（令和8年分）',
    description:
      '給与・年金・副業・控除の状況を選ぶと、所得税の確定申告が「必要」「不要」「不要だが申告すれば戻る（還付申告）」のどれかと、所得税は不要でも住民税の申告が要るかを分けて答えます。申告の期限と還付申告を出せる期間、次に使う計算機も出します。',
    category: 'お金・社会保険',
    // テスト環境で運営者が仕様書の11ケースを確認したら public（遅くとも 2026-12-25）
    stage: 'public',
    updatedAt: '2026-10-11',
    related: ['kabu-sonshitsu-kurikoshi', 'haito-kazei', 'iryohi-kojo'],
  },
  {
    // 仕様: docs/features/haito-kazei-hoshiki-hikaku.md
    slug: 'haito-kazei',
    // 3方式を並べて比べるので ChartBar。ほかで使っていない
    icon: 'ChartBar',
    name: '配当金の課税方式 比較（総合課税・申告分離・申告不要／令和8年分）',
    description:
      '上場株式等の配当とほかの所得から、総合課税・申告分離課税・申告不要の3つの方式ごとに所得税・住民税と、源泉徴収された20.315%から戻る額（追加で払う額）を並べます。配当控除、令和8年分の基礎控除の段差（合計所得489万円・655万円）、住民税の非課税判定・扶養への影響も警告します。',
    category: 'お金・社会保険',
    // 2027-01-31 までに public（令和8年分の確定申告 2027-02-16〜03-15 の前。仕様書の状態行）
    stage: 'wip',
    updatedAt: '2026-12-05',
    related: ['kakutei-shinkoku-hantei', 'kabu-sonshitsu-kurikoshi', 'juminzei-hikazei', 'kogaku-ryoyohi', 'furusato-nozei'],
  },
  {
    // 仕様: docs/features/kabu-sonshitsu-kurikoshi.md
    slug: 'kabu-sonshitsu-kurikoshi',
    // 値下がりの損を扱うので ChartLineDown。ほかで使っていない（TrendDown は使用中）
    icon: 'ChartLineDown',
    name: '株・投資信託の損失 繰越控除 計算機（損益通算／令和8年分）',
    description:
      '証券口座ごとの譲渡損益と配当、過去3年の繰越損失から、確定申告で戻る所得税（15.315%）・住民税（5%）と、来年へ繰り越す損失を「何年分の申告まで使えるか」つきで出します。複数の証券会社にまたがる損益通算、扶養・国民健康保険への影響の警告も。',
    category: 'お金・社会保険',
    // 2027-01-31 までに public（令和8年分の確定申告 2027-02-16〜03-15 の前。仕様書の状態行）
    stage: 'preview',
    updatedAt: '2026-12-16',
    related: ['haito-kazei', 'kakutei-shinkoku-hantei', 'iryohi-kojo', 'ideco'],
  },
  {
    // 仕様: docs/features/angoshisan-zeikin-keisan.md
    slug: 'angoshisan-zeikin',
    // 暗号資産の通貨記号の CurrencyBtc。ほかで使っていない
    icon: 'CurrencyBtc',
    name: '暗号資産（仮想通貨）の税金 計算機（令和8年分）',
    description:
      '給与・年金に暗号資産の利益を足すと、所得税・復興特別所得税・住民税がいくら増えるかを内訳で計算。取引から総平均法・移動平均法で取得価額を出し、20万円以下でも住民税の申告が要るかを判定。2028年分からの見込みの20.315%分離課税とも並べます。登録・送信なし。',
    category: 'お金・社会保険',
    // 1月中にテスト環境で計算例を突き合わせ、2027-02-10 までに public（令和8年分の確定申告 2027-02-16〜03-15 の前。仕様書の状態行）。
    // public にする PR で home/index.html・home/404.html のカード、ToolPreview.tsx・ToolArt.tsx の絵を足す
    stage: 'preview',
    updatedAt: '2026-12-24',
    related: ['shotokuzei-keisan', 'kakutei-shinkoku-hantei', 'kabu-sonshitsu-kurikoshi', 'furusato-nozei'],
  },
  {
    // 仕様: docs/features/shusseki-teishi-keisan.md
    slug: 'shusseki-teishi',
    // 熱が下がった日から数えるツールなので Thermometer。ほかで使っていない
    icon: 'Thermometer',
    name: '出席停止期間 計算機（インフルエンザ・新型コロナほか）',
    description:
      '発症日と解熱日を入れると、学校保健安全法施行規則19条の「発症後5日・解熱後2日（幼児3日）」から、学校・保育園に行ける最も早い日を0日目からのカレンダーで出します。新型コロナ・はしか・おたふくかぜ・プール熱も。',
    category: '生活・健康',
    stage: 'public',
    updatedAt: '2026-10-08',
  },
  {
    // 仕様: docs/features/kodomo-nisa.md
    slug: 'kodomo-nisa',
    // 育てる積立なので Plant。Baby / BabyCarriage は出産系で使用中
    icon: 'Plant',
    name: 'こどもNISA シミュレーター',
    description:
      '2027年1月に始まる0〜17歳のつみたて投資枠（年60万円・上限600万円）。子の生年月日と毎月の積立額から、600万円に届く月・12歳以降に払い出せる年・大人のNISAへ移る日を日付で出します。利回りによる評価額は出しません。',
    category: 'お金・社会保険',
    // public の前に運営者が J-PlatPat で「こどもNISA」の商標を確認する（仕様書「公開条件」）
    stage: 'preview',
    updatedAt: '2026-10-06',
  },
  {
    // 仕様: docs/features/otc-ruijiyaku-tokubetsu-futan.md
    slug: 'otc-ruijiyaku',
    // Hospital は高額療養費、FirstAidKit は医療費控除が使っている。
    // 同じ「お金・社会保険」の一覧で並ぶので、薬そのものを表す Pill にした
    icon: 'Pill',
    name: 'OTC類似薬「特別の料金」自己負担 計算機',
    description:
      '2027年3月から、市販薬と同じ成分の処方薬は薬剤料の4分の1が保険外の「特別の料金」になります。薬剤料の点数と負担割合を入れると、窓口で払う額が今までといくら変わるかを出します。18歳の年度末まで・湿布や保湿剤（2029年3月まで）など「かからない」場合は金額より先に判定します。',
    category: 'お金・社会保険',
    stage: 'wip',
    updatedAt: '2026-09-19',
  },
  {
    slug: 'kogaku-ryoyohi',
    icon: 'Hospital',
    name: '高額療養費 自己負担限度額 計算機',
    description:
      '医療費が高額になったとき、1か月の自己負担がいくらまでで済むかを計算。2026年8月の改正後の限度額と、新設された年間上限（8月〜翌年7月）に対応。改正前の額と並べて表示します。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-12-22',
  },
  {
    slug: 'iryohi-kojo',
    icon: 'Receipt',
    name: '医療費控除・セルフメディケーション税制 計算機',
    description:
      '1年間に払った医療費から、控除額と実際に戻る額（所得税の還付＋翌年の住民税の軽減）を計算。セルフメディケーション税制と並べて、どちらが得かも判定します。医療費が10万円以下でも控除できる場合に対応。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-12-31',
  },
  {
    slug: 'saitei-chingin',
    icon: 'CurrencyJpy',
    name: '最低賃金 早見表・チェッカー',
    description:
      '都道府県を選ぶと、いまの最低賃金と2026年（令和8年度）改定後の額・引上げ幅・発効日（10月1日〜12月2日）が分かります。自分の時給が下回っていないかの判定と、時給×労働時間からの月収・年収換算、年収の壁までの余裕も表示します。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-10-24',
  },
  {
    slug: 'zangyodai-keisan',
    icon: 'ClockCountdown',
    name: '残業代（割増賃金）計算機',
    description:
      '月給と今月の残業時間から、法定どおりの残業代を計算。1時間あたりの賃金の出しかた（除外できる手当）・月60時間超の5割増・深夜・法定休日の内訳まで出します。時給換算が最低賃金を下回っていないかも同じ画面で判定。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-10-06',
  },
  {
    slug: 'tsukin-teate-hikazei',
    icon: 'Car',
    name: '通勤手当 非課税限度額チェッカー',
    description:
      '片道の通勤距離と支給額から、通勤手当のうち非課税になる額と課税される額を計算。2026年4月改正の65km以上の新区分と、勤務先・駅周辺の駐車場代（月5,000円まで）の加算に対応。定期代との併用・150,000円の上限も。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-10-17',
  },
  {
    // 仕様: docs/features/taishokugo-kenko-hoken-hikaku.md
    // 2026-11-30 までに preview、12-15 までに public（仕様書の状態の行）。
    // public にする PR で home/index.html・home/404.html のカードと ToolPreview / ToolArt の絵を足す
    slug: 'taishokugo-kenko-hoken',
    icon: 'Stethoscope',
    name: '退職後の健康保険 比較（任意継続・国保・扶養）',
    description:
      '退職日と前年の所得から、任意継続・国民健康保険・家族の扶養の保険料を退職翌月から24か月の月ごとに比較。令和8年度の子ども・子育て支援金分、任意継続の上限32万円、会社都合の退職で国保が下がる軽減（給与所得30/100）に対応し、2年目の4月に国保へ乗り換えると得になるかまで出します。',
    category: 'お金・社会保険',
    stage: 'public',
    related: ['kokuho-hokenryo', 'shitsugyo-hoken', 'kosodate-shienkin'],
    updatedAt: '2026-11-04',
  },
  {
    // 仕様: docs/features/kokuho-hokenryo-keisan.md
    // 2027-02-26 までに preview を経て public（確定申告の山と3月末の退職者に間に合わせる）。
    // 令和9年度の23区の料率が出たら lib/kokuho.ts の KOKUHO_TABLES に表を足す（未公表でも令和8年度の表で公開する）。
    // public にする PR で home/index.html・home/404.html のカードと ToolPreview / ToolArt の絵を足す
    slug: 'kokuho-hokenryo',
    icon: 'FirstAidKit',
    name: '国民健康保険料 計算機（令和8年度・令和9年度）',
    description:
      '世帯の加入者ごとの年齢と前年の所得から、国保料の年額と月々の額を計算。医療・後期・介護・子ども・子育て支援納付金分の4区分の内訳、7/5/2割軽減の判定理由、未就学児・18歳未満の軽減、非自発的失業者の軽減、限度額まで出します。東京23区の料率が既定で、他の市区町村は料率を入れ替えて使えます。',
    category: 'お金・社会保険',
    stage: 'preview',
    related: ['taishokugo-kenko-hoken', 'kosodate-shienkin', 'juminzei-hikazei', 'kokunen-ikuji-menjo'],
    updatedAt: '2026-12-23',
  },
  {
    // 仕様: docs/features/shokuji-hojo-hikazei.md
    slug: 'shokuji-hojo-hikazei',
    icon: 'ForkKnife',
    name: '食事補助の非課税 判定',
    description:
      '会社の弁当・社員食堂・食事券の1か月分から、所得税が非課税かを判定。本人が半分以上を負担・会社負担が月7,500円（税抜き、令和8年4月から）以下の2条件を確かめ、課税なら給与に足す額とあと何円で非課税かを出します。8%と10%の混在・夜食代650円にも対応。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-10-18',
  },
  {
    slug: 'jitensha-hansokukin',
    icon: 'Bicycle',
    name: '自転車の反則金（青切符）早見表・チェッカー',
    description:
      '2026年4月から自転車も青切符の対象に。イヤホン・傘さし・歩道通行など日常の行為を選ぶと、該当する違反名・反則金・青切符か赤切符かが分かります。警察庁の公式一覧にもとづく全65項目の早見表つき。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-08-16',
  },
  {
    // 仕様: docs/features/sokudo-ihan-hansokukin.md
    slug: 'sokudo-ihan-hansokukin',
    icon: 'Car',
    name: '速度違反の反則金・点数 早見表（生活道路30km/h対応）',
    description:
      '2026年9月1日から中央線の無い一般道路の法定速度は30km/h。道路の種類と出した速度を入れると、制限速度・何km/h超過か・反則金（または赤切符）・違反点数がわかります。普通車・大型車・二輪・原付に対応。',
    category: 'お金・社会保険',
    stage: 'public',
    updatedAt: '2026-10-17',
  },
  {
    // 仕様: docs/features/jidosha-zei-keisan.md
    // 公開条件：テスト環境で運営者が「1.5L・2019年10月以後・1.2t の年額」「2012年4月登録の 2.0L の重課の年度」
    // 「軽の13年超」を確認したら public（2026-12-15 までに。EV の欄は大綱の公表後に書き足す）
    slug: 'jidosha-zei',
    icon: 'Car',
    name: '自動車の税金 計算機（令和8年度改正対応）',
    description:
      '排気量・初度登録の年月・車両重量から、毎年5月の自動車税（種別割）と車検の重量税、13年超の重課が何年度から始まるかを計算。環境性能割の廃止・エコカー減税の基準引上げ・EV/PHEVの2028年5月からの新しい負担にも対応。',
    category: 'お金・社会保険',
    stage: 'preview',
    updatedAt: '2026-11-04',
  },
  {
    slug: 'bosai-bichiku-keisan',
    icon: 'Package',
    name: '防災備蓄 計算ツール',
    description:
      '家族の人数を入れるだけで、水・食料・カセットボンベ・簡易トイレの必要量が出ます。3日分と7日分を切り替えでき、乳幼児のミルク・おむつ、ペットのフードにも対応。そのまま印刷できる買い物チェックリストつき。',
    category: '生活・健康',
    stage: 'public',
    updatedAt: '2026-11-06',
  },
  {
    // 仕様: docs/features/ryori-keiryo-kansan.md
    // 公開条件：テスト環境で仕様書の「確かめること」を通したら public（2026-12-15 まで。
    // クリスマスのお菓子・おせちの前）。public にする PR でホームのカードと ToolPreview・ToolArt の絵を足す
    slug: 'ryori-keiryo',
    icon: 'CookingPot',
    name: '料理の計量 換算（大さじ・小さじ・カップ ⇔ グラム）',
    description:
      '食材を選ぶと大さじ・小さじ・カップ・合・mL・gを相互に換算。「大さじ1と小さじ1と1/2」の量れる形、人数の変更、海外レシピのUSカップ（約237mL）・oz・lb・バター1本・°Fにも対応。重さは国の重量目安表に合わせています。入力は送信しません。',
    category: '生活・健康',
    stage: 'public',
    updatedAt: '2026-12-03',
    related: ['tanka-hikaku', 'warikan', 'interval-timer', 'tsubo-heibei'],
  },
  {
    slug: 'interval-timer',
    icon: 'Timer',
    name: 'インターバルタイマー',
    description:
      'トレーニング用のインターバルタイマー。タバタ式・HIITのプリセット付きで、運動・休憩・セット数を自由に設定。ビープ音で切り替えを知らせます。',
    category: '生活・健康',
    stage: 'public',
    updatedAt: '2026-11-06',
  },
  {
    // 仕様: docs/features/bmi-tekisei-taiju.md
    // 公開条件：テスト環境で係数表と判定の境目（帯の 375px・360px の見え方も）を確かめたら public に
    // （2027-01 第2週までに本番へ）。public にする PR でホームのカードと ToolPreview・ToolArt の絵を足す
    slug: 'bmi',
    icon: 'PersonSimple',
    name: 'BMI・適正体重 計算機',
    description:
      '身長と体重から BMI と日本肥満学会の判定、標準体重（BMI 22）と普通体重に入る体重の幅を計算。年齢を入れると食事摂取基準（2025年版）の年代別の目標 BMI で見直し、5〜17歳は学校健診の肥満度で判定します。',
    category: '生活・健康',
    stage: 'wip',
    updatedAt: '2026-11-10',
    related: ['kiso-taisha', 'sleep-cycle', 'interval-timer', 'nenrei-keisan'],
  },
  {
    // 仕様: docs/features/kiso-taisha-calorie.md
    // 2027-01-08 までに public（bmi と同じリリースで）。public にする PR で
    // home/index.html・home/404.html のカードと ToolArt.tsx・ToolPreview.tsx の絵を足す
    slug: 'kiso-taisha',
    icon: 'Heartbeat',
    name: '基礎代謝・1日の必要カロリー 計算機',
    description:
      '性別・年齢・身長・体重から基礎代謝量を食事摂取基準（2025年版）の方法と国立健康・栄養研究所の式の2通りで計算し、身体活動レベル（低い・ふつう・高い）を掛けた1日の推定エネルギー必要量を表示。目標体重までの1日の目安は、基礎代謝を下回らない範囲だけ出します。',
    category: '生活・健康',
    stage: 'wip',
    updatedAt: '2026-12-08',
    related: ['bmi', 'ryori-keiryo', 'sleep-cycle'],
  },
  {
    // 仕様: docs/features/shohi-calorie-mets.md
    // 2027-01-15 までに public（bmi・kiso-taisha と同じか次のリリースで）。public にする PR で
    // home/index.html・home/404.html のカードと ToolArt.tsx・ToolPreview.tsx の絵を足す
    slug: 'shohi-calorie',
    // 走る人の絵で PersonSimpleRun
    icon: 'PersonSimpleRun',
    name: '消費カロリー 計算機（運動・家事・通勤）',
    description:
      '体重と活動・時間から消費カロリーを計算。改訂第2版『身体活動のメッツ表』（2024年版）の主な60活動から選び、運動・家事・通勤を1日分まとめて合計します。週のメッツ・時を身体活動・運動ガイド2023の目安と比べ、安静時を引いた正味も表示。',
    category: '生活・健康',
    stage: 'wip',
    updatedAt: '2026-12-27',
    related: ['kiso-taisha', 'bmi', 'interval-timer', 'sleep-cycle'],
  },
  {
    slug: 'hinode-hinoiri',
    // 地平線から昇る太陽の絵で SunHorizon
    icon: 'SunHorizon',
    name: '日の出・日の入り 計算機',
    // 年は書かない（page.tsx の title・description は HATSUHINODE_YEAR から組み立てる）
    description:
      '都道府県庁所在地（47地点）か緯度・経度と日付から、日の出・南中・日の入り・昼の長さ・方位を分単位で計算。1か月の表、冬至・初日の出・夏至のボタン、初日の出の時刻を47都道府県で早い順に並べた一覧も。位置情報は使いません。',
    category: '生活・健康',
    // 2026-12-12 までに本番へ（仕様書の「状態」。初日の出・冬至の検索は12月第2週から立つ）。
    // テスト環境で仕様書の「確かめること」を通してから、`public` にする PR で
    // home/index.html・home/404.html のカードと ToolArt.tsx・ToolPreview.tsx の絵を足す
    stage: 'wip',
    updatedAt: '2026-11-14',
  },
  {
    // 仕様: docs/features/eho-setsubun.md
    slug: 'eho',
    // 方角を合わせるツールなので Compass。ほかで使っていない
    icon: 'Compass',
    name: '恵方 計算機（恵方巻の方角と節分の日）',
    // 年は書かない（title・description は app/eho/copy.ts でビルド日から組み立てる）
    description:
      '西暦を選ぶと、その年の恵方（恵方巻を食べる方角）を十干から出し、方位角と方位磁石で合わせる角度（都道府県別）、節分の日付を表示。スマホでは方位センサーで今の向きと恵方のずれを矢印で示します。',
    category: '生活・健康',
    related: ['nenrei-keisan', 'shichigosan', 'yakudoshi', 'hinode-hinoiri'],
    // 2027-01-20 までに本番へ（仕様書の「公開の期日」）。テスト環境で iOS／Android の実機を
    // 方位磁石アプリと並べて ±5° に収まるかを確かめてから、`public` にする PR で
    // home/index.html・home/404.html のカードと ToolArt.tsx・ToolPreview.tsx の絵を足す
    stage: 'wip',
    updatedAt: '2026-12-27',
  },
  {
    slug: 'sleep-cycle',
    icon: 'MoonStars',
    name: '睡眠サイクル計算機',
    description:
      '起床時刻から逆算して、スッキリ起きられる就寝時刻を90分サイクルで提案。仮眠・昼寝の時間も計算。',
    category: '生活・健康',
    stage: 'public',
    updatedAt: '2026-08-13',
  },
  {
    slug: 'aircon-denkidai',
    icon: 'Snowflake',
    name: 'エアコン電気代 計算機',
    // 仕様: docs/features/aircon-denkidai-fuyu-hojo.md
    // 2027-05-01 の後の再リリースで、説明文から「電気代の補助」を外す（暖房の語は残す）
    description:
      'エアコンの消費電力と使用時間から、冷房・暖房の1日・1ヶ月の電気代を計算。2026年12月〜2027年2月使用分の電気代の補助（電気・ガス料金支援）の値引き後の額と、検針票の使用量からの値引き額も。',
    category: '生活・健康',
    stage: 'public',
    updatedAt: '2026-11-13',
  },
  {
    // 仕様: docs/features/kaden-denkidai-keisan.md
    // 公開条件：プリセットの typical の値を取扱説明書で確かめ（lib/kaden-denkidai.ts の TODO）、
    // テスト環境で「確認のチェックリスト」と 320px 幅を確かめたら wip → public（2027-01-15 まで）。
    // public にする PR でカードの絵（ToolPreview / ToolArt）とホームのカードを足す
    slug: 'kaden-denkidai',
    icon: 'Plug',
    name: '家電の電気代 計算機',
    description:
      '消費電力（W）×時間、または年間消費電力量（kWh/年）から、家電の1回・1日・1か月・1年の電気代を計算。こたつ・ドライヤー・冷蔵庫などのプリセットで何台でも足して、月の合計と内訳、2026年12月〜2027年2月使用分の電気代の補助を引いた額も。',
    category: '生活・健康',
    stage: 'wip',
    updatedAt: '2026-12-06',
    related: ['aircon-denkidai', 'danbohi-hikaku', 'gasoline-dai'],
  },
  {
    // 仕様: docs/features/gasoline-dai-keisan.md
    // 公開条件：テスト環境で運営者が割り勘・毎月の額と単価の日付を確かめたら preview → public（2026-12-02 までに）。
    // public にする PR で FUEL_PRICES を最新の週の値に更新し、カードの絵（ToolPreview / ToolArt）とホームのカードを足す
    slug: 'gasoline-dai',
    icon: 'GasPump',
    name: 'ガソリン代 計算機',
    description:
      '距離と燃費から、1回のドライブのガソリン代と割り勘の1人分（運転者を除く切り替えつき）、毎月・1年の燃料費を計算。単価は資源エネルギー庁の全国平均（日付つき）。',
    category: '生活・健康',
    stage: 'wip',
    updatedAt: '2026-11-04',
  },
  {
    // 仕様: docs/features/danbohi-hikaku.md
    // 公開条件：テスト環境で「計算の約束」1〜9 と 1366×768・390×844 を確かめたら wip → public（2026-12-08 までに本番）。
    // public にする PR で灯油の値（gasoline-dai.ts の kerosene18L・KEROSENE_BY_PREF）を最新の週に更新し、
    // カードの絵（ToolPreview / ToolArt）とホームのカードを足す。2027-03-01 の後に支援の言い回しのため再リリース
    slug: 'danbohi-hikaku',
    icon: 'Fire',
    name: '暖房費 比較 計算機',
    description:
      'エアコン・石油ファンヒーター・ガスファンヒーター（都市ガス／LPガス）・電気ストーブ・こたつの1時間・1日・1か月の暖房費を、カタログの値と自分の単価で並べて比較。灯油は都道府県の店頭価格（日付つき）、電気・都市ガスは2026年12月〜2027年2月使用分の値引きを使用月で反映。',
    category: '生活・健康',
    stage: 'wip',
    updatedAt: '2026-11-17',
  },
  {
    slug: 'warikan',
    icon: 'Receipt',
    name: '割り勘計算機',
    description: '飲み会の合計金額と人数から一人あたりの支払額を計算。傾斜配分にも対応。',
    category: '生活・健康',
    stage: 'public',
    updatedAt: '2026-11-06',
  },
  {
    // 仕様: docs/features/hensachi-keisan.md
    slug: 'hensachi',
    icon: 'Exam',
    name: '偏差値 計算機（点数を貼り付けて全員分も）',
    description:
      '点数・平均点・標準偏差から偏差値と上位何%（正規分布の目安）、目標の偏差値から必要な点数を計算。クラスや部活の点数を貼り付ければ、平均・母標準偏差・全員の偏差値と順位を一度に。点数は端末の外に送りません。',
    category: '計算・変換',
    // テスト環境で仕様書の「確かめること」を通したら public（2027-01-10 まで）
    stage: 'wip',
    updatedAt: '2026-11-17',
  },
  {
    slug: 'waribiki-percent',
    icon: 'Percent',
    name: '割引・パーセント計算',
    description:
      '「30%オフはいくら？」「割引率は何%？」を、税込／税抜と端数の丸め方（切り捨て・四捨五入・切り上げ）を選んで計算。二重割引（30%オフからさらに20%オフ）や、〇%オフ早見表つき。',
    category: '計算・変換',
    stage: 'public',
    updatedAt: '2026-11-06',
  },
  {
    slug: 'nenrei-keisan',
    icon: 'CalendarDots',
    name: '年齢計算・西暦和暦変換',
    description:
      '生年月日から満年齢と満何歳何ヶ月を計算。年齢早見表・「◯歳は何年生まれ」の逆引き、西暦⇔和暦（明治〜令和）の変換、誕生日までの日数・干支・学年の目安つき。',
    category: '計算・変換',
    stage: 'public',
    related: ['shichigosan', 'yakudoshi', 'nissu-keisan', 'mynumber-kigen'],
    updatedAt: '2027-01-01',
  },
  {
    // 仕様: docs/features/petto-nenrei-keisan.md
    // 公開条件：テスト環境で運営者が「換算表どおりの値が出るか（1・2・10・17 歳）」
    // 「節目の日付が分かりやすいか」を確かめたら wip → public（2027-02-28 まで。2/22 猫の日の前）。
    // public にする PR でカードの絵（ToolPreview / ToolArt）とホームのカードを足す
    slug: 'petto-nenrei',
    icon: 'PawPrint',
    name: '犬・猫の年齢 人間換算',
    description:
      '犬・猫の年齢が人間の何歳にあたるかを、環境省の換算表で計算。小型・中型犬／大型犬／猫を選んで誕生日か年齢を入れるだけ。年の途中・1歳未満も補い、人間換算で還暦などを迎える日も出します。',
    category: '生活・健康',
    stage: 'wip',
    related: ['nenrei-keisan', 'yakudoshi', 'bosai-bichiku-keisan'],
    updatedAt: '2026-12-28',
  },
  {
    slug: 'shichigosan',
    icon: 'Baby',
    name: '七五三はいつ？早見表・計算',
    description:
      '子どもの生年月日から、3歳・5歳・7歳の七五三の年を数え年・満年齢の両方で計算。11月15日の曜日と、早生まれの子が同じ学年と揃える年も表示。今年の早見表つき。',
    category: '計算・変換',
    stage: 'public',
    related: ['nenrei-keisan', 'yakudoshi', 'shussan-teate', 'kosodate-shienkin'],
    updatedAt: '2026-12-31',
  },
  {
    slug: 'yakudoshi',
    icon: 'Shield',
    name: '厄年・長寿祝い 早見表',
    description:
      '生年月日から前厄・本厄・後厄の年を数え年で一生分計算。還暦・古希・喜寿・米寿など長寿祝いの年も数え年・満年齢の両方で表示。男女別の厄年早見表つき。',
    category: '計算・変換',
    stage: 'public',
    updatedAt: '2026-10-07',
  },
  {
    slug: 'renkyu-keisan',
    icon: 'CalendarStar',
    name: '連休計算機',
    description:
      '使える有給の日数を入れると、土日・祝日・会社の年末年始休暇をつないで最も長い連休になる日を時期ごとに計算。2026〜27年の年末年始は有給1日で9連休。「この期間を休むには有給が何日？」の逆算もできます。',
    category: '計算・変換',
    // 公開は遅くとも 2026-11-30 まで（仕様書の「公開条件」。2026-27 年末年始の有給申請の前）。
    // `public` にする PR で home/index.html・home/404.html のカードと ToolPreview.tsx・ToolArt.tsx の絵を足す
    stage: 'public',
    updatedAt: '2026-10-08',
  },
  {
    // 仕様: docs/features/kakutei-shinkoku-shotokuzei-keisan.md
    slug: 'shotokuzei-keisan',
    // 申告書の欄を上から足し引きする計算機なので Calculator
    icon: 'Calculator',
    name: '確定申告の所得税 計算機（令和8年分）',
    description:
      '給与・年金・副業（雑所得）・事業の所得と、医療費控除・ふるさと納税・住宅ローン控除から、令和8年分の確定申告で還付される額・納める額を1円単位で計算。申告書第一表の欄番号つき。登録・送信なし。',
    category: 'お金・社会保険',
    // テスト環境で仕様書の受け入れ条件 1〜6 を作成コーナーと突き合わせてから、2027-02-10 までに public にする。
    // public にする PR で home/index.html・home/404.html のカード、ToolPreview.tsx・ToolArt.tsx の絵、
    // kakutei-shinkoku-hantei の「次に使う計算機」を足す
    stage: 'wip',
    updatedAt: '2026-12-22',
    related: ['kakutei-shinkoku-hantei', 'iryohi-kojo', 'furusato-nozei', 'juminzei-keisan'],
  },
  {
    // 仕様: docs/features/hikkoshi-shoki-hiyo.md
    slug: 'shoki-hiyo',
    // 新しい部屋の扉。ほかで使っていない
    icon: 'DoorOpen',
    name: '賃貸の初期費用 計算機',
    description:
      '家賃・共益費・敷金／礼金・入居日から、賃貸の契約時に払う額を項目ごとに計算。入居月の日割り・前家賃、戻る見込みのある敷金を分け、仲介手数料は告示の上限（承諾がなければ借主からは家賃の0.55か月分）と見積もりを比べます。',
    category: 'お金・社会保険',
    // テスト環境で仕様書の「確かめること」を運営者が見てから、2027-02-15 までに public にする。
    // public にする PR で home/index.html・home/404.html のカードと ToolPreview.tsx・ToolArt.tsx の絵を足す
    stage: 'wip',
    updatedAt: '2026-12-29',
    related: ['hiwari-keisan', 'tsubo-heibei', 'shohizei-keisan', 'jusho-henko-toki'],
  },
  {
    // 仕様: docs/features/hiwari-keisan.md
    slug: 'hiwari-keisan',
    // 月の一部を切り出す日割りなので CalendarMinus。ほかで使っていない
    icon: 'CalendarMinus',
    name: '日割り計算（家賃・給与・月額料金）',
    description:
      '月額と期間を入れると、その月の日数・30日・365日・所定労働日（祝日込み）で割った金額を並べて出します。入居・退去の家賃、入社・退職月の給与と欠勤控除、サブスクなどの月額料金に。',
    category: 'お金・社会保険',
    // テスト環境で仕様書の「確かめること」を見てから、2027-02-26 までに public にする。
    // public にする PR で home/index.html・home/404.html のカードと ToolPreview.tsx・ToolArt.tsx の絵を足す
    stage: 'wip',
    updatedAt: '2026-12-22',
    related: ['nissu-keisan', 'tedori-keisan', 'zangyodai-keisan', 'taishokugo-kenko-hoken', 'taishokukin-tedori'],
  },
  {
    slug: 'nissu-keisan',
    icon: 'CalendarCheck',
    name: '日数計算・期日計算',
    description:
      '2つの日付のあいだの日数を計算。初日を含む・含まないの両方を表示し、「◯日後」「◯営業日後」の期日計算にも対応。土日と祝日を除いて数えます。',
    category: '計算・変換',
    stage: 'public',
    updatedAt: '2026-08-16',
  },
  {
    slug: 'mojisu-count',
    icon: 'Article',
    name: '文字数カウント',
    description:
      '文字数をその場でカウント。スペース・改行の有無、行数・段落数、原稿用紙換算、目標文字数に対応。',
    category: '計算・変換',
    stage: 'public',
    updatedAt: '2026-10-15',
  },
  {
    slug: 'qr-code',
    icon: 'QrCode',
    name: 'QRコード作成',
    description:
      'URL・テキスト・Wi-Fi設定のQRコードをその場で作成。生成はブラウザ内で完結し、期限のない静的QRをPNG・SVGで保存できます。',
    category: '計算・変換',
    stage: 'public',
    updatedAt: '2026-08-18',
  },
  {
    slug: 'password',
    icon: 'Key',
    name: 'パスワード生成',
    description:
      '安全なパスワードを10件まとめて作成。生成はブラウザ内で完結し、送信も保存もしません。強さの目安と、覚えやすいパスフレーズにも対応。',
    category: '計算・変換',
    stage: 'public',
    related: ['qr-code', 'hankaku-zenkaku', 'mojisu-count', 'hash-keisan', 'base64'],
    updatedAt: '2026-08-18',
  },
  {
    slug: 'hebon-romaji',
    icon: 'Translate',
    name: 'ヘボン式ローマ字変換',
    description: '氏名のふりがなをパスポート表記のヘボン式ローマ字に変換。五十音の一覧表つき。',
    category: '計算・変換',
    stage: 'public',
    updatedAt: '2026-11-06',
  },
  {
    // 仕様: docs/features/json-seikei.md
    slug: 'json-seikei',
    // Phosphor に Braces は無い。波かっこの BracketsCurly
    icon: 'BracketsCurly',
    name: 'JSON 整形・チェック',
    description:
      'JSONを貼るだけで整形・圧縮・構文チェック。エラーは行と原因を日本語で表示し、全角スペースや全角の引用符の混入も見つけて直します。送信・保存はしません。',
    category: '計算・変換',
    stage: 'wip',
    updatedAt: '2026-11-04',
    related: ['csv-json', 'base64', 'text-hikaku'],
  },
  {
    // 仕様: docs/features/mojibake-fukugen.md（単独で public にしてよい。遅くとも 2027-02-26 まで）
    slug: 'mojibake',
    // 絆創膏の絵（化けた文字を直す）。Bandaids はほかで使っていない
    icon: 'Bandaids',
    name: '文字化け 復元',
    description:
      '「縺」「繧」で始まる化けや「ã‚」の化けを貼るだけで、元の日本語の候補を出します。なぜ化けたかを1文で示し、戻せない化けはその理由も表示。EUC-JP・二重の化けにも対応。データはブラウザの外に送りません。',
    category: '計算・変換',
    stage: 'wip',
    updatedAt: '2026-12-09',
    related: ['csv-json', 'url-decode', 'base64'],
  },
  {
    // 仕様: docs/features/markdown-table.md（csv-json を public にした後で public。期日なし）
    slug: 'markdown-table',
    // 表の絵。Table はほかで使っていない
    icon: 'Table',
    name: 'Markdown の表 作成・変換',
    description:
      'Excelやスプレッドシートから貼った表・CSVをMarkdownのテーブルに。数値列は右寄せ、| のエスケープ、全角＝2で列の幅をそろえる整形つき。Markdownの表をCSV・TSVに戻すことも。データはブラウザの外に送りません。',
    category: '計算・変換',
    stage: 'wip',
    updatedAt: '2026-12-17',
    related: ['csv-json', 'json-seikei', 'text-hikaku', 'hankaku-zenkaku'],
  },
  {
    // 仕様: docs/features/csv-json-henkan.md（json-seikei と同じリリースで public。遅くとも 2027-02-26 まで）
    slug: 'csv-json',
    // 表計算ファイルの絵。FileCsv はほかで使っていない
    icon: 'FileCsv',
    name: 'CSV ⇔ JSON 変換',
    description:
      'CSVをJSONに、JSONをCSVに変換。Excelで保存したShift_JISのCSVやセル内の改行もそのまま読み、出力はExcelで文字化けしないBOM付きUTF-8かShift_JIS。先頭の0を消さず、壊れた行は行番号で表示。送信・保存はしません。',
    category: '計算・変換',
    stage: 'wip',
    updatedAt: '2026-12-08',
    related: ['json-seikei', 'text-hikaku', 'base64', 'mojibake'],
  },
  {
    // 仕様: docs/features/jisa-keisan.md（年末年始の海外旅行 12/20〜1/7 の前に public が目標）
    slug: 'jisa',
    // 地球の絵。Globe 系はほかで使っていない
    icon: 'GlobeHemisphereEast',
    name: '時差計算（世界の時刻・サマータイム自動）',
    description:
      '日本時間と世界の都市（最大8つ）の時刻・時差を並べます。サマータイムは日付から自動で反映し、次の切り替え日も表示。相手の勤務時間と重なる会議の候補時間、フライトの現地の到着時刻も。入力は送信しません。',
    category: '生活・健康',
    stage: 'wip',
    updatedAt: '2026-11-29',
    related: ['unix-jikan', 'cron-shiki', 'renkyu-keisan', 'nissu-keisan'],
  },
  {
    // 仕様: docs/features/unix-jikan-excel-serial.md
    slug: 'unix-jikan',
    icon: 'Timer',
    name: 'UNIX時間・Excelシリアル値 変換',
    description:
      '10桁・13桁のUNIX時間（エポック秒・ミリ秒）やExcelのシリアル値を貼るだけで日本時間・和暦・曜日に変換。日時からの逆変換、ログ中の時刻のまとめ変換も。入力は送信しません。',
    category: '計算・変換',
    stage: 'wip',
    updatedAt: '2026-11-05',
  },
  {
    // 仕様: docs/features/cron-shiki-checker.md
    slug: 'cron-shiki',
    // 繰り返し動く予定の絵。ClockCountdown・Timer は残業代・UNIX時間が使っている
    icon: 'ClockClockwise',
    name: 'cron 式 チェッカー（次回実行・日本時間）',
    description:
      'cron 式を貼ると意味を日本語で読み、次の実行日時を日本時間と UTC で10件。GitHub Actions の timezone・EventBridge の UTC 変換・Quartz と Spring の曜日の違い・祝日にかかる回まで。入力は送信しません。',
    category: '計算・変換',
    // 開発者向けの道具（Base64・JSON 整形・正規表現など）を public にする波に同じ時期に並べる
    stage: 'wip',
    updatedAt: '2026-11-21',
  },
  {
    // 仕様: docs/features/nenkin-kuriage-kurisage.md
    slug: 'nenkin-kurisage',
    // 待つほど増える年金の絵。砂時計はほかで HourglassMedium だけなので High を使う
    icon: 'HourglassHigh',
    name: '年金の繰上げ・繰下げ 損益分岐 計算機',
    description:
      '年金を60〜75歳のどこから受け取ると、何歳何か月で65歳受給の累計を超えるかを計算。生年月日で繰上げの減額率（月0.4%／0.5%）と繰下げの上限（75歳／70歳）を自動で切り替え。基礎と厚生を別々に、加給年金・在職老齢年金で止まる分は増えないこと、70歳以後のみなし増額の一括額も。',
    category: 'お金・社会保険',
    // 2027-02-26 までに public（確定申告期の前）。段階2（手取りで見る）は public の後でよい。
    // public にする PR で home/index.html・home/404.html のカードと ToolArt.tsx・ToolPreview.tsx の絵を足す
    stage: 'wip',
    updatedAt: '2026-12-03',
    related: ['zaishoku-rorei-nenkin', 'nenkin-gensen', 'kyuyo-nenkin-kojo', 'juminzei-hikazei', 'ideco'],
  },
  {
    // 仕様: docs/features/nenkin-kaitei-keisan.md
    slug: 'nenkin-kaitei',
    // 年金額が上がる絵。TrendUp はほかで使っているので ChartLineUp
    icon: 'ChartLineUp',
    name: '年金額 改定 計算機',
    description:
      'いまの年金額を老齢基礎年金と厚生年金（報酬比例）に分けて入れると、4月分からの改定後の年額・6月の振込額（2か月分）・増える額を計算。厚生労働省の公表値だけを使い、新規裁定者・既裁定者の違いとマクロ経済スライドの内訳も表で。',
    category: 'お金・社会保険',
    // 段階 A（令和8年度の値で計算の仕組みだけ）。厚生労働省が令和9年度の改定率を発表したら（1月下旬）
    // REVISIONS に1行足して、公表日から2週間以内・遅くとも 2027-02-06 までに public。
    // public にする PR で home/index.html・home/404.html のカードと ToolArt.tsx・ToolPreview.tsx の絵を足す
    stage: 'wip',
    updatedAt: '2027-01-01',
    related: ['nenkin-gensen', 'nenkin-kurisage', 'zaishoku-rorei-nenkin', 'nenkin-shien-kyufukin', 'kyuyo-nenkin-kojo'],
  },
  {
    // 仕様: docs/features/gensen-hoshu-keisan.md
    slug: 'gensen-hoshu',
    // 請求書の絵。Receipt は源泉徴収票・インボイスほかが使っているので別にした
    icon: 'Invoice',
    name: '報酬の源泉徴収税額 計算（10.21%・20.42%）',
    description:
      '原稿料・講演料・デザイン料・士業の報酬から源泉徴収税額と差引の振込額を計算。手取り（振込額）から請求額の逆算も。消費税を区分して書く／書かない、100万円超の20.42%、司法書士の1万円控除、2027年1月からの内訳（防衛特別所得税1%＋復興特別所得税1.1%）に対応。請求書の書き方をコピーできます。',
    category: 'お金・社会保険',
    // 2027-01-05（仕事始め）より前に public。間に合わなければ確定申告（2027-02-16〜）の前。
    // public にする PR で home/index.html・home/404.html のカードと ToolArt.tsx・ToolPreview.tsx の絵を足す
    stage: 'wip',
    updatedAt: '2026-11-25',
    related: ['shiharai-kijitsu', 'invoice-nozeigaku', 'boei-tokubetsu-shotokuzei'],
  },
  {
    // 仕様: docs/features/subnet-keisan.md
    slug: 'subnet',
    // ネットワークの絵。ほかで使っていない
    icon: 'Network',
    name: 'サブネット計算（CIDR・IPアドレス範囲）',
    description:
      'CIDR やサブネットマスクから、ネットワークアドレス・ブロードキャスト・使えるホスト数・ワイルドカードマスクを計算。このIPは範囲に入るか・/24 を何個に分けるか・必要な台数からの逆算も。AWS・Azure・Google Cloud の予約アドレスを引いた実際に使える数まで。入力は送信しません。',
    category: '計算・変換',
    // 開発者向けの道具（Base64・JSON 整形・正規表現・ハッシュ値・cron 式・カラーコード）を public にする波に同じ時期に並べる
    stage: 'wip',
    updatedAt: '2026-11-24',
    related: ['cron-shiki', 'hash-keisan', 'unix-jikan'],
  },
  {
    // 仕様: docs/features/shinsu-henkan.md
    slug: 'shinsu-henkan',
    // ビットを扱う道具の絵。Binary は Base64 が使っている
    icon: 'Cpu',
    name: '進数変換（2進数・16進数・2の補数・ビット演算）',
    description:
      '2・8・10・16進数を同時に変換。8/16/32/64ビットの2の補数（符号つき）の読み方、AND・OR・XOR・シフトを桁をそろえた筆算で、0.1が割り切れない理由とIEEE 754の内訳まで。手で解く途中式つきで、基本情報技術者試験・共通テスト「情報Ⅰ」の勉強にも。入力は送信しません。',
    category: '計算・変換',
    // 2027-01-08 までに public（共通テスト 2027-01-16・17 の前）。
    // public にする PR で home/index.html・home/404.html のカードと ToolArt.tsx・ToolPreview.tsx の絵を足す
    stage: 'wip',
    updatedAt: '2026-11-29',
    related: ['subnet', 'color-code', 'base64', 'hash-keisan', 'unix-jikan'],
  },
  {
    // 仕様: docs/features/chmod-permission.md
    slug: 'chmod',
    // 鍵つきの錠。パーミッション（誰が読める・書ける）の絵。ほかで使っていない
    icon: 'LockKey',
    name: 'chmod パーミッション計算（755・644 の意味）',
    description:
      '755・644 などの数字と rwxr-xr-x の記号・チェックボックスを相互に変換。ls -l の表示（-rwsr-xr-x）を貼れば数字に、u+x,go-w を適用した結果も。setuid・setgid・スティッキービット、umask からの既定値、777 や秘密鍵の権限の警告まで。入力は送信しません。',
    category: '計算・変換',
    // 開発者向けの道具（Base64・JSON 整形・正規表現・ハッシュ値・cron 式・カラーコード・サブネット）を public にする波に同じ時期に並べる
    stage: 'wip',
    updatedAt: '2026-11-29',
    related: ['subnet', 'cron-shiki', 'hash-keisan', 'password'],
  },
  {
    // 仕様: docs/features/jikan-keisan.md
    slug: 'jikan-keisan',
    icon: 'ClockUser',
    name: '時間計算（勤務時間・時間の足し算・10進数変換）',
    description:
      '出勤・退勤・休憩から実働時間を計算。日またぎ（夜勤）・深夜22〜5時・8時間超・休憩の不足の印つきで、Excelの列を貼れば月の合計も。1:30＋0:50のような時間の足し算、7:45⇔7.75時間の換算も。入力は送信しません。',
    category: '計算・変換',
    // テスト環境で仕様書の「確かめること」を通したら public（2026-12-20 まで）
    stage: 'wip',
    updatedAt: '2026-11-18',
  },
  {
    // 仕様: docs/features/tanka-hikaku.md
    slug: 'tanka-hikaku',
    icon: 'Basket',
    name: '単価比較 計算機（どっちが安い？）',
    description:
      '値段と内容量から100g・100ml・1個あたりの単価を出して、何品でも安い順に。gとkg・mlとLの混在、「350ml×6缶×2」、税込・税抜、◯%引き・◯円引き・ポイントもそろえて比較。実質値上げ率も。入力は送信しません。',
    category: '計算・変換',
    // テスト環境で仕様書の「確かめること」を通したら public（2026-12-20 まで）
    stage: 'wip',
    updatedAt: '2026-11-19',
  },
  {
    // 仕様: docs/features/text-hikaku.md
    slug: 'text-hikaku',
    icon: 'GitDiff',
    name: 'テキスト比較（差分チェック）',
    description:
      '2つの文章を貼るだけで追加・削除・変更を色分け。日本語は変わった文字まで示します。全角半角・空白の違いを無視、見えない文字の検出、次の違いへジャンプ。入力は送信しません。',
    category: '計算・変換',
    stage: 'wip',
    updatedAt: '2026-11-06',
  },
  {
    // 仕様: docs/features/url-decode-encode.md
    slug: 'url-decode',
    icon: 'LinkSimple',
    name: 'URLデコード・エンコード',
    description:
      '%E3%81%82のような文字化けしたURLを貼るだけで日本語に戻します。Shift_JIS・EUC-JPの古いURLも自動判別、クエリを表に分解、utm_やfbclidを外した共有用URL、日本語ドメイン(xn--)の変換。入力は送信しません。',
    category: '計算・変換',
    stage: 'wip',
    updatedAt: '2026-11-07',
    related: ['mojibake', 'base64', 'csv-json'],
  },
  {
    // 仕様: docs/features/base64-henkan.md
    slug: 'base64',
    icon: 'Binary',
    name: 'Base64 エンコード・デコード',
    description:
      'Base64を貼るだけで向きを自動判定し、日本語も文字化けさせずに戻します。UTF-8・Shift_JIS・ISO-2022-JPを自動判別、メール件名の=?ISO-2022-JP?B?…?=、base64url、data:画像のプレビューとファイル化まで。入力は送信しません。',
    category: '計算・変換',
    stage: 'wip',
    updatedAt: '2026-11-12',
    related: ['mojibake', 'url-decode', 'csv-json'],
  },
  {
    // 仕様: docs/features/jwt-decode.md
    slug: 'jwt',
    icon: 'SealCheck',
    name: 'JWT デコード・検証',
    description:
      'JWTを貼るとヘッダー・ペイロード・署名に分けてJSONを整形し、exp・iat・nbfを日本時間と「あと何分」で。HS256の共有鍵やRS256・ES256の公開鍵（PEM・JWK）で署名も検証し、alg: noneやアルゴリズムの取り違えを警告します。トークンも鍵も送信しません。',
    category: '計算・変換',
    stage: 'wip',
    updatedAt: '2026-12-03',
    related: ['base64', 'json-seikei', 'unix-jikan', 'hash-keisan', 'uuid'],
  },
  {
    // 仕様: docs/features/uuid-seisei.md
    slug: 'uuid',
    // ID の束を「縞の並び」で。ほかで使っていない
    icon: 'Barcode',
    name: 'UUID 生成・解析（v4・v7・ULID）',
    description:
      'UUID v4・v7・ULID をまとめて生成。貼った UUID の版を判定し、v7・ULID・v1 の作成時刻を日本時間で表示。SQL の IN 句・JSON 配列でコピーでき、ブラウザの外には送信しません。',
    category: '計算・変換',
    stage: 'wip',
    updatedAt: '2026-12-04',
    related: ['unix-jikan', 'jwt', 'hash-keisan', 'base64', 'shinsu-henkan'],
  },
  {
    // 仕様: docs/features/seiki-hyogen-checker.md
    slug: 'seiki-hyogen',
    icon: 'BracketsCurly',
    name: '正規表現チェッカー',
    description:
      'パターンと文章を貼るだけで、当たった箇所の色分け・グループの中身・置換の結果をその場で。ひらがな・カタカナ・漢字・郵便番号の部品、Excel（REGEXTEST）・Googleスプレッドシート（REGEXMATCH）で動かない書き方の注意つき。入力は送信しません。',
    category: '計算・変換',
    stage: 'wip',
    updatedAt: '2026-11-17',
  },
  {
    // 仕様: docs/features/color-code-contrast.md
    slug: 'color-code',
    icon: 'Palette',
    name: 'カラーコード変換・コントラスト比チェッカー',
    description:
      'HEX・RGB・HSL・CMYKを貼るだけで形式を自動判定して相互変換。文字色と背景色のコントラスト比をWCAG 2.2のAA／AAAで判定し、落ちたら色相を保って合格する一番近い色を出します。色の見え方の近似、JIS慣用色名・CSSの色名も。入力は送信しません。',
    category: '計算・変換',
    stage: 'wip',
    updatedAt: '2026-11-23',
    // デザイン系の既存ツールと相互につなぐ（仕様の「関連」）。base64 は data: の画像・CSS の色を扱う開発者向けの同じ波
    related: ['aspect-ratio', 'gazo-resize', 'base64'],
  },
  {
    // 仕様: docs/features/hash-keisan.md
    slug: 'hash-keisan',
    icon: 'Fingerprint',
    name: 'ハッシュ値 計算（SHA-256・MD5）',
    description:
      '文字列やファイルの SHA-256・SHA-1・MD5・SHA-384・SHA-512 を同時に。配布元の値や SHA256SUMS を貼ると一致を判定し、合わないときは改行・BOM・文字コードのどれが原因かを教えます。何GBのファイルでも送信しません。',
    category: '計算・変換',
    stage: 'wip',
    updatedAt: '2026-11-20',
  },
  {
    slug: 'hankaku-zenkaku',
    icon: 'TextAa',
    name: '半角⇔全角 変換',
    description:
      '半角と全角をまとめて相互変換。英数字・カタカナ・記号・スペースを種類ごとに選べます。',
    category: '計算・変換',
    stage: 'public',
    updatedAt: '2026-10-14',
  },
  {
    slug: 'gazo-resize',
    icon: 'Image',
    name: '画像リサイズ・圧縮',
    description:
      '写真のサイズ変更とファイルサイズの圧縮を、アップロードなしで。処理はブラウザ内で完結し、位置情報（EXIF）も残りません。「300KB以下」のような目標サイズ指定とJPEG・PNG・WebPの変換に対応。',
    category: '計算・変換',
    stage: 'public',
    updatedAt: '2026-11-06',
    related: ['pdf-ketsugo', 'aspect-ratio', 'qr-code'],
  },
  {
    // 仕様: docs/features/pdf-ketsugo-bunkatsu.md
    slug: 'pdf-ketsugo',
    // PDF を扱う初めてのツールなので FilePdf。ほかで使っていない
    icon: 'FilePdf',
    name: 'PDF 結合・分割（送信なし）',
    description:
      '複数の PDF を1つにまとめる、ページを抜き出す・消す・回す・並べ替える。処理はブラウザの中だけで、ファイルはどこにも送りません。e-Tax の添付（1回 14MB まで）に合わせた自動分割にも対応。登録不要。',
    category: '計算・変換',
    // 2027-02-05 までに public（確定申告の受付 2027-02-16 の前。仕様書の状態行）
    stage: 'wip',
    updatedAt: '2026-12-16',
    related: ['gazo-resize', 'kakutei-shinkoku-hantei', 'iryohi-kojo'],
  },
  {
    slug: 'tsubo-heibei',
    icon: 'Ruler',
    name: '坪・平米・畳 変換',
    description:
      '坪・平米（㎡）・畳をまとめて相互変換。1坪＝400/121㎡を丸めずに計算し、30坪は何平米・6畳は何平米の逆引き早見表つき。畳は京間・中京間・江戸間・団地間と不動産広告の1.62㎡換算を切り替えられます。',
    category: '計算・変換',
    stage: 'public',
    updatedAt: '2026-11-06',
  },
  {
    slug: 'aspect-ratio',
    icon: 'Crop',
    name: 'アスペクト比計算機',
    description:
      '幅と高さから縦横比を計算。16:9の逆引き早見表やリサイズ後のサイズ算出、CSSコピーにも対応。',
    category: '計算・変換',
    stage: 'public',
    updatedAt: '2026-11-06',
  },
  {
    // 仕様: docs/features/inch-cm-henkan.md
    slug: 'inch-cm',
    // テレビ・モニターの画面なので Television。ほかで使っていない
    icon: 'Television',
    name: 'インチ・cm 変換（テレビ・モニターの縦横サイズ）',
    description:
      'インチとcm・mm・フィートを相互に変換。テレビ・モニターの「○型」と縦横比（16:9・21:9・16:10・3:2・4:3）から横幅・高さ・面積を出し、置き場所の幅から収まる最大の型、2画面の大きさ比べ、画素密度（ppi）まで1ページで。',
    category: '計算・変換',
    // 2027-03-15 までに public（新生活の買い替え時期の前。仕様書の状態行）
    stage: 'wip',
    updatedAt: '2027-01-02',
    related: ['aspect-ratio', 'tsubo-heibei', 'ryori-keiryo'],
  },
];

export const categories: ToolCategory[] = [
  'お金・社会保険',
  '生活・健康',
  '決める・選ぶ',
  '計算・変換',
];

/**
 * 公開中のツールだけ。**一覧・関連ツール・sitemap はすべてここを通す。**
 * `tools` を直に filter しないこと（見落としが公開事故になる）
 */
export const publicTools = tools.filter((t) => t.stage === 'public');

/**
 * そのツールが公開中か。公開中のページの本文から、まだ公開していないツールへ
 * リンクを出さないために使う（`noindex` のページへ内部リンクを張らない）。
 * ページでは直に呼ばず `app/PublicToolLink.tsx` を通す（`tests/stage.test.ts` が見張る）。
 * `public` にした時点でリンクが自動で出る
 */
export function isPublicTool(slug: string): boolean {
  return publicTools.some((t) => t.slug === slug);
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
  const found = tools.find((x) => x.slug === slug);
  return found ? robotsForStage(found.stage) : undefined;
}
