import type { Metadata } from 'next';
import Link from 'next/link';
import { publicGames, robotsFor, SITE_URL } from '@/lib/registry';
import { breadcrumbFor, breadcrumbList } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import AdUnit from '@/app/AdUnit';
import GameIcon from '@/app/GameIcon';
import Game from './Game';
import { DIGIT_LINES, DIGIT_MASKS, digitSticks, SAFETY_NOTE } from '@/lib/matchbou';
import { MATCHBOU_DATA } from '@/lib/matchbou-puzzles';

/**
 * マッチ棒パズルのページ。
 *
 * 仕様: docs/features/game-matchbou-puzzle.md の「出し方（ページ・SEO）」
 *
 * 問題数・数字の本数は**データと表から引く**（本文に数字を書き写さない）。
 * 既存アプリの見た目・問題を写さない（仕様書の「名称と権利」）。
 */

const total = Object.values(MATCHBOU_DATA).reduce((s, list) => s + list.length, 0);
const kantanCount = MATCHBOU_DATA.kantan.length;

const title = 'マッチ棒パズル｜1本動かして式を正しく・無料の脳トレ（今日の1問・印刷）';
const description =
  'まちがった式のマッチ棒を1本動かして、正しい式にする脳トレパズル。かんたん〜おにの4段、答えが1つの問題だけ。今日の1問と、A4 に印刷できる問題・答えつき。インストール不要で無料';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/matchbou/` },
  robots: robotsFor('matchbou'),
};

const faq = [
  {
    q: '数字の形は？',
    a: `数字は7本の位置（上・右上・右下・下・左下・左上・中）で表し、形はこのページの図のとおりに固定しています。1は${digitSticks(1)}本（右上・右下）、7は${digitSticks(7)}本（上・右上・右下）、9は${digitSticks(9)}本（下あり）、6も${digitSticks(6)}本（上あり）です。`,
  },
  {
    q: '＋を−にしてもいい？',
    a: 'いいです。＋の縦の棒を動かす（取る）と−になり、−に縦の棒を置くと＋になります。＝は動かせません。縦の棒だけが残った記号は1とは読みません。',
  },
  {
    q: '答えが2つ以上ある問題は？',
    a: '出題しません。全問について、決まりどおりの動かし方をすべて試して、できあがる正しい式がちょうど1つのものだけを選んでいます。同じ正しい式に2通りの動かし方で行けるときは、どちらでも正解です。',
  },
  {
    // 迷路と同じ扱い（docs/features/game-meiro.md の「印刷物の配布と規約」）。配布の可否は運営者の
    // 確認待ちなので、確認が取れるまでは**家庭内での利用**までにとどめ、配布には触れない。
    // 迷路の答えを書き換える PR で、ここも同じ文言にそろえる
    q: '印刷して配ってもいい？',
    a: 'ご家庭で遊ぶために印刷してお使いください。印刷には広告やボタンは入らず、問題12問と答え、名前と日付を書く欄、ページの場所（hasokon.com/games/matchbou/）だけが出ます。',
  },
];

const trail = breadcrumbFor('matchbou');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'VideoGame',
      name: 'マッチ棒パズル',
      url: `${SITE_URL}/matchbou/`,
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

/** 0〜9 の形の図（ルール欄） */
function DigitChart() {
  return (
    <div className="mb-digits" role="img" aria-label="0から9の数字の形。0は6本、1は2本、2は5本、3は5本、4は4本、5は5本、6は6本、7は3本、8は7本、9は6本">
      {DIGIT_MASKS.map((mask, d) => (
        <figure key={d} className="mb-digit">
          <svg viewBox="-8 -8 56 92" aria-hidden="true">
            {DIGIT_LINES.map(([x1, y1, x2, y2], seg) =>
              (mask >> seg) & 1 ? (
                <line key={seg} className="mb-digit-on" x1={x1} y1={y1} x2={x2} y2={y2} />
              ) : (
                <line key={seg} className="mb-digit-off" x1={x1} y1={y1} x2={x2} y2={y2} />
              ),
            )}
          </svg>
          <figcaption>
            {d}（{digitSticks(d)}本）
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>マッチ棒パズル</h1>
      <p className="lead">
        まちがった式のマッチ棒を<strong>1本動かして</strong>、正しい式にする脳トレです。答えは必ず1つ。
      </p>

      <Game />

      <AdUnit position="below-tool" />

      <h2>遊びかた</h2>
      <ol>
        <li>
          式の棒を押して<strong>つまみ</strong>ます（色が変わって持ち上がります）
        </li>
        <li>
          点線で出る<strong>空いている位置</strong>を押すと、そこに置けます。つまんだ棒をもう一度押すと戻します
        </li>
        <li>
          決まりの本数を動かしたところで判定します。正しければ<strong>せいかい</strong>、
          まちがいなら「いま読める式」を出すので、「元に戻す」で何度でもやり直せます
        </li>
      </ol>
      <p>
        PC ではドラッグでも動かせます。キーボードでは Tab で棒と空き位置を順に選び、Enter でつまむ・置くができます。
        困ったら<strong>ヒント①</strong>（形が変わる記号を囲む）、<strong>ヒント②</strong>（動かす棒を光らせる）を使えます。
      </p>

      <h2>ルール</h2>
      <ul>
        <li>
          式は <strong>「数 ＋ 数 ＝ 数」か「数 − 数 ＝ 数」</strong>。数字の形は下の図で固定です
        </li>
        <li>
          ＋は2本（横・縦）、−は1本（横）、＝は2本。<strong>＝は動かせません</strong>
        </li>
        <li>
          棒を置けるのは数字の7か所と記号の2か所だけです。<strong>数字を空にしたり、新しい桁を作ったりはできません</strong>
        </li>
        <li>数字の頭に 0 は付けられません（07 は無効）。−を負の符号としては読みません</li>
        <li>縦の棒だけが残った記号は 1 とは読みません</li>
      </ul>
      <DigitChart />

      <h2>4つの段と問題の種類</h2>
      <ul>
        <li>
          <strong>かんたん</strong>：1桁どうしの式で、1本動かす（{kantanCount}問）
        </li>
        <li>
          <strong>ふつう</strong>：2桁を含む式で、1本動かす・<strong>1本取る</strong>・<strong>1本足す</strong>。
          取る・足すの問題では、式の横（スマホでは下）に<strong>棒置き場</strong>が出ます
        </li>
        <li>
          <strong>むずかしい</strong>：2桁を含む式で、<strong>ちょうど2本</strong>動かす（1本だけでは正しくならない問題だけ）
        </li>
        <li>
          <strong>おに</strong>：2桁 ○ 2桁 ＝ 2桁で、2本動かす。手が遠いものを選んでいます
        </li>
      </ul>
      <p>
        問題は全部で{total}問。すべてこのサイトの生成器で作り、決まりどおりの動かし方を総当たりで確かめて、
        <strong>答えが1つの問題だけ</strong>を出しています。動かした本数は「始めと終わりの差」で数えるので、
        同じ棒を何度動かしても、元の位置に戻せば 0 本です。
      </p>

      <h2>今日の1問・練習・印刷</h2>
      <p>
        <strong>今日の1問</strong>は日本時間の日付で段ごとに1問決まり、0時に替わります。同じ日に開いた人には全員同じ問題が出ます。
        解いた日・手数・ヒントの回数はお使いの端末のブラウザにだけ残ります（サーバーには送りません）。
        <strong>練習</strong>は段ごとに順番に出て、解いた問題は飛ばします。
      </p>
      <p>
        「印刷する」で、いまの段の問題を <strong>A4 縦1枚に12問</strong>、2枚目に答えを印刷できます。
        答えは白黒でもわかるように、元の位置を<strong>点線</strong>、動かした先を<strong>太線</strong>にして矢印で結んでいます。
      </p>
      <p className="mb-safety">{SAFETY_NOTE}</p>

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
          .filter((g) => g.slug !== 'matchbou')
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
