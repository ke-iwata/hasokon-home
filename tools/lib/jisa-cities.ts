/**
 * 時差計算の都市の一覧。
 *
 * 仕様: docs/features/jisa-keisan.md「都市の一覧」
 *
 * 【データ更新箇所】都市を足すときはここだけ。オフセットや夏時間の規則は持たない
 * （ブラウザの `Intl` が持つ IANA tz データベースから引く。制度変更はブラウザの更新で反映される）。
 *
 * 選ぶ基準：日本からの渡航先と主要な取引先（北米・欧州・アジア・オセアニア・中東・中南米・アフリカ）、
 * 年末年始の旅行先（ホノルル・グアム・サイパン）、30分・45分ずれる地域（デリー・カトマンズ・アデレードなど）。
 *
 * テスト（tests/jisa.test.ts）で固定：IANA 名が `Intl.supportedValuesOf('timeZone')` に含まれる
 * （Node 22 の ICU は Asia/Kolkata を Asia/Calcutta と正規化するので、resolvedOptions で突き合わせる）／
 * slug の重複なし／日本語名の重複なし。
 */

export type Region = 'アジア' | 'オセアニア・太平洋' | '北米' | '中南米' | 'ヨーロッパ' | '中東' | 'アフリカ';

export interface City {
  /** URL のクエリ（`?c=new-york`）に使う。英小文字とハイフン */
  slug: string;
  /** 日本語名 */
  name: string;
  /** 英語名（検索用） */
  en: string;
  /** 国・地域名 */
  country: string;
  /** IANA タイムゾーン名 */
  tz: string;
  /** よみ（ひらがな。検索用） */
  yomi: string;
  region: Region;
}

export const CITIES: readonly City[] = [
  // ── アジア ──
  { slug: 'tokyo', name: '東京', en: 'Tokyo', country: '日本', tz: 'Asia/Tokyo', yomi: 'とうきょう', region: 'アジア' },
  { slug: 'seoul', name: 'ソウル', en: 'Seoul', country: '韓国', tz: 'Asia/Seoul', yomi: 'そうる', region: 'アジア' },
  { slug: 'busan', name: '釜山', en: 'Busan', country: '韓国', tz: 'Asia/Seoul', yomi: 'ぷさん', region: 'アジア' },
  { slug: 'beijing', name: '北京', en: 'Beijing', country: '中国', tz: 'Asia/Shanghai', yomi: 'ぺきん', region: 'アジア' },
  { slug: 'shanghai', name: '上海', en: 'Shanghai', country: '中国', tz: 'Asia/Shanghai', yomi: 'しゃんはい', region: 'アジア' },
  { slug: 'hong-kong', name: '香港', en: 'Hong Kong', country: '中国', tz: 'Asia/Hong_Kong', yomi: 'ほんこん', region: 'アジア' },
  { slug: 'taipei', name: '台北', en: 'Taipei', country: '台湾', tz: 'Asia/Taipei', yomi: 'たいぺい', region: 'アジア' },
  { slug: 'manila', name: 'マニラ', en: 'Manila', country: 'フィリピン', tz: 'Asia/Manila', yomi: 'まにら', region: 'アジア' },
  { slug: 'cebu', name: 'セブ', en: 'Cebu', country: 'フィリピン', tz: 'Asia/Manila', yomi: 'せぶ', region: 'アジア' },
  { slug: 'hanoi', name: 'ハノイ', en: 'Hanoi', country: 'ベトナム', tz: 'Asia/Ho_Chi_Minh', yomi: 'はのい', region: 'アジア' },
  { slug: 'ho-chi-minh', name: 'ホーチミン', en: 'Ho Chi Minh City', country: 'ベトナム', tz: 'Asia/Ho_Chi_Minh', yomi: 'ほーちみん', region: 'アジア' },
  { slug: 'bangkok', name: 'バンコク', en: 'Bangkok', country: 'タイ', tz: 'Asia/Bangkok', yomi: 'ばんこく', region: 'アジア' },
  { slug: 'phnom-penh', name: 'プノンペン', en: 'Phnom Penh', country: 'カンボジア', tz: 'Asia/Phnom_Penh', yomi: 'ぷのんぺん', region: 'アジア' },
  { slug: 'kuala-lumpur', name: 'クアラルンプール', en: 'Kuala Lumpur', country: 'マレーシア', tz: 'Asia/Kuala_Lumpur', yomi: 'くあらるんぷーる', region: 'アジア' },
  { slug: 'singapore', name: 'シンガポール', en: 'Singapore', country: 'シンガポール', tz: 'Asia/Singapore', yomi: 'しんがぽーる', region: 'アジア' },
  { slug: 'jakarta', name: 'ジャカルタ', en: 'Jakarta', country: 'インドネシア', tz: 'Asia/Jakarta', yomi: 'じゃかるた', region: 'アジア' },
  { slug: 'bali', name: 'バリ島（デンパサール）', en: 'Bali (Denpasar)', country: 'インドネシア', tz: 'Asia/Makassar', yomi: 'ばりとう でんぱさーる', region: 'アジア' },
  { slug: 'yangon', name: 'ヤンゴン', en: 'Yangon', country: 'ミャンマー', tz: 'Asia/Yangon', yomi: 'やんごん', region: 'アジア' },
  { slug: 'dhaka', name: 'ダッカ', en: 'Dhaka', country: 'バングラデシュ', tz: 'Asia/Dhaka', yomi: 'だっか', region: 'アジア' },
  { slug: 'kathmandu', name: 'カトマンズ', en: 'Kathmandu', country: 'ネパール', tz: 'Asia/Kathmandu', yomi: 'かとまんず', region: 'アジア' },
  { slug: 'delhi', name: 'デリー', en: 'Delhi', country: 'インド', tz: 'Asia/Kolkata', yomi: 'でりー', region: 'アジア' },
  { slug: 'mumbai', name: 'ムンバイ', en: 'Mumbai', country: 'インド', tz: 'Asia/Kolkata', yomi: 'むんばい', region: 'アジア' },
  { slug: 'bengaluru', name: 'ベンガルール', en: 'Bengaluru (Bangalore)', country: 'インド', tz: 'Asia/Kolkata', yomi: 'べんがるーる ばんがろーる', region: 'アジア' },
  { slug: 'colombo', name: 'コロンボ', en: 'Colombo', country: 'スリランカ', tz: 'Asia/Colombo', yomi: 'ころんぼ', region: 'アジア' },
  { slug: 'male', name: 'マレ', en: 'Malé', country: 'モルディブ', tz: 'Indian/Maldives', yomi: 'まれ', region: 'アジア' },
  { slug: 'karachi', name: 'カラチ', en: 'Karachi', country: 'パキスタン', tz: 'Asia/Karachi', yomi: 'からち', region: 'アジア' },
  { slug: 'tashkent', name: 'タシケント', en: 'Tashkent', country: 'ウズベキスタン', tz: 'Asia/Tashkent', yomi: 'たしけんと', region: 'アジア' },
  { slug: 'ulaanbaatar', name: 'ウランバートル', en: 'Ulaanbaatar', country: 'モンゴル', tz: 'Asia/Ulaanbaatar', yomi: 'うらんばーとる', region: 'アジア' },

  // ── オセアニア・太平洋 ──
  { slug: 'sydney', name: 'シドニー', en: 'Sydney', country: 'オーストラリア', tz: 'Australia/Sydney', yomi: 'しどにー', region: 'オセアニア・太平洋' },
  { slug: 'melbourne', name: 'メルボルン', en: 'Melbourne', country: 'オーストラリア', tz: 'Australia/Melbourne', yomi: 'めるぼるん', region: 'オセアニア・太平洋' },
  { slug: 'brisbane', name: 'ブリスベン', en: 'Brisbane', country: 'オーストラリア', tz: 'Australia/Brisbane', yomi: 'ぶりすべん', region: 'オセアニア・太平洋' },
  { slug: 'cairns', name: 'ケアンズ', en: 'Cairns', country: 'オーストラリア', tz: 'Australia/Brisbane', yomi: 'けあんず', region: 'オセアニア・太平洋' },
  { slug: 'adelaide', name: 'アデレード', en: 'Adelaide', country: 'オーストラリア', tz: 'Australia/Adelaide', yomi: 'あでれーど', region: 'オセアニア・太平洋' },
  { slug: 'darwin', name: 'ダーウィン', en: 'Darwin', country: 'オーストラリア', tz: 'Australia/Darwin', yomi: 'だーうぃん', region: 'オセアニア・太平洋' },
  { slug: 'perth', name: 'パース', en: 'Perth', country: 'オーストラリア', tz: 'Australia/Perth', yomi: 'ぱーす', region: 'オセアニア・太平洋' },
  { slug: 'auckland', name: 'オークランド', en: 'Auckland', country: 'ニュージーランド', tz: 'Pacific/Auckland', yomi: 'おーくらんど', region: 'オセアニア・太平洋' },
  { slug: 'honolulu', name: 'ホノルル（ハワイ）', en: 'Honolulu (Hawaii)', country: 'アメリカ', tz: 'Pacific/Honolulu', yomi: 'ほのるる はわい', region: 'オセアニア・太平洋' },
  { slug: 'guam', name: 'グアム', en: 'Guam', country: 'アメリカ', tz: 'Pacific/Guam', yomi: 'ぐあむ', region: 'オセアニア・太平洋' },
  { slug: 'saipan', name: 'サイパン', en: 'Saipan', country: 'アメリカ（北マリアナ諸島）', tz: 'Pacific/Saipan', yomi: 'さいぱん', region: 'オセアニア・太平洋' },
  { slug: 'palau', name: 'パラオ（コロール）', en: 'Palau (Koror)', country: 'パラオ', tz: 'Pacific/Palau', yomi: 'ぱらお ころーる', region: 'オセアニア・太平洋' },
  { slug: 'fiji', name: 'フィジー（スバ）', en: 'Fiji (Suva)', country: 'フィジー', tz: 'Pacific/Fiji', yomi: 'ふぃじー すば', region: 'オセアニア・太平洋' },
  { slug: 'tahiti', name: 'タヒチ（パペーテ）', en: 'Tahiti (Papeete)', country: 'フランス領ポリネシア', tz: 'Pacific/Tahiti', yomi: 'たひち ぱぺーて', region: 'オセアニア・太平洋' },

  // ── 北米 ──
  { slug: 'new-york', name: 'ニューヨーク', en: 'New York', country: 'アメリカ', tz: 'America/New_York', yomi: 'にゅーよーく', region: '北米' },
  { slug: 'washington-dc', name: 'ワシントンD.C.', en: 'Washington, D.C.', country: 'アメリカ', tz: 'America/New_York', yomi: 'わしんとん', region: '北米' },
  { slug: 'boston', name: 'ボストン', en: 'Boston', country: 'アメリカ', tz: 'America/New_York', yomi: 'ぼすとん', region: '北米' },
  { slug: 'miami', name: 'マイアミ', en: 'Miami', country: 'アメリカ', tz: 'America/New_York', yomi: 'まいあみ', region: '北米' },
  { slug: 'atlanta', name: 'アトランタ', en: 'Atlanta', country: 'アメリカ', tz: 'America/New_York', yomi: 'あとらんた', region: '北米' },
  { slug: 'chicago', name: 'シカゴ', en: 'Chicago', country: 'アメリカ', tz: 'America/Chicago', yomi: 'しかご', region: '北米' },
  { slug: 'dallas', name: 'ダラス', en: 'Dallas', country: 'アメリカ', tz: 'America/Chicago', yomi: 'だらす', region: '北米' },
  { slug: 'houston', name: 'ヒューストン', en: 'Houston', country: 'アメリカ', tz: 'America/Chicago', yomi: 'ひゅーすとん', region: '北米' },
  { slug: 'denver', name: 'デンバー', en: 'Denver', country: 'アメリカ', tz: 'America/Denver', yomi: 'でんばー', region: '北米' },
  { slug: 'phoenix', name: 'フェニックス', en: 'Phoenix', country: 'アメリカ', tz: 'America/Phoenix', yomi: 'ふぇにっくす', region: '北米' },
  { slug: 'los-angeles', name: 'ロサンゼルス', en: 'Los Angeles', country: 'アメリカ', tz: 'America/Los_Angeles', yomi: 'ろさんぜるす', region: '北米' },
  { slug: 'san-francisco', name: 'サンフランシスコ', en: 'San Francisco', country: 'アメリカ', tz: 'America/Los_Angeles', yomi: 'さんふらんしすこ', region: '北米' },
  { slug: 'seattle', name: 'シアトル', en: 'Seattle', country: 'アメリカ', tz: 'America/Los_Angeles', yomi: 'しあとる', region: '北米' },
  { slug: 'las-vegas', name: 'ラスベガス', en: 'Las Vegas', country: 'アメリカ', tz: 'America/Los_Angeles', yomi: 'らすべがす', region: '北米' },
  { slug: 'anchorage', name: 'アンカレッジ', en: 'Anchorage', country: 'アメリカ', tz: 'America/Anchorage', yomi: 'あんかれっじ', region: '北米' },
  { slug: 'toronto', name: 'トロント', en: 'Toronto', country: 'カナダ', tz: 'America/Toronto', yomi: 'とろんと', region: '北米' },
  { slug: 'montreal', name: 'モントリオール', en: 'Montreal', country: 'カナダ', tz: 'America/Toronto', yomi: 'もんとりおーる', region: '北米' },
  { slug: 'vancouver', name: 'バンクーバー', en: 'Vancouver', country: 'カナダ', tz: 'America/Vancouver', yomi: 'ばんくーばー', region: '北米' },
  { slug: 'st-johns', name: 'セントジョンズ', en: "St. John's", country: 'カナダ', tz: 'America/St_Johns', yomi: 'せんとじょんず', region: '北米' },

  // ── 中南米 ──
  { slug: 'mexico-city', name: 'メキシコシティ', en: 'Mexico City', country: 'メキシコ', tz: 'America/Mexico_City', yomi: 'めきしこしてぃ', region: '中南米' },
  { slug: 'cancun', name: 'カンクン', en: 'Cancún', country: 'メキシコ', tz: 'America/Cancun', yomi: 'かんくん', region: '中南米' },
  { slug: 'lima', name: 'リマ', en: 'Lima', country: 'ペルー', tz: 'America/Lima', yomi: 'りま', region: '中南米' },
  { slug: 'bogota', name: 'ボゴタ', en: 'Bogotá', country: 'コロンビア', tz: 'America/Bogota', yomi: 'ぼごた', region: '中南米' },
  { slug: 'santiago', name: 'サンティアゴ', en: 'Santiago', country: 'チリ', tz: 'America/Santiago', yomi: 'さんてぃあご', region: '中南米' },
  { slug: 'buenos-aires', name: 'ブエノスアイレス', en: 'Buenos Aires', country: 'アルゼンチン', tz: 'America/Argentina/Buenos_Aires', yomi: 'ぶえのすあいれす', region: '中南米' },
  { slug: 'sao-paulo', name: 'サンパウロ', en: 'São Paulo', country: 'ブラジル', tz: 'America/Sao_Paulo', yomi: 'さんぱうろ', region: '中南米' },
  { slug: 'rio-de-janeiro', name: 'リオデジャネイロ', en: 'Rio de Janeiro', country: 'ブラジル', tz: 'America/Sao_Paulo', yomi: 'りおでじゃねいろ', region: '中南米' },

  // ── ヨーロッパ ──
  { slug: 'london', name: 'ロンドン', en: 'London', country: 'イギリス', tz: 'Europe/London', yomi: 'ろんどん', region: 'ヨーロッパ' },
  { slug: 'dublin', name: 'ダブリン', en: 'Dublin', country: 'アイルランド', tz: 'Europe/Dublin', yomi: 'だぶりん', region: 'ヨーロッパ' },
  { slug: 'lisbon', name: 'リスボン', en: 'Lisbon', country: 'ポルトガル', tz: 'Europe/Lisbon', yomi: 'りすぼん', region: 'ヨーロッパ' },
  { slug: 'reykjavik', name: 'レイキャビク', en: 'Reykjavík', country: 'アイスランド', tz: 'Atlantic/Reykjavik', yomi: 'れいきゃびく', region: 'ヨーロッパ' },
  { slug: 'paris', name: 'パリ', en: 'Paris', country: 'フランス', tz: 'Europe/Paris', yomi: 'ぱり', region: 'ヨーロッパ' },
  { slug: 'brussels', name: 'ブリュッセル', en: 'Brussels', country: 'ベルギー', tz: 'Europe/Brussels', yomi: 'ぶりゅっせる', region: 'ヨーロッパ' },
  { slug: 'amsterdam', name: 'アムステルダム', en: 'Amsterdam', country: 'オランダ', tz: 'Europe/Amsterdam', yomi: 'あむすてるだむ', region: 'ヨーロッパ' },
  { slug: 'berlin', name: 'ベルリン', en: 'Berlin', country: 'ドイツ', tz: 'Europe/Berlin', yomi: 'べるりん', region: 'ヨーロッパ' },
  { slug: 'frankfurt', name: 'フランクフルト', en: 'Frankfurt', country: 'ドイツ', tz: 'Europe/Berlin', yomi: 'ふらんくふると', region: 'ヨーロッパ' },
  { slug: 'munich', name: 'ミュンヘン', en: 'Munich', country: 'ドイツ', tz: 'Europe/Berlin', yomi: 'みゅんへん', region: 'ヨーロッパ' },
  { slug: 'zurich', name: 'チューリッヒ', en: 'Zurich', country: 'スイス', tz: 'Europe/Zurich', yomi: 'ちゅーりっひ', region: 'ヨーロッパ' },
  { slug: 'vienna', name: 'ウィーン', en: 'Vienna', country: 'オーストリア', tz: 'Europe/Vienna', yomi: 'うぃーん', region: 'ヨーロッパ' },
  { slug: 'rome', name: 'ローマ', en: 'Rome', country: 'イタリア', tz: 'Europe/Rome', yomi: 'ろーま', region: 'ヨーロッパ' },
  { slug: 'milan', name: 'ミラノ', en: 'Milan', country: 'イタリア', tz: 'Europe/Rome', yomi: 'みらの', region: 'ヨーロッパ' },
  { slug: 'madrid', name: 'マドリード', en: 'Madrid', country: 'スペイン', tz: 'Europe/Madrid', yomi: 'まどりーど', region: 'ヨーロッパ' },
  { slug: 'barcelona', name: 'バルセロナ', en: 'Barcelona', country: 'スペイン', tz: 'Europe/Madrid', yomi: 'ばるせろな', region: 'ヨーロッパ' },
  { slug: 'prague', name: 'プラハ', en: 'Prague', country: 'チェコ', tz: 'Europe/Prague', yomi: 'ぷらは', region: 'ヨーロッパ' },
  { slug: 'warsaw', name: 'ワルシャワ', en: 'Warsaw', country: 'ポーランド', tz: 'Europe/Warsaw', yomi: 'わるしゃわ', region: 'ヨーロッパ' },
  { slug: 'copenhagen', name: 'コペンハーゲン', en: 'Copenhagen', country: 'デンマーク', tz: 'Europe/Copenhagen', yomi: 'こぺんはーげん', region: 'ヨーロッパ' },
  { slug: 'stockholm', name: 'ストックホルム', en: 'Stockholm', country: 'スウェーデン', tz: 'Europe/Stockholm', yomi: 'すとっくほるむ', region: 'ヨーロッパ' },
  { slug: 'oslo', name: 'オスロ', en: 'Oslo', country: 'ノルウェー', tz: 'Europe/Oslo', yomi: 'おすろ', region: 'ヨーロッパ' },
  { slug: 'helsinki', name: 'ヘルシンキ', en: 'Helsinki', country: 'フィンランド', tz: 'Europe/Helsinki', yomi: 'へるしんき', region: 'ヨーロッパ' },
  { slug: 'athens', name: 'アテネ', en: 'Athens', country: 'ギリシャ', tz: 'Europe/Athens', yomi: 'あてね', region: 'ヨーロッパ' },
  { slug: 'kyiv', name: 'キーウ', en: 'Kyiv', country: 'ウクライナ', tz: 'Europe/Kyiv', yomi: 'きーう きえふ', region: 'ヨーロッパ' },
  { slug: 'istanbul', name: 'イスタンブール', en: 'Istanbul', country: 'トルコ', tz: 'Europe/Istanbul', yomi: 'いすたんぶーる', region: 'ヨーロッパ' },
  { slug: 'moscow', name: 'モスクワ', en: 'Moscow', country: 'ロシア', tz: 'Europe/Moscow', yomi: 'もすくわ', region: 'ヨーロッパ' },

  // ── 中東 ──
  { slug: 'dubai', name: 'ドバイ', en: 'Dubai', country: 'アラブ首長国連邦', tz: 'Asia/Dubai', yomi: 'どばい', region: '中東' },
  { slug: 'doha', name: 'ドーハ', en: 'Doha', country: 'カタール', tz: 'Asia/Qatar', yomi: 'どーは', region: '中東' },
  { slug: 'riyadh', name: 'リヤド', en: 'Riyadh', country: 'サウジアラビア', tz: 'Asia/Riyadh', yomi: 'りやど', region: '中東' },
  { slug: 'tehran', name: 'テヘラン', en: 'Tehran', country: 'イラン', tz: 'Asia/Tehran', yomi: 'てへらん', region: '中東' },
  { slug: 'tel-aviv', name: 'テルアビブ', en: 'Tel Aviv', country: 'イスラエル', tz: 'Asia/Jerusalem', yomi: 'てるあびぶ', region: '中東' },

  // ── アフリカ ──
  { slug: 'cairo', name: 'カイロ', en: 'Cairo', country: 'エジプト', tz: 'Africa/Cairo', yomi: 'かいろ', region: 'アフリカ' },
  { slug: 'casablanca', name: 'カサブランカ', en: 'Casablanca', country: 'モロッコ', tz: 'Africa/Casablanca', yomi: 'かさぶらんか', region: 'アフリカ' },
  { slug: 'nairobi', name: 'ナイロビ', en: 'Nairobi', country: 'ケニア', tz: 'Africa/Nairobi', yomi: 'ないろび', region: 'アフリカ' },
  { slug: 'lagos', name: 'ラゴス', en: 'Lagos', country: 'ナイジェリア', tz: 'Africa/Lagos', yomi: 'らごす', region: 'アフリカ' },
  { slug: 'johannesburg', name: 'ヨハネスブルグ', en: 'Johannesburg', country: '南アフリカ', tz: 'Africa/Johannesburg', yomi: 'よはねすぶるぐ', region: 'アフリカ' },
];

export const CITY_BY_SLUG: ReadonlyMap<string, City> = new Map(CITIES.map((c) => [c.slug, c]));

export const CITY_SLUGS: ReadonlySet<string> = new Set(CITIES.map((c) => c.slug));

/** 基準の都市の既定 */
export const DEFAULT_BASE = 'tokyo';

/** 比べる都市の既定（仕様書の「入力」3） */
export const DEFAULT_CITIES = ['new-york', 'los-angeles', 'london', 'paris', 'singapore', 'sydney'] as const;

/** 比べる都市の上限 */
export const MAX_CITIES = 8;

/** カタカナをひらがなに（検索の正規化） */
function toHiragana(s: string): string {
  return s.replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

/** 検索の正規化：NFKC・小文字・カタカナ→ひらがな・空白と記号を落とす */
export function normalizeQuery(s: string): string {
  return toHiragana(s.normalize('NFKC').toLowerCase())
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // São → sao
    .normalize('NFC')
    .replace(/[\s.,'’()（）・\-]/g, '');
}

/** 都市名の検索（日本語・英語・国名・よみ）。前方一致を先に、部分一致を後に並べる */
export function searchCities(query: string, exclude: readonly string[] = [], limit = 10): City[] {
  const q = normalizeQuery(query);
  if (!q) return [];
  const prefix: City[] = [];
  const partial: City[] = [];
  for (const c of CITIES) {
    if (exclude.includes(c.slug)) continue;
    const keys = [c.name, c.en, c.country, ...c.yomi.split(' '), c.slug].map(normalizeQuery);
    if (keys.some((k) => k.startsWith(q))) prefix.push(c);
    else if (keys.some((k) => k.includes(q))) partial.push(c);
  }
  return [...prefix, ...partial].slice(0, limit);
}
