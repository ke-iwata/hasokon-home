import type { Metadata } from 'next';
import Link from 'next/link';
import { publicGames, robotsFor, SITE_URL } from '@/lib/registry';
import { breadcrumbFor, breadcrumbList } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import AdUnit from '@/app/AdUnit';
import GameIcon from '@/app/GameIcon';
import Game from './Game';

// 「将棋」は伝統ゲームの一般名称。アプリ・サービスの名称は表示名にも title にも使わない
// （docs/features/game-shogi.md の着手条件 1。J-PlatPat の確認は運営者のタスクで、済むまで `wip`）。
// 本文は自分の言葉で書く。他団体・他サイト・アプリの名前は出さない（詰将棋と同じ）
const title = '将棋 無料｜CPU対戦（かんたん・ふつう・つよい）と駒落ち';
const description =
  '登録なしでブラウザで指せる将棋。CPUは3段階、先手・後手と駒落ち（香落ち・角落ち・飛車落ち・二枚落ち）を選べます。駒をタップすると動ける先が光り、二歩・打ち歩詰めは理由つきで止めるので、ルールを覚えたての人でも1局指し切れます。棋譜はKIF形式でコピーできます。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/shogi/` },
  robots: robotsFor('shogi'),
};

const faq = [
  {
    q: '二歩はなぜだめ？',
    a: '同じ筋（縦の列）に、成っていない自分の歩を2枚置くことを二歩といい、反則です。歩は前に1マスしか進めない駒なので、同じ筋に何枚も並べて壁を作れないようにする決まりです。と金（成った歩）は数えないので、と金のある筋には歩を打てます。このページでは二歩になる打ち方をすると、指さずに理由を表示します。',
  },
  {
    q: '打ち歩詰めとは？',
    a: '持ち駒の歩を打って、相手の玉を詰ませることです。反則なので指せません。盤上の歩を動かして詰ませる「突き歩詰め」は反則ではありません。また、歩を打って王手をかけること自体は反則ではなく、相手に逃げ道や受けがあれば指せます。',
  },
  {
    q: '千日手になったら？',
    a: '同じ局面（盤の駒・両者の持ち駒・手番がすべて同じ）が4回現れると千日手で、引き分けになります。ただし、一方が王手をかけ続けて同じ局面をくり返した場合（連続王手の千日手）は、王手をかけていた側の負けです。このページでは自動で判定して対局を終えます。',
  },
  {
    q: '駒落ちの並べ方は？',
    a: '強い側（上手）が、平手の並べ方から決まった駒を外して指します。香落ちは上手の左の香（１一の香）、角落ちは角、飛車落ちは飛車、二枚落ちは飛車と角の2枚を外します。駒落ちでは上手が先に指します。このページではCPUが上手、あなたが下手になり、CPUの初手から始まります。',
  },
];

const trail = breadcrumbFor('shogi');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'VideoGame',
      name: '将棋',
      url: `${SITE_URL}/shogi/`,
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

/** 駒の動かし方の表（8 種と成り駒） */
const PIECE_ROWS: { name: string; move: string; promoted: string }[] = [
  { name: '玉（王）', move: 'まわりの8マスに1マスずつ', promoted: '成れない' },
  { name: '飛車', move: '縦・横に、ほかの駒にぶつかるまで何マスでも', promoted: '龍（竜王）：飛車の動き＋斜めに1マス' },
  { name: '角', move: '斜めに、ほかの駒にぶつかるまで何マスでも', promoted: '馬（竜馬）：角の動き＋縦横に1マス' },
  { name: '金', move: '前・斜め前・横・後ろに1マス（斜め後ろには行けない）', promoted: '成れない' },
  { name: '銀', move: '前と斜め4方向に1マス（横と真後ろには行けない）', promoted: '成銀：金と同じ動き' },
  { name: '桂', move: '2マス前の左右どちらかへ跳ぶ（間の駒を飛び越せる）', promoted: '成桂：金と同じ動き' },
  { name: '香', move: '前に、ほかの駒にぶつかるまで何マスでも（後ろには戻れない）', promoted: '成香：金と同じ動き' },
  { name: '歩', move: '前に1マス', promoted: 'と金：金と同じ動き' },
];

/** 関連のゲーム（公開しているものだけ。公開前のページへはリンクしない） */
const RELATED = ['tsume-shogi', 'hasami-shogi', 'chess', 'reversi'];

export default function Page() {
  const related = publicGames.filter((g) => RELATED.includes(g.slug));
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>将棋</h1>
      <p className="lead">
        CPUと指す将棋。<strong>駒をタップすると動ける先が光り</strong>、反則は理由つきで止めます。
      </p>

      <Game />

      <AdUnit position="below-tool" />

      <h2>遊び方</h2>
      <ol>
        <li>CPUの強さ（かんたん・ふつう・つよい）と、先手・後手を選んでスタートを押します。駒落ちで指すときは「手合割」で選びます</li>
        <li>自分の駒をタップすると、動ける先に点（取れる駒は枠）が出ます。行き先をタップすると指せます。PCではドラッグでも動かせます</li>
        <li>取った駒は自分の持ち駒になり、盤の下のボタンから空いているマスに打てます</li>
        <li>相手の玉を、どう逃げても取られる状態（詰み）にしたほうの勝ちです</li>
        <li>「1手もどす」は自分の手とCPUの手を1組戻します。何回でも使えますが、使った対局は戦績に残りません。「投了」で負けを認めて終われます</li>
        <li>「棋譜をコピー（KIF形式）」で、その対局の棋譜を他の将棋ソフトに貼り付けて振り返れます</li>
      </ol>

      <h2>駒の動かし方</h2>
      <p>先手（▲）と後手（△）が同じ20枚（玉1・飛車1・角1・金2・銀2・桂2・香2・歩9）を持って始めます。先手が先に指します。</p>
      <table className="shg-table">
        <thead>
          <tr>
            <th scope="col">駒</th>
            <th scope="col">動き方</th>
            <th scope="col">成ると</th>
          </tr>
        </thead>
        <tbody>
          {PIECE_ROWS.map((r) => (
            <tr key={r.name}>
              <th scope="row">{r.name}</th>
              <td>{r.move}</td>
              <td>{r.promoted}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>成りのルール</h2>
      <p>
        相手の陣地（相手側の3段）に入るとき、その中で動くとき、そこから出るときに、飛車・角・銀・桂・香・歩は「成る」ことができます。成るか成らないかは選べ、このページでは「成る」「成らない」のボタンが出ます。
        ただし、そのままではもう動けなくなる場合（歩・香が一番奥の段へ、桂が奥から2段目までへ進むとき）は必ず成ります。この場合はボタンを出さずに成ります。玉と金は成れません。
      </p>

      <h2>反則（このページでは指せずに理由を出します）</h2>
      <ul>
        <li>
          <strong>二歩</strong>：同じ筋に成っていない自分の歩を2枚置くこと
        </li>
        <li>
          <strong>打ち歩詰め</strong>：持ち駒の歩を打って相手の玉を詰ませること（盤上の歩を動かして詰ませるのは反則ではない）
        </li>
        <li>
          <strong>行き所の無い駒</strong>：持ち駒の歩・香を一番奥の段へ、桂を奥から2段目までへ打つこと（打った後に動けないため）
        </li>
        <li>
          <strong>王手の放置</strong>：自分の玉が取られる状態のままにする手
        </li>
      </ul>
      <p>実際の対局では反則をすると負けになりますが、このページは練習用として、反則の手は指さずに理由を表示します。</p>

      <h2>千日手と持将棋</h2>
      <p>
        <strong>千日手</strong>：同じ局面が4回現れたら引き分けです。王手をかけ続けて同じ局面をくり返した側は負けになります（連続王手の千日手）。
      </p>
      <p>
        <strong>持将棋</strong>：両方の玉が相手の陣地に入り、どちらも詰ませられなくなったときの引き分けです。このページでは点数で数える方法（24点法）を使います。
        盤上と持ち駒の駒を、飛車・角（成ったものも）は5点、それ以外は1点（玉は数えない）で数え、
        <strong>両方の玉が相手の陣地に入っていて、双方24点以上のとき</strong>だけ「持将棋（引き分け）にする」ボタンが出ます。宣言で勝ちを決める方法には対応していません。
      </p>

      <h2>駒落ちとは</h2>
      <p>
        実力に差がある2人が対等に楽しむための、ハンデをつけた指し方です。強い側（上手）が駒を何枚か外して並べ、上手が先に指します。
        外す駒が多いほどハンデが大きく、香落ち → 角落ち → 飛車落ち → 二枚落ち（飛車と角）の順に上手が不利になります。
        このページではCPUが上手、あなたが下手で、どの強さのCPUとも駒落ちで指せます。
      </p>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      {related.length > 0 ? (
        <>
          <h2>将棋盤の遊び・盤のゲーム</h2>
          <ul>
            {related.map((g) => (
              <li key={g.slug}>
                <Link href={`/${g.slug}/`}>{g.name}</Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <h2>他のゲーム</h2>
      <div className="game-grid">
        {publicGames
          .filter((g) => g.slug !== 'shogi')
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
