import type { Metadata } from 'next';
import Link from 'next/link';
import { publicGames, robotsFor, SITE_URL } from '@/lib/registry';
import { breadcrumbFor, breadcrumbList } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import AdUnit from '@/app/AdUnit';
import Game from './Game';
import GameIcon from '@/app/GameIcon';

// 「ババ抜き」「ジジ抜き」は遊びの一般名（docs/features/game-babanuki.md）
const title = 'ババ抜き 無料｜CPU と遊べるトランプ（ジジ抜きも・3〜5人）';
const description =
  'ババ抜きとジジ抜きを、登録不要でブラウザから CPU 3 人と。引く札を選ぶと CPU の顔が変わることも。連勝と勝率を記録します。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/babanuki/` },
  robots: robotsFor('babanuki'),
};

const faq = [
  {
    q: 'ババ抜きとジジ抜きの違いは？',
    a: 'ババ抜きはジョーカーを 1 枚入れた 53 枚で遊び、最後にジョーカーを持っていた人が負けです。ジジ抜きはジョーカーを入れず、52 枚から裏のまま 1 枚を抜いて（ジジ）残りを配ります。ジジと同じ数字の札は 3 枚しか無いので 1 枚が最後まで組にならず、それを持っていた人が負けです。何が抜かれたかは終わるまで分かりません。',
  },
  {
    q: '最初に何を捨てる？（3 枚あるとき）',
    a: '配られた手札から、同じ数字の 2 枚組を全部捨てます。同じ数字が 3 枚あれば 2 枚だけ捨てて 1 枚残し、4 枚あれば 2 組とも捨てます。このゲームでは配った直後に自動で捨てます。',
  },
  {
    q: 'CPU の顔は当てになる？',
    a: '強さによります。「やさしい」はジョーカーを持ち上げられると顔に出やすく、「つよい」は顔に出ません（どの札でも同じように表情が変わるので、顔は手がかりになりません）。「ふつう」はその間で、ときどきだまします。同じ手番で同じ札を持ち上げ直しても、顔は変わりません。',
  },
  {
    q: 'ジョーカーはどこに置くと引かれにくい？',
    a: 'どこに置いても、引かれる確率そのものは同じです。ただし「つよい」CPU は、自分があなたからジョーカーを引いたときの位置を覚えていて、同じ置き方を続けると避けてきます。毎回「シャッフル」すると CPU に読まれにくくなります（数字の札は見やすいように数字順のまま、ジョーカーの位置だけが混ざります）。',
  },
  {
    q: 'ジジ抜きで負けの札を推理するには？',
    a: '画面の捨て札の一覧（A〜K ごとに捨てられた枚数）を見ます。たとえば手元に 7 が 1 枚、捨て札に 7 が 2 枚なら、残りの 1 枚の 7 がジジか、誰かの手札にあります。捨て札が 2 枚以下のまま最後まで動かない数字ほど、ジジの数字の見込みが高くなります。',
  },
  {
    q: '記録は残りますか？',
    a: 'ババ抜きとジジ抜きを分けて、対戦数・勝ち（最下位でない局）・負け・いまの連勝と最高の連勝・ジョーカーを最後まで持たなかった局数が残ります。記録はお使いの端末のブラウザにだけ保存され、サーバーには送られません。',
  },
];

const trail = breadcrumbFor('babanuki');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'VideoGame',
      name: 'ババ抜き（トランプ）',
      url: `${SITE_URL}/babanuki/`,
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

const RELATED = ['doubt', 'daifugo', 'shichinarabe', 'page-one'];

export default function Page() {
  const related = publicGames.filter((g) => RELATED.includes(g.slug));
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <Breadcrumb trail={trail} />

      <h1>ババ抜き</h1>
      <p className="lead">
        CPU 3 人と遊ぶ定番のトランプ。<strong>引く札を持ち上げると CPU の顔が変わる</strong>ことがあります。
        顔色を読んでジョーカーを避け、最後までジョーカーを持っていなければ勝ち。ジジ抜きも遊べます。
      </p>

      <Game />

      <AdUnit position="below-tool" />

      <h2>ババ抜きのルール</h2>
      <ol>
        <li>ジョーカーを 1 枚入れた 53 枚を、全員に配ります（枚数の差は 1 枚まで）。人数は 3〜5 人から選べます</li>
        <li>配られた手札から、同じ数字の 2 枚組を全部捨てます（3 枚あれば 2 枚だけ捨てて 1 枚残す）</li>
        <li>
          順番の人は、<strong>1 つ前の人（上家）の手札から裏のまま 1 枚引きます</strong>。
          引いた札で 2 枚組ができたら捨て、できなければ手札に入れます
        </li>
        <li>手札が 0 枚になった人から順に上がります。<strong>最後にジョーカーを持っていた人が負け</strong>です</li>
      </ol>

      <h2>ジジ抜きのルール</h2>
      <ol>
        <li>ジョーカーを入れない 52 枚から、裏のまま 1 枚を抜いて見えないところに置きます（ジジ）</li>
        <li>残り 51 枚を配り、あとはババ抜きと同じように引いて組を捨てます</li>
        <li>
          ジジと同じ数字の札は 3 枚しか無いので、1 枚が最後まで組になりません。
          <strong>最後にその札を持っていた人が負け</strong>です。終わったら抜いた札を表に返して見せます
        </li>
      </ol>

      <h2>このページの決まり</h2>
      <table>
        <thead>
          <tr>
            <th>場面</th>
            <th>決まり</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>最初の順番</td>
            <td>1 局目はあなたから（あなたが上家の CPU から引く）。2 局目からは前の局の負けの人から</td>
          </tr>
          <tr>
            <td>順番と引く向き</td>
            <td>
              あなた → 下家 → 対面 → 上家 → あなた（画面の 下 → 右 → 上 → 左）。各自、1 つ前の人から引きます。
              あなたは左の上家から引き、右の下家があなたから引きます
            </td>
          </tr>
          <tr>
            <td>3 人・5 人の席</td>
            <td>3 人はあなた・下家・上家（対面なし）。5 人はあなた・下家・対面右・対面左・上家</td>
          </tr>
          <tr>
            <td>上がった人</td>
            <td>抜けて、順番と引く相手を詰めます</td>
          </tr>
          <tr>
            <td>終わり</td>
            <td>負け（最下位）が決まった時点で終わり。順位は上がった順です</td>
          </tr>
          <tr>
            <td>2 人残り</td>
            <td>そのまま続けます（ジジ抜きの最後の 2 人では、ジジの数字が途中で分かることがあります）</td>
          </tr>
          <tr>
            <td>ジジ抜きのジョーカー</td>
            <td>入れません（抜いた 1 枚だけを負けの札にします）</td>
          </tr>
        </tbody>
      </table>

      <h2>遊び方</h2>
      <ul>
        <li>
          あなたの番では、上家の札を<strong>1 回押すと持ち上がり、もう 1 回押すと引きます</strong>。
          持ち上げたときに CPU の顔が変わることがあります（マウスを重ねただけでは変わりません）。
          キーボードは ←→ で選び Enter で引けます
        </li>
        <li>
          ジョーカーを持っているときは、「左へ」「右へ」やドラッグでジョーカーの置き場所を変えたり、
          「シャッフル」で混ぜたりできます。CPU（つよい）は置き方のくせを読みます
        </li>
        <li>画面の捨て札の一覧で、A〜K がそれぞれ何枚捨てられたかが分かります</li>
        <li>設定は人数（3／4／5）・ババ抜き／ジジ抜き・CPU の強さ（やさしい／ふつう／つよい）の 3 つです</li>
      </ul>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      {related.length > 0 && (
        <>
          <h2>ほかのトランプ</h2>
          <div className="game-grid">
            {related.map((g) => (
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
      )}

      <h2>他のゲーム</h2>
      <div className="game-grid">
        {publicGames
          .filter((g) => g.slug !== 'babanuki' && !RELATED.includes(g.slug))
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
