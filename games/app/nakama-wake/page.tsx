import type { Metadata } from 'next';
import Link from 'next/link';
import { publicGames, robotsFor, SITE_URL } from '@/lib/registry';
import { breadcrumbFor, breadcrumbList } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import AdUnit from '@/app/AdUnit';
import GameIcon from '@/app/GameIcon';
import Game from './Game';
import { MAX_MISTAKES, STARS, STAR_COLOR, coverageWarning, jstDateKey } from '@/lib/nakama-wake';
import { COVERS_UNTIL } from '@/lib/nakama-wake-puzzles';

/**
 * ことばのなかま分け。仕様: docs/features/game-nakama-wake.md
 *
 * 今日の問題はマウント後にクライアントで決まる（静的書き出しで今日の問題を先に描くと
 * ハイドレーションがずれる）。**検索の受け皿は、このページに静的に書く遊び方と例**。
 * 型の説明では他社の商標・個人制作の作品名を使わず「16個のことばを4つのなかまに分けるパズル」と言い換える。
 */

// 問題が残り30日を切ったら、ビルドのログに警告を出す（失敗にはしない。仕様書の「問題の作り方」）
const warning = coverageWarning(jstDateKey(), COVERS_UNTIL);
if (warning) console.warn(warning);

const title = 'ことばのなかま分け — 16個のことばを4つのなかまに分ける日替わりパズル（こども・ふつう・おとな）';
const description =
  '無料のことばパズル「ことばのなかま分け」。16個のことばから同じなかまの4つを選び、4つのなかまに分けます。まちがいは4回まで。毎日変わるきょうの1問は、こども・ふつう・おとなの3段。過去の問題で遊べるれんしゅうも。登録不要でスマホからもすぐ遊べます。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/nakama-wake/` },
  robots: robotsFor('nakama-wake'),
};

const faq = [
  {
    q: '答えがあっているはずなのに、ちがうと言われました',
    a: '2つのなかまに入りそうな「ひっかけ」のことばが混ぜてあります（ふつうの段の「いちご」は、くだものにも赤いものにも見えます）。問題は、ほかのことばとの組み合わせまで考えると分け方が1通りしか無いように作り、別解が無いことをテストで確かめています。残りのことばから先に決めてみてください。',
  },
  {
    q: '今日の問題はいつ替わりますか？',
    a: '日本時間の0時に替わります。お使いの端末のタイムゾーンによらず、同じ日には全員に同じ問題が出ます。途中で再読み込みしても、それまでの決定は残ります。',
  },
  {
    q: '過去の問題は遊べますか？',
    a: '「れんしゅう」で、過去の日の問題を段ごとに選んで遊べます。今日と、まだ来ていない日の問題は出しません。',
  },
  {
    q: '学校や高齢者施設のレクで使えますか？',
    a: 'こどもの段は、くだもの・どうぶつ・のりもののような目に見える分類だけで、ことばはひらがなで出します。画面を大きく映して、みんなで相談しながら選ぶ遊び方ができます。印刷用の用紙はありません。',
  },
  {
    q: '結果を共有するとネタバレしますか？',
    a: '共有する文には、日付と段、決定ごとに選んだことばのなかまの★を丸数字（①〜④）で並べたものだけが入ります。ことばやなかまの名前は入らないので、まだ解いていない人の答えにはなりません。',
  },
];

const trail = breadcrumbFor('nakama-wake');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'VideoGame',
      name: 'ことばのなかま分け',
      url: `${SITE_URL}/nakama-wake/`,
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

      <h1>ことばのなかま分け</h1>
      <p className="lead">16個のことばを、4つずつのなかまに分けよう。毎日1問。</p>

      <Game />

      <AdUnit position="below-tool" />

      <h2>遊びかた</h2>
      <ol>
        <li>16個のことばから、同じなかまだと思う<strong>4つを選んで「これで決定」</strong>を押します</li>
        <li>4つが同じなかまなら、色の帯にまとまって<strong>なかまの名前</strong>が出ます</li>
        <li>
          ちがえば<strong>まちがい1回</strong>。4つのうち3つが同じなかまなら「<strong>おしい！ 3つは同じなかまです</strong>」と出ます
        </li>
        <li>
          まちがいは<strong>{MAX_MISTAKES}回まで</strong>。{MAX_MISTAKES}回目で終わり、残りのなかまが開きます。
          同じ組み合わせをもう一度出したときは「さっきと同じ組み合わせです」と出て、まちがいには数えません
        </li>
      </ol>

      <h2>色と★</h2>
      <p>なかまには、易しい順に★1〜★4の印と色が付きます。色だけでなく、★の数となかまの名前でも見分けられます。</p>
      <ul>
        {STARS.map((s) => (
          <li key={s}>
            ★{s}：{STAR_COLOR[s].name}
            {s === 1 ? '（いちばん易しい）' : s === 4 ? '（いちばん難しい）' : ''}
          </li>
        ))}
      </ul>

      <h2>3つの段と、ひっかけ</h2>
      <ul>
        <li>
          <strong>こども</strong>：くだもの・どうぶつ・のりもの・いろ・からだのような、目に見える分類だけ。ことばはひらがなで出ます
        </li>
        <li>
          <strong>ふつう</strong>：分類に<strong>ひっかけ</strong>が混ざります。たとえば「いちご」は、くだものにも赤いものにも見えますが、
          ほかのことばの組み合わせで答えは1通りに決まります
        </li>
        <li>
          <strong>おとな</strong>：ことば遊び。「◯◯がみ」になる（て・かた・おり・かべ → てがみ・かたがみ・おりがみ・かべがみ）、
          同じ漢字が入る、慣用句になる、数え方が同じ、などのなかまです
        </li>
      </ul>
      <p>
        <strong>れんしゅう</strong>では、過去の日の問題を段ごとに選んで遊べます。今日の問題は日本時間の0時に替わります。
      </p>

      <h2>問題について</h2>
      <p>
        問題はすべて自前で書いたもので、ほかの本やサイトの問題は写していません。人名・地名・商品名・作品名のような固有名詞と、
        時事のことばは入れていません。どの問題も、ことばの分け方が1通りしか無いことを、すべての分け方を調べるテストで確かめています。
      </p>

      <h2>きょうの1問の共有</h2>
      <p>
        解き終えると「結果をコピー」で共有できます。日付・段と、決定ごとに選んだ4つのことばのなかまの★を丸数字で並べたもの
        （例：①①①① ②②③② ②②②② ③③③③ ④④④④）だけが入り、<strong>ことばやなかまの名前は入りません</strong>。
      </p>

      <h2>記録</h2>
      <p>段ごとに、きょうの1問の連続日数・全問正解の回数・まちがい0回で解いた回数を、お使いの端末のブラウザに残します。時間は測りません。</p>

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
          .filter((g) => g.slug !== 'nakama-wake')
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
