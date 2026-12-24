import type { Metadata } from 'next';
import Link from 'next/link';
import { publicGames, robotsFor, SITE_URL } from '@/lib/registry';
import { breadcrumbFor, breadcrumbList } from '@/lib/jsonld';
import { YAKU_TABLE } from '@/lib/mahjong-yaku';
import Breadcrumb from '@/app/Breadcrumb';
import AdUnit from '@/app/AdUnit';
import Game from './Game';
import GameIcon from '@/app/GameIcon';

// 仕様: docs/features/game-mahjong-yonin.md の「ページの構成」。
// 「麻雀」は遊びの一般名。特定の麻雀ゲーム・サービスの名前・キャラクター・画面は使わない。
// 点数を円に換算する・精算する機能は持たない（賭けの道具にしない。「送らない・残さない」）。
// 和了の画面から tools の点数計算へのリンクは、tools の `mahjong-tensu` が `public` になってから足す
// （2026-12-24 時点で `wip`。公開ページから noindex のページへリンクしない）
const title = '麻雀 無料｜CPU対戦（4人打ち・東風戦／半荘）登録なし・役と点数の自動計算つき';
const description =
  '無料の麻雀（4人打ち）。CPU 3人と東風戦・半荘戦を打てます。強さは かんたん・ふつう・つよい の3段階。役・符・点数は自動で計算し、和了のたびに役と符の内訳を1枚で見せます。待ち牌・シャンテン数・役なしの警告を出す初心者モードつき。登録不要・インストール不要で、スマホ・パソコンのブラウザですぐ遊べます。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/mahjong/` },
  robots: robotsFor('mahjong'),
};

const faq = [
  {
    q: '登録やダウンロードは必要ですか？',
    a: '要りません。ページを開けばすぐにCPU 3人と打てます。対局の内容や成績はこの端末のブラウザの中だけに保存し、サーバーには送りません。',
  },
  {
    q: 'どんなルールですか？',
    a: '一般にリーチ麻雀と呼ばれる標準的なルールです。持ち点25,000点・30,000点返し、喰いタンあり・後付けあり・赤ドラ各1枚（なしも選べます）・一発・裏ドラ・槓ドラあり。流局はノーテン罰符3,000点、九種九牌の途中流局あり。親は和了かテンパイで連荘し、本場は1本300点です。0点を割ると終わる飛びもあります（切り替えられます）。',
  },
  {
    q: '初心者モードでは何が出ますか？',
    a: '打つ候補のうち一番テンパイに近づく牌に、受け入れ枚数（引くとテンパイに近づく牌の残り枚数）を出します。テンパイすると待ち牌と残り枚数を、役が無いときは「役なし（ロンできません）」を、フリテンのときはその旨を出します。他家が立直したら「現物」「スジ」の印も付けますが、これは目安で、安全の保証ではありません。鳴ける場面では「鳴くと門前の役がなくなります」と確かめてから鳴きます。',
  },
  {
    q: '点数はどう数えますか？',
    a: '符と翻から計算します。符は副底20符に、門前ロンの10符・ツモの2符・刻子や槓子・役牌の雀頭・嵌張や辺張や単騎の待ちを足して10符単位に切り上げます。平和のツモは20符、七対子は25符です。翻は役とドラの合計で、5翻で満貫、6翻で跳満、8翻で倍満、11翻で三倍満、13翻以上で数え役満です。和了の画面に、その手の符の内訳と役の一覧が出ます。',
  },
  {
    q: '途中でページを閉じたらどうなりますか？',
    a: '次に開いたとき、その局の始まりから再開します。保存しているのは点数・局・本場・供託とその局の山の作り方だけなので、配牌はまったく同じになります。再読み込みで配牌を引き直すことはできません。',
  },
  {
    q: 'CPUの強さの違いは？',
    a: '「かんたん」はテンパイに近づく牌をそのまま選び、鳴かずに立直します。「ふつう」は受け入れ枚数が多くなる牌を選び、役牌や断么九で鳴き、他家の立直には手が遠ければ現物から降ります。「つよい」はさらにドラや役牌の対子を残し、自分の手の進み具合と相手の立直の数・親かどうかで押し引きを決めます。CPUは他の人の手牌や山の中身を見ずに打ちます。',
  },
];

const trail = breadcrumbFor('mahjong');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'VideoGame',
      name: '麻雀（4人打ち）',
      url: `${SITE_URL}/mahjong/`,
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

/** 「他のゲーム」で先に並べる、客層の近いもの */
const RELATED = ['mahjong-solitaire', 'hanafuda-koikoi'];

export default function Page() {
  const others = publicGames.filter((g) => g.slug !== 'mahjong');
  const ordered = [
    ...others.filter((g) => RELATED.includes(g.slug)),
    ...others.filter((g) => !RELATED.includes(g.slug)),
  ];
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <Breadcrumb trail={trail} />

      <h1>麻雀（4人打ち）</h1>
      <p className="lead">
        CPU 3人と打つ4人打ちの麻雀。<strong>役・符・点数は自動で、和了のたびに内訳を1枚で</strong>見せます。
        東風戦・半荘戦、強さは3段階。待ち牌とシャンテン数を出す初心者モードつき。
      </p>

      <Game />

      <AdUnit position="below-tool" />

      <h2>遊び方</h2>
      <ol>
        <li>「スタート」を押すと東1局が始まります。自分の番では牌が1枚増えるので、要らない牌を1枚選んで打ちます</li>
        <li>4つの面子（順子か刻子）と1つの雀頭をそろえ、役が1つ以上あれば和了りです。自分で引いたら「ツモ」、他の人の捨て牌なら「ロン」</li>
        <li>他の人の捨て牌で面子ができるときは「ポン」「チー」「カン」のボタンが出ます。鳴かないなら「鳴かない」</li>
        <li>鳴かずにテンパイしたら「リーチ」で立直できます（1,000点を供託）。立直のあとは引いた牌をそのまま打ちます</li>
        <li>東風戦は東1局〜東4局、半荘戦は南4局まで。最後に点数の多い順で順位が決まります</li>
      </ol>

      <h2>ルール</h2>
      <ul>
        <li>東風戦（初期設定）・半荘戦。持ち点25,000点・30,000点返し（順位だけを表示し、ウマはありません）</li>
        <li>赤ドラ（五萬・五筒・五索 各1枚。牌の角に「赤」の印）・喰いタン・飛びは「ルール」で切り替えられます</li>
        <li>流局はノーテン罰符3,000点。九種九牌で途中流局にできます。本場は300点</li>
        <li>同じ牌で2人がロンしたときは、打った人の下家に近いほうだけが和了ります（頭ハネ）</li>
        <li>自分の捨て牌に待ちがある・ロンを見逃した直後・立直後にロンを見逃した、のどれかはフリテンでロンできません（ツモは可）</li>
      </ul>

      <h2>役の一覧</h2>
      <p>一般にリーチ麻雀の標準とされる役だけを数えます（ローカル役はありません）。かっこ内は鳴いたときの翻（喰い下がり）です。</p>
      <table className="mjy-yaku-table">
        <thead>
          <tr>
            <th>役</th>
            <th>翻</th>
            <th>条件</th>
          </tr>
        </thead>
        <tbody>
          {YAKU_TABLE.map((y) => (
            <tr key={y.name}>
              <td>{y.name}</td>
              <td>{y.han}</td>
              <td>{y.note}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>点数の数え方の要点</h2>
      <ul>
        <li>符：副底20符＋門前ロン10符／ツモ2符＋刻子・槓子（么九牌と暗は倍）＋役牌の雀頭2符＋嵌張・辺張・単騎の待ち2符。10符単位に切り上げ</li>
        <li>平和のツモは20符、七対子は25符で固定。鳴いて符が20符のままのロンは30符</li>
        <li>翻：役とドラ・赤ドラ・裏ドラの合計。5翻 満貫・6〜7翻 跳満・8〜10翻 倍満・11〜12翻 三倍満・13翻以上 数え役満</li>
        <li>同じ手で面子の分け方が2通り以上あるときは、点数が高くなる分け方で数えます（高点法）</li>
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
        {ordered.map((g) => (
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
