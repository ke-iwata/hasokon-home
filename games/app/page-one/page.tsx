import type { Metadata } from 'next';
import Link from 'next/link';
import { publicGames, robotsFor, SITE_URL } from '@/lib/registry';
import { breadcrumbFor, breadcrumbList } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import AdUnit from '@/app/AdUnit';
import Game from './Game';
import GameIcon from '@/app/GameIcon';
import { PENALTY } from '@/lib/page-one';

// ページワンは日本で古くから遊ばれているトランプ遊びの一般名（docs/features/game-page-one.md）。
// ルールは Wikibooks「トランプ/ページワン」に沿い、当サイトで決めた点は「当サイトの決まり」の表に全部並べる。
// 名称の J-PlatPat 確認は `public` にする前の運営者のタスク（登録があれば表示名を変える）
const title = 'ページワン 無料｜同じマークを出し合うトランプ（CPU対戦・2〜4人）';
const description =
  '無料で遊べるトランプの「ページワン」。場と同じマークの札を出し合い、一番強い札を出した人が次の親。出せなければ山札から引き、残り1枚になる札を出すときは「ページワン！」。言い忘れると5枚引きます。CPUは3段階で2〜4人。インストール不要・登録不要でスマホ対応、成績はこの端末に保存されます。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/page-one/` },
  robots: robotsFor('page-one'),
};

const faq = [
  {
    q: 'ページワンはいつ言うのですか？',
    a: '手札が残り2枚のとき、残り1枚になる札を出す直前に言います。このページでは、残り2枚で自分の番になり出せる札があるときだけ、手札の上に「ページワン！」のボタンが出ます。ボタンを押してから札を出してください。出せずに山札から引く場面ではボタンは出ません。',
  },
  {
    q: 'ページワンを言い忘れるとどうなりますか？',
    a: `言い忘れたまま残り1枚になる札を出すと、その場で山札から${PENALTY}枚引きます（山札が足りなければ流した札を混ぜ、それでも足りなければある分だけ）。CPUもときどき言い忘れます（「やさしい」は4回に1回、「ふつう」は10回に1回、「つよい」は言い忘れません）。罰の枚数を「場の札を全部」とする遊び方もありますが、このページは${PENALTY}枚です。`,
  },
  {
    q: '出せる札が無いときはどうしますか？',
    a: '場のマークの札もジョーカーも無いときは、出せる札が来るまで山札から1枚ずつ引きます。引いた札は手札に入れ、出せる札が来たらそれを出します（必要以上には引きません）。山札が尽きたら流した札を混ぜて山札にします。山札も流した札も空で出せる札が無いときはパスして、次の人の番になります。',
  },
  {
    q: 'ジョーカーは何に使えますか？',
    a: 'ジョーカーはいつでも出せて、一番強い札です（A より強い）。場のマークの札が無いときに山札を引き続けずに済む保険になり、上がる直前の決め手にもなります。親がジョーカーで始めたときは、次の人は何でも出せて、その札のマークが場のマークになります。同じ巡にジョーカーが2枚出たら、先に出したほうが強いとします。',
  },
  {
    q: 'アメリカンページワンとの違いは？',
    a: 'アメリカンページワンは、同じ数字の札でも出せたり、8・2・J などに「次の人に引かせる」「マークを変える」といった特別な働きがあるゲームで、Wikibooks でも別の項目になっています。このページは特別な札の無い、もとのページワンです。場のマークの札（かジョーカー）だけを出せて、一番強い札を出した人が次の親になります。',
  },
  {
    q: '記録は残りますか？',
    a: '2人・3人・4人のそれぞれで、勝ち（1位）の数と対戦数、1位で上がったときの手番の数の最少が残ります。手番は札を出すかパスするたびに1つ数えます（山札を引くのは同じ手番の中）。記録はお使いの端末のブラウザにだけ保存され、サーバーには送られません。',
  },
];

const trail = breadcrumbFor('page-one');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'VideoGame',
      name: 'ページワン（トランプ）',
      url: `${SITE_URL}/page-one/`,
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

const HOUSE_RULES: { scene: string; ours: string; wikibooks: string }[] = [
  {
    scene: '最初の親',
    ours: '最初の局は遊ぶ人、以降は前の局の上がりの次の人（1局目をすぐ始めるため）',
    wikibooks: '全員が山札から1枚引き、一番強い数字の人',
  },
  {
    scene: '親がジョーカーで始めた',
    ours: '次の人は何でも出せ、その札のマークを場のマークにする。強さは最初のジョーカーが一番',
    wikibooks: '記載なし',
  },
  { scene: 'ジョーカーが2枚出た巡', ours: '先に出したほうが強い', wikibooks: '記載なし' },
  {
    scene: '詰んだとき（出せる札が無く、山札も流した札も空）',
    ours: 'パスして次の人へ。パスした人がいても、その巡の一番強い札の人が次の親',
    wikibooks: '記載なし',
  },
  {
    scene: '1位で終わるときの2位以下',
    ours: '残り枚数の少ない順。同じ枚数なら1位の次の席から順',
    wikibooks: '記載なし',
  },
  {
    scene: '宣言の時期と罰',
    ours: `残り1枚になる札を出すときに宣言、忘れたら${PENALTY}枚（山札が足りなければある分だけ）`,
    wikibooks: '同じ',
  },
];

export default function Page() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <Breadcrumb trail={trail} />

      <h1>ページワン</h1>
      <p className="lead">
        <strong>場と同じマークの札</strong>を出し合い、一番強い札を出した人が次の親。
        出せなければ山札から引き、残り1枚になるときは「ページワン！」。CPUと遊ぶ日本の定番トランプです。
      </p>

      <Game />

      <AdUnit position="below-tool" />

      <h2>遊び方</h2>
      <ol>
        <li>52枚とジョーカー2枚を使います。1人7枚ずつ配り（設定で5枚も選べます）、残りを山札にします</li>
        <li>親が好きな札を1枚出します</li>
        <li>
          次の人からは順に、<strong>場の最初の札と同じマーク</strong>の札か<strong>ジョーカー</strong>を1枚出します
        </li>
        <li>
          出せる札が無いときは、出せる札が来るまで<strong>山札から1枚ずつ引き</strong>、来たらそれを出します。
          山札が尽きたら流した札を混ぜて山札にします
        </li>
        <li>全員が1枚ずつ出したら場を流し、<strong>一番強い札を出した人が次の親</strong>になります</li>
        <li>
          手札が残り1枚になる札を出すときは「<strong>ページワン</strong>」を宣言します。
          言い忘れたら山札から{PENALTY}枚引きます
        </li>
        <li>
          最初に手札が無くなった人が1位です。2位以下は残り枚数の少ない順に決めます
          （設定で、最後の1人まで上がるまで続けることもできます）
        </li>
      </ol>

      <h2>強さの順</h2>
      <p>
        <strong>ジョーカー ＞ A ＞ K ＞ Q ＞ J ＞ 10 ＞ 9 ＞ … ＞ 3 ＞ 2</strong>。
        場のマークは全員が同じなので、比べるのは数字の強さだけです。ジョーカーが2枚出た巡は、先に出したほうが強いとします。
      </p>

      <h2>ページワンの宣言と罰</h2>
      <ul>
        <li>残り2枚で自分の番になり、出せる札があるときだけ「ページワン！」のボタンが出ます</li>
        <li>ボタンを押してから札を出すと宣言したことになり、そのまま残り1枚になります</li>
        <li>押さずに出すと「ページワンを言い忘れました」と出て、その場で{PENALTY}枚引きます</li>
        <li>残り1枚の人は、名前の横に「ページワン」の札が付きます</li>
      </ul>

      <h2>当サイトの決まり</h2>
      <p>
        ルールは Wikibooks「トランプ/ページワン」に沿っています。Wikibooks と違う点・Wikibooks に書かれていない点を、すべてここに並べます。
      </p>
      <table>
          <thead>
            <tr>
              <th>場面</th>
              <th>当サイトの決まり</th>
              <th>Wikibooks</th>
            </tr>
          </thead>
          <tbody>
            {HOUSE_RULES.map((r) => (
              <tr key={r.scene}>
                <td>{r.scene}</td>
                <td>{r.ours}</td>
                <td>{r.wikibooks}</td>
              </tr>
            ))}
          </tbody>
      </table>

      <h2>ローカルルールの違い</h2>
      <ul>
        <li>
          <strong>アメリカンページワン</strong>：同じ数字でも出せる・「8で切る」「2で2枚引かせる」などの特別な札があるゲームです。
          別のゲームとして扱い、このページには入れていません
        </li>
        <li>
          <strong>宣言の時期</strong>：残り2枚のときに宣言する遊び方もあります。このページは「残り1枚になる札を出すとき」です
        </li>
        <li>
          <strong>罰の枚数</strong>：言い忘れたら場の札を全部もらう遊び方もあります。このページは山札から{PENALTY}枚です
        </li>
        <li>設定で変えられるのは「配る枚数（5枚・7枚）」と「順位を最後まで決めるか」の2つです</li>
      </ul>

      <h2>コツ</h2>
      <ul>
        <li>
          <strong>親を取りに行くか、弱い札を捨てるか。</strong>
          強い札で親を取れば好きなマークから始められますが、弱い札を先に処理して強い札を温存する手もあります
        </li>
        <li>
          <strong>ジョーカーは保険と決め手。</strong>
          出せない場面で山札を引き続けるのを防げますが、上がる直前まで残しておくと確実に親を取れます
        </li>
        <li>
          <strong>親になったら、自分が多く持つマークから。</strong>
          他の人がそのマークを持っていなければ山札から引かせられます。少ないマークを先に片づけるのも手です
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
          .filter((g) => g.slug !== 'page-one')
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
