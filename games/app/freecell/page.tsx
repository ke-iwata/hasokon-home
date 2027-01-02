import type { Metadata } from 'next';
import Link from 'next/link';
import { publicGames, robotsFor, SITE_URL } from '@/lib/registry';
import { breadcrumbFor, breadcrumbList } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import AdUnit from '@/app/AdUnit';
import Game from './Game';
import GameIcon from '@/app/GameIcon';

const title = 'フリーセル 無料｜ブラウザですぐ遊べるトランプパズル';
const description =
  '無料のフリーセル。52枚すべてが最初から表向きで、運の要素がほとんどない実力型のトランプパズルです。ドラッグでもタップでも動かせて、複数枚もまとめて移動。インストール不要・登録不要でブラウザからすぐ遊べます。スマホ対応。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/freecell/` },
  robots: robotsFor('freecell'),
};

const faq = [
  {
    q: 'フリーセルはどんなゲーム？',
    a: '52枚のトランプを4つのホームセルにスートごとAからKまで積み上げる一人遊びです。最初からすべての札が表向きで配られるため、運の要素がほとんどなく、手順を考えるほど勝てる実力型のパズルになっています。左上の4つの「フリーセル」に札を1枚ずつ一時的に避けられるのが最大の特徴です。',
  },
  {
    q: '必ず解けますか？',
    a: 'ほとんどの配りは解けますが、まれに配られた時点で解けない配置もあります。このゲームでは動かせる手が1つも無くなった時点でその旨を表示するので、「もどす」で戻すか「新しく配る」でやり直してください。',
  },
  {
    q: '複数枚まとめて動かすには？',
    a: '空いているフリーセルと空の列の数で、一度に動かせる枚数が決まります。「(空きフリーセル数 + 1) × 2 の (空き列数) 乗」枚までまとめて動かせます。たとえばフリーセルが2つ空いて空列が1つあれば、3 × 2 = 6枚まで一度に運べます。動かしたい並びの一番上の札をつかんで置きたい列へドラッグするか、タップして置きたい列をタップしてください。',
  },
  {
    q: 'スマホで遊べますか？',
    a: '遊べます。ドラッグでも、タップで選んでタップで置く2回の操作でも動かせます。同じ札をダブルクリック（2回タップ）すると、いちばん良い場所へ自動で移動します。',
  },
  {
    q: '札が勝手にホームへ行くのを止めたい',
    a: 'A・2 のように、もう場に置いておく意味がない札は自動でホームセルへ送られます。止めたいときは、盤の下の「自動でホームへ」のチェックを外してください。選んだ設定はこの端末に覚えておきます。自動で送られる札は、その札に重ねられる札（反対の色で1つ小さい札）がもう全部ホームにある札だけなので、送られて損をすることはありません。自動で送った分も1枚＝1手で数えるので、オンでもオフでも手数は同じです。',
  },
  {
    q: 'ヒントは何を基準に選んでいますか',
    a: '先を読む探索はせず、決まった優先順で1手を選んでいます。①もう場に要らない札のホーム送り、②埋もれた A・2 の上の札が減る手、③列から列への移動、④まだ場で使うかもしれない札のホーム送り、⑤フリーセルから列へ、⑥空いた列へ、⑦フリーセルへ、の順です。直前の手を戻すだけの手は選びません。光った札を動かすかどうかはご自身で決めてください。ヒントを使っても記録は割り引かれません。',
  },
  {
    q: '同じ配りをもう一度遊べますか？',
    a: '遊べます。盤面の下に「配り番号」が表示されているので、「同じ配りをもう一度」を押すと同じ並びで最初からやり直せます。',
  },
];

const trail = breadcrumbFor('freecell');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'VideoGame',
      name: 'フリーセル',
      url: `${SITE_URL}/freecell/`,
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
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <Breadcrumb trail={trail} />

      <h1>フリーセル</h1>
      {/* 低い画面では導入文を盤の下へ回す。DOM の順は変えず、CSS の order で見た目だけ入れ替える
          （docs/features/freecell-hikui-gamen.md の 1.。globals.css の .fc-page） */}
      <div className="fc-page">
      <p className="lead">
        最初から<strong>52枚すべてが見えている</strong>、運にほとんど左右されないトランプパズル。<strong>ドラッグでもタップでも</strong>動かせます。ダブルクリック（2回タップ）で自動移動。まとめて動かせる枚数も自動で計算します。
      </p>

      <Game />
      </div>

      <AdUnit position="below-tool" />

      <h2>遊び方</h2>
      <ol>
        <li>右上の4つのホームセルに、スートごとにAから順にKまで積み上げれば勝ちです</li>
        <li>場札は「赤黒交互に、1つ小さい数字」の順に重ねます（黒7の上に赤6）。空いた列にはどの札でも置けます</li>
        <li>左上の4つのフリーセルには、札を1枚ずつ一時的に避けておけます</li>
        <li>札はドラッグで置きたい場所へ運べます。タップで選んで置きたい場所をタップしても動かせます。同じ札をダブルクリック（2回タップ）すると自動で移動します</li>
        <li>A・2 など場に要らなくなった札は自動でホームへ送られます（盤の下の「自動でホームへ」でオフにもできます）。残りの札が全部順に並んだら、まとめて片づきます</li>
        <li>迷ったら盤の下の「ヒント」で、動かせる手を1つ光らせて教えます</li>
        <li>一度に動かせる枚数は<strong>（空きフリーセル数 + 1）× 2 の（空き列数）乗</strong>です。空きが多いほど大きなかたまりを運べます</li>
      </ol>

      <h2>コツ</h2>
      <ul>
        <li>
          <strong>フリーセルは埋めるほど身動きが取れなくなります。</strong>
          4つ全部を使うのは、その先の手順が最後まで見えているときだけにしましょう
        </li>
        <li>
          <strong>空の列はフリーセルより強い置き場です。</strong>
          一度に動かせる枚数が倍になるので、早めに1列空けられると一気に楽になります
        </li>
        <li>Aと2は自動でホームセルへ送られます。3以降で自動で送られない札は、場札で使う可能性を考えてから上げましょう</li>
        <li>
          深いところに埋まっているAを掘り出す手順を、動かす前に最後まで数えるのが上達の近道です。迷ったら「もどす」で何手でも戻せます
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
          .filter((g) => g.slug !== 'freecell')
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
