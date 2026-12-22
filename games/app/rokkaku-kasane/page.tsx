import type { Metadata } from 'next';
import Link from 'next/link';
import { publicGames, robotsFor, SITE_URL } from '@/lib/registry';
import { breadcrumbFor, breadcrumbList } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import AdUnit from '@/app/AdUnit';
import GameIcon from '@/app/GameIcon';
import Game from './Game';
import { CELL_COUNT, CLEAR_AT } from '@/lib/rokkaku-kasane';

/**
 * 六角タイル重ね。仕様: docs/features/game-rokkaku-kasane.md「出し方（ページ・SEO）」
 *
 * **本文・description に同型アプリの製品名を書かない**（「◯◯のようなゲーム」と書くと
 * 商標の使用に近づく）。マスの数・消える枚数は設定から引く。
 * registry の `keywords`（「19マス」「10枚で消える」）は本文にそのまま書いてある必要がある
 * （`tests/llms.test.ts`）ので、遊び方の節には数字を直に書いている。
 */

const title = '六角タイル重ね — 同じ色を寄せて消す無料パズル（登録なし・ブラウザで遊べる）';
const description =
  '六角形のマスに色タイルの山を置くと、隣の同じ色が集まり、10 枚そろうと消える。連鎖で高得点。毎日の盤つき。スマホ・PC のブラウザですぐ遊べます。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/rokkaku-kasane/` },
  robots: robotsFor('rokkaku-kasane'),
};

const faq = [
  {
    q: 'どんなルールですか？',
    a: `六角形のマス ${CELL_COUNT} 個の盤に、手元の色タイルの山を1つずつ置きます。置いた山の一番上の色と同じ色が一番上にある山がつながっていると、1つの山に寄ります。一番上の同じ色が ${CLEAR_AT} 枚以上そろうと消えて得点になり、消えたあとにまた寄って消えれば連鎖です。どの空きマスにも置けなくなったら終わりです。`,
  },
  {
    q: 'どちらの山に寄るのですか？',
    a: '一番上の同じ色が最も多い山に集まります。同じ枚数の山が複数あるときは、いま置いた（または色が変わった）山がその中にあればそこへ、なければ盤の上の段から、同じ段なら左から数えて最初の山へ寄ります。規則は1つに決めてあり、乱数は使いません。',
  },
  {
    q: '得点はどう決まりますか？',
    a: '1回の消去の得点は「消えた枚数 × 何回目の消去か × 10」です。1手の中で10枚 → 11枚 → 10枚と3回続けて消えれば、100 ＋ 220 ＋ 300 ＝ 620 点。置くだけでは点は入りません。',
  },
  {
    q: '「毎日の盤」とは何ですか？',
    a: '日付から決まる、その日だけの山の出方です。同じ日に遊ぶ人には全員同じ順番で山が配られます。山の順番は置き方に関係なく決まっているので、得点の差はそのまま置き方の差です。サーバーは使っておらず、お使いの端末の日付から山を作っています。',
  },
  {
    q: '取り消し（1手もどす）はありますか？',
    a: 'ありません。毎日の盤の得点を全員で比べられるようにするためです。いつでもモードも同じです。',
  },
  {
    q: '色の見分けがつきにくいのですが',
    a: '色ごとに模様（無地・縞・点・斜線・格子・波）を付けているので、色だけでなく模様でも見分けられます。山の上の面には、一番上の色が何枚続いているかを数字で出しています。',
  },
  {
    q: 'スマホでも遊べますか？キーボードでは？',
    a: '遊べます。手元の山をタップで選び、空いているマスをタップすると置けます。ドラッグでも置けます。PC では 1・2・3 のキーで山を選び、矢印キーでマスを動かして Enter か Space で置けます。インストールも会員登録も不要です。',
  },
  {
    q: '記録はどこに保存されますか？',
    a: '毎日の盤は「今日のベスト」、いつでもモードは自己ベストを、お使いの端末のブラウザに保存します。サーバーには送っていないので、別の端末やブラウザには引き継げません。',
  },
];

const trail = breadcrumbFor('rokkaku-kasane');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'VideoGame',
      name: '六角タイル重ね',
      url: `${SITE_URL}/rokkaku-kasane/`,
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

const RELATED = ['color-sort', 'triple-tiles', 'block-puzzle', 'match3'];

export default function Page() {
  const related = publicGames.filter((g) => RELATED.includes(g.slug));
  const others = publicGames.filter((g) => g.slug !== 'rokkaku-kasane' && !RELATED.includes(g.slug));
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>六角タイル重ね</h1>
      {/* リード文は1〜2行に収める（増やすと盤が画面の外へ出る） */}
      <p className="lead">
        山を置くと<strong>同じ色が寄って</strong>、10枚で消える。連鎖で稼ぐスコアアタック。
      </p>

      <Game />

      <AdUnit position="below-tool" />

      <h2>遊び方</h2>
      <ol>
        <li>
          盤は六角形の<strong>19マス</strong>。手元に色タイルの山が3つ来ます（各山 2〜6 枚）
        </li>
        <li>
          山を<strong>タップで選んで空きマスをタップ</strong>（ドラッグでも可）。置いた山の一番上の色と同じ色が一番上にある山がつながっていれば、
          <strong>一番上の同じ色が多い山へ1つに寄ります</strong>
        </li>
        <li>
          一番上の同じ色が<strong>10枚で消える</strong>（10枚を超えた分もまとめて消えます）。消えて下の色が出て、また寄って消えれば<strong>連鎖</strong>です
        </li>
        <li>3山を置き切ると次の3山が来ます。どの空きマスにも置けなくなったら終わりです</li>
      </ol>
      <p>
        色ははじめ4色で、配った山の数が増えると5色・6色に増えます。山の上の面の数字は「一番上の色が何枚続いているか」、
        側面の「＋N」は描ききれない下の層の枚数です。取り消しはありません。
      </p>

      <h2>連鎖のコツ</h2>
      <ul>
        <li>
          <strong>消える山の下に、隣の山と同じ色を仕込む</strong>と連鎖になります。消えたあとに出る色が、隣の山の一番上と同じなら、そこからまた寄ります
        </li>
        <li>
          得点は「消えた枚数 × 何回目の消去か × 10」。1回目より2回目、2回目より3回目のほうが重いので、
          <strong>すぐ消すより、もう1段つなげられないか</strong>を見てから置きます
        </li>
        <li>
          盤の真ん中は隣が6つあって寄りやすい反面、色が混ざると詰まりやすい場所です。<strong>角は隣が3つ</strong>なので、まだ使わない色の置き場にできます
        </li>
        <li>9枚の山は、同じ色を1枚寄せるだけで消えます。数字を見て、あと何枚かを数えながら置きます</li>
      </ul>

      <h2>毎日の盤</h2>
      <p>
        「毎日の盤」は<strong>日付から決まる山の出方</strong>で、同じ日に遊ぶ人には全員同じ順番で山が配られます。
        山の順番は置き方に関係なく決まっているので、得点の差はそのまま置き方の差です。
        同じ日なら何度でも遊べて、その日のベストが残ります。終わったら「結果をコピー」で日付・得点・連鎖を共有できます
        （盤の様子は載せません）。いつでもモードは毎回ちがう山で遊べます。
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
        {[...related, ...others].map((g) => (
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
