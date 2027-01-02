import type { Metadata } from 'next';
import Link from 'next/link';
import { publicGames, robotsFor, SITE_URL } from '@/lib/registry';
import { breadcrumbFor, breadcrumbList } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import AdUnit from '@/app/AdUnit';
import Game from './Game';
import GameIcon from '@/app/GameIcon';
import { MAX_BID, MIN_BID, ROUNDS } from '@/lib/napoleon';

// 「ナポレオン」はトランプの遊び方の一般名（docs/features/game-napoleon.md の「名称と権利」）。
// 仕様書の背景で触れた他社のアプリ名は、title・本文・FAQ に出さない
const title = 'ナポレオン トランプ 無料｜CPU 4人とブラウザで。副官・オールマイティの強さを画面で覚えられる';
const description =
  '無料で遊べるトランプの「ナポレオン」。CPU 4人と5人で、宣言で一番強い人がナポレオンになり、指定カードで呼んだ副官と得点札（10・J・Q・K・A）を集めます。オールマイティ・正ジャック・裏ジャック・よろめき・セイム2の強さは、出せる札と勝つ札の光で覚えられます。インストール不要・登録不要。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/napoleon/` },
  robots: robotsFor('napoleon'),
};

const faq = [
  {
    q: 'ナポレオンのルールを簡単に教えてください',
    a: `① 配られた10枚を見て、得点札（10・J・Q・K・A）を何枚取るかと切り札のマークを宣言し、一番強い宣言をした人が「ナポレオン」になります。② ナポレオンは札を1枚指定し、その札を持っている人が味方の「副官」になります（誰かはその札が出るまで分かりません）。③ 10トリックのあと、ナポレオン軍（ナポレオン＋副官）の得点札が宣言の枚数以上ならナポレオン軍の勝ち、届かなければ残り3人（連合軍）の勝ちです。`,
  },
  {
    q: 'オールマイティ・正ジャック・裏ジャックとは？',
    a: '強さの順は ① オールマイティ（♠A）→ ② 正ジャック（切り札のJ）→ ③ 裏ジャック（切り札と同じ色のもう1つのマークのJ。切り札が♥なら♦J、♠なら♣J）→ ④ 切り札（A・K・Q…2）→ ⑤ 台札のマーク（A・K…2）です。ほかのマークの札は勝てません。特殊札も、台札に従う規則では自分のマークのまま扱います（♠Aは♠）。',
  },
  {
    q: 'よろめきとセイム2とは？',
    a: 'よろめきは、♥Qとオールマイティ（♠A）が同じトリックに出たら♥Qが勝つ決まりです。セイム2は、5枚が全部台札と同じマークで、オールマイティ・正ジャック・裏ジャックが入っていないとき、そのマークの2が勝つ決まりです（切り札のマークでも同じ。最初のトリックには使いません）。どちらも設定で切り替えられます。',
  },
  {
    q: '副官の札が伏せ札の中にあったら？',
    a: '副官はいないので、ナポレオン1人で戦います（単独）。自分の手札にある札をわざと指定しても単独になります。単独で勝つとナポレオンの点は副官ありの倍（4x）になり、負けると4xを失います。',
  },
  {
    q: '何枚宣言すればいいですか？',
    a: `得点札は全部で20枚で、5人で割ると1人4枚です。ナポレオン軍は2人なので、平均なら8枚ほどしか取れません。宣言は${MIN_BID}枚からなので、オールマイティ・正ジャックなどの強い札と長い切り札があって、はじめて届きます。画面の宣言の欄に、手札の得点札とマークごとの枚数を出しています（何枚にすべきかは出しません）。`,
  },
  {
    q: 'ローカルルールが多いのはなぜ？ このゲームのルールは？',
    a: `ナポレオンは日本の学校や職場で遊ばれながら広まったので、仲間ごとに決まりが少しずつ違います。このゲームはジョーカー無しの52枚・宣言${MIN_BID}〜${MAX_BID}枚（同じ枚数なら♠＞♥＞♦＞♣）・副官は1枚指定・伏せ札2枚・よろめきとセイム2は設定で切り替え、で固定しています。切り札の請求・ジョーカー・副官の2枚指定は入れていません。`,
  },
];

const trail = breadcrumbFor('napoleon');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'VideoGame',
      name: 'ナポレオン（トランプ）',
      url: `${SITE_URL}/napoleon/`,
      gamePlatform: 'Web Browser',
      applicationCategory: 'Game',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      numberOfPlayers: { '@type': 'QuantitativeValue', minValue: 1, maxValue: 1 },
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'JPY' },
      publisher: { '@id': `${SITE_URL}/#publisher` },
      description,
    },
    {
      '@type': 'FAQPage',
      mainEntity: faq.map((f) => ({
        '@type': 'Question',
        name: f.q,
        acceptedAnswer: { '@type': 'Answer', text: f.a },
      })),
    },
    breadcrumbList(trail),
  ],
};

export default function Page() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <Breadcrumb trail={trail} />

      <h1>ナポレオン</h1>
      <p className="lead">
        宣言で一番強い人が<strong>ナポレオン</strong>になり、指定カード1枚で呼んだ
        <strong>副官</strong>と得点札を集める、日本で遊ばれてきた5人のトランプ。
        副官が誰かは、その札が出るまで分かりません。CPU 4人と遊べます。
      </p>

      <Game />

      <AdUnit position="below-tool" />

      <h2>遊び方</h2>
      <ol>
        <li>ジョーカーを除く52枚を、5人に10枚ずつ配ります。残り2枚は伏せ札です</li>
        <li>
          <strong>宣言</strong>：配り手の次の人から、得点札（10・J・Q・K・A）を何枚取るか（{MIN_BID}〜{MAX_BID}）と
          切り札のマークを宣言するかパスします。前より多い枚数か、同じ枚数で強いマーク（♠＞♥＞♦＞♣）だけ宣言できます。
          4人がパスしたら、最後に宣言した人がナポレオンです（5人ともパスなら配り直し）
        </li>
        <li>
          <strong>副官の指定</strong>：ナポレオンは札を1枚指定します。その札を持っている人が副官です。
          指定のあとで伏せ札2枚を受け取り、手札から2枚を捨てます
        </li>
        <li>
          最初のトリックはナポレオンが出します。台札のマークを持っていれば必ずそれを出し、無ければ何を出してもかまいません。
          一番強い札を出した人がトリックを取り、次を出します
        </li>
        <li>
          10トリックのあと、ナポレオン軍の得点札が宣言の枚数以上なら勝ち。{ROUNDS}回戦の合計点で順位を決めます
        </li>
      </ol>

      <h2>このゲームのルール</h2>
      <table>
        <tbody>
          <tr>
            <th>強さの順</th>
            <td>オールマイティ（♠A）＞ 正ジャック（切り札のJ）＞ 裏ジャック（同じ色のJ）＞ 切り札 ＞ 台札のマーク</td>
          </tr>
          <tr>
            <th>よろめき</th>
            <td>♥Qとオールマイティが同じトリックに出たら♥Qが勝つ（設定・既定はあり）</td>
          </tr>
          <tr>
            <th>セイム2</th>
            <td>5枚とも台札のマークで特殊札が無ければ、そのマークの2が勝つ。最初のトリックは除く（設定・既定はあり）</td>
          </tr>
          <tr>
            <th>副官</th>
            <td>指定カードを持つ人。伏せ札にあるか、ナポレオン自身が持っていれば単独</td>
          </tr>
          <tr>
            <th>得点（x＝宣言枚数−11）</th>
            <td>
              副官あり：ナポレオン ±2x・副官 ±x・連合軍 各∓x。単独：ナポレオン ±4x・連合軍 各∓x。合計は毎回0
            </td>
          </tr>
        </tbody>
      </table>

      <h2>コツ</h2>
      <ul>
        <li>
          <strong>副官は自分に無い一番強い札で呼ぶ。</strong>
          オールマイティを持っていなければ♠A、持っていれば正ジャックが定番です
        </li>
        <li>
          <strong>ナポレオンは特殊札から出して切り札を引き出す。</strong>
          切り札が尽きれば、残りのAやKが通ります
        </li>
        <li>
          <strong>味方が取るトリックに得点札を乗せ、相手が取るトリックには出さない。</strong>
          誰が副官かを、出た札から読み合うのがナポレオンの面白さです
        </li>
      </ul>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <h2>他のゲーム</h2>
      <div className="game-grid">
        {publicGames
          .filter((g) => g.slug !== 'napoleon')
          .map((g) => (
            <Link key={g.slug} className="game-card" href={`/${g.slug}/`}>
              <div className="icon" aria-hidden="true">
                <GameIcon name={g.icon} />
              </div>
              <div className="name">{g.name}</div>
              <div className="desc">{g.description}</div>
            </Link>
          ))}
      </div>
    </>
  );
}
