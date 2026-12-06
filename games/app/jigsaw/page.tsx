import type { Metadata } from 'next';
import Link from 'next/link';
import { publicGames, robotsFor, SITE_URL } from '@/lib/registry';
import { breadcrumbFor, breadcrumbList } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import AdUnit from '@/app/AdUnit';
import GameIcon from '@/app/GameIcon';
import Game from './Game';

const title = 'ジグソーパズル 無料｜12〜150ピース・自分の写真・今日の1枚';
const description =
  '無料のジグソーパズル。12・24・48・96・150ピースから選んで、季節・どうぶつ・乗りもの・模様の絵か自分の写真を組み立てます。写真は端末の中だけで使い送信しません。全員が同じ絵を解く「今日の1枚」、ふちだけを出す絞り込み、途中から再開つき。PCはドラッグ、スマホはタップでも置けます。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/jigsaw/` },
  robots: robotsFor('jigsaw'),
};

const faq = [
  {
    q: '写真は送信されますか？',
    a: '送信されません。選んだ写真はお使いの端末のブラウザの中だけで縮めて切り分け、サーバーへの送信も保存もしません。途中の状態を保存するときも写真そのものは保存しないので、写真の盤を続きから遊ぶときは同じ写真をもう一度選びます。',
  },
  {
    q: '途中でやめたら続きから遊べますか？',
    a: '遊べます。ピースを置くたびに、置いた場所・固定したピース・経過時間・ヒントの回数をこのブラウザに保存しています。ページを閉じて開き直すと続きから始まります。今日の1枚の続きは同じ日のうちだけです。',
  },
  {
    q: '「回転あり」とは何ですか？',
    a: '山のピースが90°ずつばらばらの向きで出てくる上級の遊び方です。向きを正しく戻さないと吸い付きません。ピースを持ち上げてから「回す」ボタン（キーボードでは R キー）で右に90°回します。「画面の見かた」で切り替えると、次の新しい盤から効きます。',
  },
  {
    q: '何ピースから始めるとよいですか？',
    a: '初めてなら12か24ピースがおすすめです。慣れてきたら48ピース（今日の1枚と同じ大きさ）、じっくり遊ぶなら96ピース、大きい画面なら150ピースにも挑戦できます。目安の時間は下の表のとおりです。',
  },
];

const trail = breadcrumbFor('jigsaw');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'VideoGame',
      name: 'ジグソーパズル',
      url: `${SITE_URL}/jigsaw/`,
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

      <h1>ジグソーパズル</h1>
      {/* リード文は1行に収める（2行にすると盤が画面の外へ出る） */}
      <p className="lead">ピースを運んで、1枚の絵を組み立てる。</p>

      <Game />

      <AdUnit position="below-tool" />

      <h2>遊びかた</h2>
      <ol>
        <li>「絵を選ぶ」「今日の1枚」「写真」から絵を決め、ピース数（12・24・48・96・150）を選びます</li>
        <li>
          山（PCは右、スマホは下）からピースを盤へ運びます。<strong>ドラッグ</strong>でも、
          <strong>タップで持ち上げてから置きたい場所をタップ</strong>しても動かせます
        </li>
        <li>
          <strong>正しい位置の近くで離すと吸い付いて固定</strong>されます。違う場所で離したピースは、
          そこに置いたままにできます（山の上で離すと山へ戻ります）
        </li>
        <li>全部のピースが固定されたら完成です。かかった時間とヒントの回数が出ます</li>
      </ol>
      <p>
        <strong>今日の1枚</strong>は日付で決まる48ピースの盤で、同じ日なら誰が開いても同じ絵・同じ切り方です。
        <strong>写真</strong>を選ぶと、自分の写真がジグソーパズルになります。縦長の写真は縦の並びに入れ替え、
        並びの形に合わせて真ん中を切り抜きます（切る範囲は始める前に盤に出ます）。
        写真は端末の中だけで使い、送信も保存もしません。
        「完成図」を押しているあいだは完成した絵が重なり、「ヒント」を押すとピースを1つ選んで正しい位置を光らせます。
        記録（クリア回数・ベストタイム・今日の1枚の連続日数）はピース数ごとにブラウザへ保存されます。
        数字の板を並べるパズルなら<Link href="/15-puzzle/">15パズル</Link>も写真で遊べます。
      </p>

      <h2>コツ</h2>
      <h3>ふちから組む</h3>
      <p>
        山の「ふち」を押すと、外側が平らなピースだけが出ます。先に四隅の角を置き、
        辺のピースでぐるりと枠を作ると、残りを置く場所の見当がつきやすくなります。
      </p>
      <h3>色で分ける</h3>
      <p>
        空・海・草原のように色がまとまっている部分ごとに、ピースを盤の外の作業台へ寄せておきます。
        離した場所に置いたままにできるので、似た色のピースを近くに集めておくと探す手間が減ります。
      </p>
      <h3>形で分ける</h3>
      <p>
        色の差が少ない部分は、出っぱり（凸）とくぼみ（凹）の数と向きを見ます。
        隣のピースが凸なら、そこへ入るピースは同じ側が凹です。
      </p>
      <h3>完成図と下絵を使う</h3>
      <p>
        どこの絵か分からないピースは「完成図」を押して確かめます。
        小さい子と遊ぶときは、「画面の見かた」で盤に薄い下絵を出すと置く場所が分かりやすくなります。
      </p>

      <h2>ピース数ごとの目安時間</h2>
      <table>
        <thead>
          <tr>
            <th>ピース数</th>
            <th>並び</th>
            <th>目安</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>12</td>
            <td>3×4</td>
            <td>1〜3分。小さな子でも遊べます</td>
          </tr>
          <tr>
            <td>24</td>
            <td>4×6</td>
            <td>3〜6分</td>
          </tr>
          <tr>
            <td>48</td>
            <td>6×8</td>
            <td>8〜15分（今日の1枚）</td>
          </tr>
          <tr>
            <td>96</td>
            <td>8×12</td>
            <td>20〜40分</td>
          </tr>
          <tr>
            <td>150</td>
            <td>10×15</td>
            <td>40分〜1時間あまり（幅600px以上の画面だけ）</td>
          </tr>
        </tbody>
      </table>
      <p>
        目安は手慣れた人が絵を見ながら組んだ場合のものです。絵によって細かく切りすぎると見分けがつかなくなるので、
        選べるピース数の上限を絵ごとに決めています（絵の名前の横の「〜48」などが上限です）。
      </p>

      <h2>ジグソーパズルの歴史</h2>
      <p>
        ジグソーパズルの始まりは、1760年代のロンドンで売り出された<strong>「切り分け地図」</strong>とされています。
        版画家で地図製作者のジョン・スピルスベリー（John Spilsbury）が、地図を薄い板に貼って国境に沿って切り分けたもので、
        子どもに地理を教える道具として使われました。いまの凸凹のある形になったのは、
        糸のこ（ジグソー）で細かく切れるようになってからです（出典：ヴィクトリア＆アルバート博物館 所蔵品解説
        「Dissected puzzle」Spilsbury, John、1767年）。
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
          .filter((g) => g.slug !== 'jigsaw')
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
