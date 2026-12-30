import type { Metadata } from 'next';
import Link from 'next/link';
import { publicGames, robotsFor, SITE_URL } from '@/lib/registry';
import { breadcrumbFor, breadcrumbList } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import AdUnit from '@/app/AdUnit';
import Game from './Game';
import GameIcon from '@/app/GameIcon';

// 仕様: docs/features/game-domino.md
// 「ドミノ」「ドロー」「ブロック」は牌をつなぐ伝統的な遊びの一般名。
// 日本では「ドミノ倒し」の印象が強いので、リードの最初で「つないで遊ぶゲーム」と書く（検索語のずれへの手当て）
const title = 'ドミノ 無料｜牌をつなぐテーブルゲーム（CPU対戦・ドロー／ブロック）';
const description =
  '無料のドミノ（ドロー／ブロック）。0〜6の目の牌28枚を、場の両端の目に合わせてつないでいく世界の定番テーブルゲームです。CPU 1〜3人と100点先取で対戦。出せる牌と置ける端が光るので初めてでも遊べます。CPUは3段階。インストール不要・登録不要でスマホ対応。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/domino/` },
  robots: robotsFor('domino'),
};

const faq = [
  {
    q: 'ドミノは並べて倒す遊びではないの？',
    a: '並べた牌を次々に倒していく遊びは「ドミノ倒し」と呼ばれる別の遊び方です。ドミノはもともと、点の目が描かれた牌を同じ目どうしでつないでいくテーブルゲームで、英語圏や中南米、アジアで広く遊ばれています。このページのドミノは、つないで遊ぶほうです。',
  },
  {
    q: 'ドローとブロックの違いは？',
    a: '出せる牌が無いときの扱いだけが違います。ドローでは、出せる牌が来るまで山から1枚ずつ引きます（山が尽きたらパス）。ブロックでは山から引かず、すぐにパスします。ブロックは手札が増えないぶん、手詰まりで終わりやすく、読み合いの色が濃くなります。どちらにするかはゲームの始めに選べます。',
  },
  {
    q: 'ゾロ目（ダブル）はどう置く？',
    a: '6-6 や 3-3 のように両側が同じ目の牌がゾロ目（ダブル）です。ほかの牌と同じく、その目の端につなぎます。場では向きを横にして置くので、ひと目でゾロ目と分かります。つないだあとも外側に出る目は変わりません。このページでは、ゾロ目から枝分かれさせる遊び方（スピナー）は使いません。',
  },
  {
    q: '全員が出せなくなったら？',
    a: '全員が続けてパスし、誰も牌を出せなくなった状態を「手詰まり」と呼び、そこでその回は終わりです。残っている牌の目の合計がいちばん少ない人の勝ちで、ほかの人との差の合計が得点になります。いちばん少ない人が2人以上いたら、その回は誰にも得点が入りません。',
  },
  {
    q: '得点の数え方は？',
    a: '手札を出し切って上がった人に、相手全員の残り牌の目の合計が入ります（6-4 が残っていれば10点）。手詰まりの回は、残りの目がいちばん少ない人に、ほかの人との差の合計が入ります。これをくり返し、先に100点（設定で50点・150点）に届いた人がゲームの勝ちです。',
  },
  {
    q: '強くなるコツは？',
    a: '大きい目の牌は、負けたときにそのまま相手の得点になるので早めに出します。相手が山から引いたりパスしたりしたときの両端の目を覚えておき、その目を端に残すと、相手は続けて出せなくなります。また自分の手札に多い目を端に残すと、次の手番も出しやすくなります。',
  },
];

const trail = breadcrumbFor('domino');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'VideoGame',
      name: 'ドミノ',
      url: `${SITE_URL}/domino/`,
      gamePlatform: 'Web Browser',
      applicationCategory: 'Game',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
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
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>ドミノ</h1>
      <p className="lead">
        並べて倒すのではなく、<strong>牌をつないで遊ぶ</strong>
        世界の定番テーブルゲーム。0〜6の目の牌を、場の両端の目に合わせてつなぎます。CPU 1〜3人と100点先取。
      </p>

      <Game />

      <AdUnit position="below-tool" />

      <h2>遊び方</h2>
      <ol>
        <li>牌は 0-0 から 6-6 までの28枚。2人なら7枚、3〜4人なら5枚ずつ配り、残りは山にします</li>
        <li>
          1回目は、いちばん大きいゾロ目（6-6 → 5-5 → …）を持つ人がその牌から出します。
          誰も持っていなければ、目の合計がいちばん大きい牌から始めます
        </li>
        <li>手番では、場の両端どちらかの目と同じ目を持つ牌を1枚つなぎます。光っている牌が出せる牌です</li>
        <li>
          置ける端が2つあるときは、両端に出る「ここ」を押して選びます（牌を端までドラッグしても置けます）
        </li>
        <li>
          出せる牌が無いときは、<strong>ドロー</strong>
          なら「山から引く」で1枚ずつ引き、
          <strong>ブロック</strong>なら「パス」します
        </li>
        <li>手札を出し切った人の上がり。相手全員の残り牌の目の合計が得点です</li>
        <li>全員が出せなくなったら「手詰まり」。残りの目がいちばん少ない人の勝ちです</li>
        <li>回をくり返して、先に100点先取した人がゲームの勝ちです（50点・150点も選べます）</li>
      </ol>

      <h2>ルールのまとめ</h2>
      <table>
        <thead>
          <tr>
            <th>場面</th>
            <th>決まり</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>2回目以降の最初の人</td>
            <td>前の回に上がった人（手詰まりならその回の勝者）が、好きな牌から出す</td>
          </tr>
          <tr>
            <td>ゾロ目</td>
            <td>横向きに置く。枝分かれ（スピナー）はしない</td>
          </tr>
          <tr>
            <td>ドロー</td>
            <td>出せるまで山から1枚ずつ引く。引いた牌が出せても、出すのは自分で選ぶ。山が尽きたらパス</td>
          </tr>
          <tr>
            <td>ブロック</td>
            <td>山から引かずにパス</td>
          </tr>
          <tr>
            <td>上がり</td>
            <td>相手全員の残り牌の目の合計が得点</td>
          </tr>
          <tr>
            <td>手詰まり</td>
            <td>残りの目がいちばん少ない人に、ほかの人との差の合計。同点ならその回は得点なし</td>
          </tr>
        </tbody>
      </table>

      <h2>CPUの強さ</h2>
      <ul>
        <li>
          <strong>かんたん</strong>：出せる牌から無作為に選びます
        </li>
        <li>
          <strong>ふつう</strong>
          ：目の合計が大きい牌から出し、負けたときの失点を減らします
        </li>
        <li>
          <strong>つよい</strong>
          ：ふつうに加えて、相手が山から引いたりパスしたりしたときの端の目を覚え、
          その目を端に残します。自分の手札に多い目も端に残して、出し続けられるようにします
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
          .filter((g) => g.slug !== 'domino')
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
