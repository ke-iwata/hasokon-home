import type { Metadata } from 'next';
import Link from 'next/link';
import { publicGames, robotsFor, SITE_URL } from '@/lib/registry';
import { breadcrumbFor, breadcrumbList } from '@/lib/jsonld';
import { PUZZLES } from '@/lib/tangram-puzzles';
import Breadcrumb from '@/app/Breadcrumb';
import AdUnit from '@/app/AdUnit';
import GameIcon from '@/app/GameIcon';
import Game from './Game';

/**
 * タングラムのページ。
 *
 * 仕様: docs/features/game-tangram.md
 *
 * - 問題数は手で書かず、お題のデータの件数（`PUZZLES.length`）から組み立てる
 * - 「ようじ」の段があるので、本文は**保護者向け**に書く（迷路の「子ども向けと広告」と同じ扱い）
 * - 印刷物の配布は迷路の決定（案 a / 案 b）に従う。いまは案 (b)：**家庭内での利用まで**。
 *   「配ってよい」「保育・教室で使える」には触れない
 * - 知育の効果は断定しない
 */

const COUNT = PUZZLES.length;

const title = `タングラム（無料・印刷できる図形パズル）— 幼児から大人まで${COUNT}問`;
const description = `無料のタングラム。7まいの板を回して・裏返して、影（シルエット）にすき間なく並べる図形パズルです。自前のお題${COUNT}問（どうぶつ・のりもの・ひと・もの・もじ・すうじ・かたち）、線つきの「ようじ」から影だけの「むずかしい」まで4段、今日の1問、ヒントつき。お題と型紙はA4に印刷できます。インストール不要。`;

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/tangram/` },
  robots: robotsFor('tangram'),
};

const faq = [
  {
    q: '印刷したお題は使ってよいですか？',
    a: 'ご家庭で、お子さんと遊ぶために印刷してお使いください。「印刷する」で、お題（最大6問）・こたえ・板の型紙がA4に出ます。広告やボタンは紙に出ず、ページの場所（hasokon.com/games/tangram/）だけが入ります。',
  },
  {
    q: '答えと違う並べ方でも正解になりますか？',
    a: 'なります。判定しているのは「影がすべて覆われ、はみ出しも板どうしの重なりもないこと」だけで、並べ方は問いません。同じ形の板（大きい三角2まい、小さい三角2まい）を入れかえても、別の並べ方で同じ影ができても正解です。',
  },
  {
    q: '板がうすく表示されるのはなぜですか？',
    a: '吸い付いていない（置いていない）板です。板の角を、影の角かほかの板の角に近づけると、角どうしがぴったり重なる位置に吸い付いて、濃い色になります。うすい板は、影を覆っていないものとして扱います。',
  },
  {
    q: '「むずかしい」は何が違いますか？',
    a: '影だけが出て、板の色が全部同じになり、答えの位置への吸い付きがなくなります。角どうしの吸い付きはどの段にもあるので、正しい位置に置けば、ぴったり収まります。ようじ・かんたん・ふつうでは、答えの位置と向きに近づけるとそこへ吸い付きます。',
  },
  {
    q: '広告は印刷されますか？',
    a: '印刷されません。紙に出るのはお題・こたえ・型紙と、名前と日付を書く欄、ページの場所だけです。お題の影は黒、型紙は線だけなので、インクもあまり使いません。',
  },
];

const trail = breadcrumbFor('tangram');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'VideoGame',
      name: 'タングラム',
      url: `${SITE_URL}/tangram/`,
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

      <h1>タングラム</h1>
      {/* リード文は1行に収める（2行にすると盤が画面の外へ出る） */}
      <p className="lead">7まいの板で影の形を作る図形パズル。</p>

      <Game />

      <AdUnit position="below-tool" />

      <h2>遊びかた</h2>
      <ol>
        <li>
          下の<strong>板置き場</strong>から板をドラッグして、上の<strong>影（シルエット）</strong>に重ねます
        </li>
        <li>
          板は<strong>45°ずつ回せます</strong>。パソコンはホイールか右クリック、スマホは板をタップで選んで
          「↺」「↻」のボタン。平行四辺形だけは<strong>裏返し</strong>（ダブルクリックか「⇋」）で形が変わります
        </li>
        <li>板の角を影の角やほかの板の角に近づけると、ぴったり吸い付きます</li>
        <li>7まいで影がすき間なく覆われ、はみ出しも重なりもなければ、できあがりです</li>
      </ol>
      <p>
        キーボードでも遊べます。Tab で板を選び、矢印キーで動かし（Shift で大きく）、R／Shift+R で回し、F で裏返し、
        Delete で板置き場に戻します。
      </p>
      <p>
        段階は4つです。<strong>ようじ</strong>（3〜5歳）は7まいの境目の線が出て、答えの位置への吸い付きが強め。
        <strong>かんたん</strong>（小学校低学年）は大きい三角の線だけ、<strong>ふつう</strong>（小学生〜大人）は影だけ、
        <strong>むずかしい</strong>（大人）は影だけで板の色も同じ、答えの位置への吸い付きもありません。
        ようじの段も、保護者の方がそばで一緒に遊ぶことを想定しています。
      </p>
      <p>
        <strong>今日の1問</strong>は日付で決まるお題で、同じ日なら誰が開いても同じお題です（全{COUNT}問を一巡したら、同じ順でくり返します）。
        「えらぶ」から好きなお題でも遊べます。ヒントは1問につき3回までで、1まいずつ正しい位置に置きます（ヒントを使った回はベストタイムに入りません）。
        途中でページを閉じても、開き直すと続きから遊べます。
      </p>

      <h2>7まいの板と面積</h2>
      <p>
        タングラムの7まいは、1つの正方形を切り分けたものです。<strong>大きい三角が2まい、中の三角が1まい、小さい三角が2まい、
        正方形が1まい、平行四辺形が1まい</strong>。小さい三角の面積を1とすると、正方形・平行四辺形・中の三角はどれも2、
        大きい三角は4で、7まい合わせると16になります。正方形と平行四辺形は、小さい三角2まいでも作れます。
      </p>
      <p>
        どのお題も、7まいすべてをちょうど使って作れる形です。影の面積はいつも同じ16なので、細長い形ほど、
        大きい板の置き場所を先に決めると考えやすくなります。
      </p>

      <h2>印刷のしかた</h2>
      <ul>
        <li>
          「お題をえらぶ」で印刷に入れたいお題に印を付け（最大6問）、<strong>「印刷する」</strong>を押します。
          何も選んでいなければ、いま遊んでいるお題を印刷します
        </li>
        <li>1枚目にお題の影、2枚目にこたえ（並べかたの一例）、3枚目に板の型紙が出ます</li>
        <li>型紙は厚紙に貼ってから切りぬくと、くり返し使えます。印刷には広告やボタンは入りません</li>
      </ul>

      <h2>タングラムについて</h2>
      <p>
        タングラムは、中国で「七巧板」と呼ばれていた図形パズルで、19世紀のはじめごろから世界に広まりました。
        7まいの形と枚数が決まっているので、同じ板で動物・人・乗りもの・文字など、いろいろな形を作れます。
        このページのお題は、すべてこのサイトで並べて作ったものです。
      </p>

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
          .filter((g) => g.slug !== 'tangram')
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
