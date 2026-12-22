import type { Metadata } from 'next';
import Link from 'next/link';
import { publicGames, robotsFor, SITE_URL } from '@/lib/registry';
import { breadcrumbFor, breadcrumbList } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import AdUnit from '@/app/AdUnit';
import GameIcon from '@/app/GameIcon';
import Game from './Game';

const title = 'しりとり 無料｜CPUと対戦・みんなで遊べる、ブラウザですぐ';
const description =
  'CPU（よわい・ふつう・つよい）と対戦、または1台を回して2〜4人で遊べる無料のしりとり。「ー」・小さい字・濁点のルールを選べ、テーマしばり・3文字しばり・「◯ではじまることば」のヒントつき。登録・インストール不要。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/shiritori/` },
  robots: robotsFor('shiritori'),
};

const faq = [
  {
    q: '「ー」（のばす音）で終わったら、次は何ではじめますか？',
    a: '既定では「ー」をとばして、その前の字ではじめます（コーヒー → 「ひ」）。「ルール」で「前の字の母音」に変えると、コーヒー → 「い」になります。',
  },
  {
    q: '小さい字（ゃ・ゅ・ょ）で終わったら？',
    a: '既定では大きい字にします（きしゃ → 「や」）。「ルール」で「2文字で続ける」にすると、きしゃ → 「しゃ」ではじめます。2文字のときは続けることばが少なく、すぐ終わることがあります。',
  },
  {
    q: '濁点は取ってもいいですか？',
    a: '既定では取りません（かば → 「ば」）。「ルール」で「取ってもよい」にすると、かば → 「ば」でも「は」でもはじめられます。「ぢ」「づ」はいつも「じ」「ず」と同じに扱います。',
  },
  {
    q: '「一覧にありません」と言われました',
    a: 'このゲームは、このサイトで書いたことばの一覧（4,000語あまり）で判定しています。一覧に無いことばは負けにはならず、言い直せます。「みんなで」では「みんなが OK なら続ける」で通せます（そのことばも「出たことば」に入り、「ん」で終わっていれば負けです）。',
  },
  {
    q: '「る」で詰まったらどうすればいいですか？',
    a: '「ヒント」を押すと、「る◯◯」のように1文字目と文字数だけが出ます。もう一度押すと全部、さらに押すと別のことばが出ます。CPU との対戦でも使ってよく、使った回数が結果に出ます。',
  },
  {
    q: '高齢者のレクリエーションで使うときのこつは？',
    a: '「みんなで」にして、制限時間は「なし」、テーマしばり（たべもの・どうぶつ など）を選ぶと、思い出しやすく話がはずみます。画面を大きく映すと、文字も読みやすくなります。',
  },
  {
    q: '打ったことばはどこかに送られますか？',
    a: '送りません。判定はすべてお使いの端末の中で行います。読み上げも、端末に入っている声だけを使います（ネットの声は使いません）。「みんなで」の名前も保存しません。',
  },
];

const trail = breadcrumbFor('shiritori');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'VideoGame',
      name: 'しりとり',
      url: `${SITE_URL}/shiritori/`,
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
  const others = publicGames.filter((g) => g.slug !== 'shiritori');
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>しりとり</h1>
      <p className="lead">
        前のことばの最後の字ではじまることばを、交互に言っていきます。
        <strong>CPU と対戦</strong>しても、<strong>1台を回してみんなで</strong>遊んでも。
      </p>

      <Game />

      <AdUnit position="below-tool" />

      <h2>遊びかた</h2>
      <ol>
        <li>
          「<strong>CPU と対戦</strong>」か「<strong>みんなで</strong>」（2〜4人）を選んで「はじめる」。
          最初のことばは「しりとり」なので、「り」からはじまります
        </li>
        <li>
          大きく出ている字ではじまることば（名詞）を、<strong>ひらがなかカタカナ</strong>で入れて「決定」
          （パソコンは Enter でも決定できます）
        </li>
        <li>
          <strong>「ん」で終わることばを言ったら負け</strong>、<strong>一度出たことばをもう一度言っても負け</strong>です。
          一覧に無いことばは負けにならず、言い直せます
        </li>
        <li>CPU が続けられなくなると「まいった」で、あなたの勝ち。続かないときは「まいった」ボタンで終われます</li>
      </ol>

      <h2>CPU のつよさ</h2>
      <ul>
        <li>
          <strong>よわい</strong>：子どもが知っていることばを選びます。ときどき、うっかり「ん」で終わることばを言って負けます
        </li>
        <li>
          <strong>ふつう</strong>：一覧全体から、負けないように選びます
        </li>
        <li>
          <strong>つよい</strong>：「る」「ぬ」「ぺ」のような、続けにくい字で終わることばを選んできます
        </li>
      </ul>

      <h2>ルールの違い（「ルール」で選べます）</h2>
      <table>
          <thead>
            <tr>
              <th>こんなとき</th>
              <th>既定</th>
              <th>もう1つの選びかた</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>「ー」で終わる（コーヒー）</td>
              <td>「ー」をとばして前の字：<strong>ひ</strong></td>
              <td>前の字の母音：い</td>
            </tr>
            <tr>
              <td>小さい字で終わる（きしゃ）</td>
              <td>大きい字にする：<strong>や</strong></td>
              <td>2文字で続ける：しゃ</td>
            </tr>
            <tr>
              <td>濁点で終わる（かば）</td>
              <td>そのまま：<strong>ば</strong></td>
              <td>取ってもよい：ば・は</td>
            </tr>
            <tr>
              <td>「ぢ」「づ」で終わる（はなぢ）</td>
              <td>「じ」「ず」と同じ：<strong>じ</strong></td>
              <td>—</td>
            </tr>
          </tbody>
      </table>
      <p>選んだルールは結果の画面に1行で出ます。家族で「どっちだっけ」と揉めないためです。</p>

      <h2>しばり・ヒント・制限時間・読み上げ</h2>
      <ul>
        <li>
          <strong>テーマしばり</strong>：たべもの・どうぶつ・のりもの・しょくぶつ・からだ・いえのもの。
          <strong>3文字しばり</strong>（3文字だけ）と「4文字以上」も選べます。ことばが少ない組み合わせはすぐ終わることがあります
        </li>
        <li>
          <strong>ヒント</strong>：「◯ではじまることば」を一覧から1つずつ。最初は伏せ字、もう一度押すと全部出ます
        </li>
        <li>
          <strong>制限時間</strong>：なし・20秒・10秒（10秒はパソコン向け）。時間切れは負けです。
          ほかのタブを見ているあいだは時計が止まります
        </li>
        <li>
          <strong>読み上げ</strong>：CPU のことばを声で読みます（端末に日本語の声が入っているときだけ。マイクは使いません）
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
        {others.map((g) => (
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
