import type { Metadata } from 'next';
import Link from 'next/link';
import { publicGames, robotsFor, SITE_URL } from '@/lib/registry';
import { breadcrumbFor, breadcrumbList } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import AdUnit from '@/app/AdUnit';
import GameIcon from '@/app/GameIcon';
import Game from './Game';

const title = 'すごろく 無料｜家族で2〜4人・CPUとも遊べる・お正月の盤・A4に印刷できる';
const description =
  '無料のすごろく。サイコロをふってゴールへ。1台の画面を家族で回して2〜4人、1人ならCPUと。みじかい（20マス）・ふつう（40マス）・ながい（60マス）の3段階と、お正月・どうぶつの2つの盤、日付で決まる「今日の盤」。小さい子向けの「こえてもOK」が既定で、「ぴったり」「いじわるマス」も選べます。盤・コマ・サイコロの展開図をA4に印刷して紙でも遊べます。インストール不要。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/sugoroku/` },
  robots: robotsFor('sugoroku'),
};

/**
 * FAQ の3問目（印刷物の配布）は、迷路の「印刷物の配布と規約」の決定に相乗りする
 * （docs/features/game-sugoroku.md の「運営者の確認待ち」）。決まるまでは案 (b)：
 * **家庭内での利用**までにとどめ、配布には触れない。
 */
const faq = [
  {
    q: '何人で遊べますか？',
    a: '1台のスマホやパソコンを順番に回して、2〜4人で遊べます。1人で始めるときは、CPUを1〜3人足して一緒に遊べます。CPUはサイコロをふるだけなので、強い・弱いはありません。名前はこの端末の中にだけ覚えておき、どこにも送りません。',
  },
  {
    q: '小さい子と遊ぶときのおすすめの設定は？',
    a: '長さは「みじかい」（20マス）、ゴールは「こえてもOK」、「いじわるマス」はなしがおすすめです（どれもはじめから選ばれています）。2人で1〜2分ほどで終わります。字を読むのがむずかしいときは、コマの色と形（まる・さんかく・しかく・ほし）で自分のコマを見つけられます。',
  },
  {
    q: '印刷したすごろくは使ってよいですか？',
    a: 'ご家庭で、お子さんやご家族と遊ぶために印刷してお使いください。印刷すると、1枚目に盤、2枚目にコマ（4人ぶん）とサイコロの展開図が出ます。広告やボタンは入らず、ページの場所（hasokon.com/games/sugoroku/）だけが小さく入ります。',
  },
  {
    q: 'サイコロに偏りはありませんか？',
    a: 'サイコロの目は、ブラウザの暗号用の乱数（crypto.getRandomValues）から作っています。乱数を6で割った余りをそのまま使うと、ごくわずかに小さい目が出やすくなるので、割り切れない端数の範囲に入った数は捨てて引き直しています。1〜6の目はどれも同じ確率で出ます。',
  },
];

const trail = breadcrumbFor('sugoroku');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'VideoGame',
      name: 'すごろく',
      url: `${SITE_URL}/sugoroku/`,
      gamePlatform: 'Web Browser',
      applicationCategory: 'Game',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      numberOfPlayers: { '@type': 'QuantitativeValue', minValue: 1, maxValue: 4 },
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

      <h1>すごろく</h1>
      {/* リード文は1行に収める（2行にすると盤が画面の外へ出る） */}
      <p className="lead">サイコロをふってゴールへ。家族で順番に。</p>

      <Game />

      <AdUnit position="below-tool" />

      <h2>遊びかた</h2>
      <ol>
        <li>あそぶ人の数（1〜4人）を選び、名前とコマの色・形を決めます。1人のときはCPUを1〜3人足せます</li>
        <li>
          「はじめる」を押したら、番の人が<strong>「サイコロをふる」</strong>を押します（スペースキー・Enterでもふれます）
        </li>
        <li>出た目の数だけ、コマが1マスずつ進みます。止まったマスに書いてあることが起こります</li>
        <li>いちばん先にゴールした人が1いです。全員がゴールするまで続けて順位を出します（「1いが出たら」で終わりにもできます）</li>
      </ol>
      <p>
        マスには「2つすすむ」「3つすすむ」「1回やすみ」「もう1回」「2つもどる」があります。
        「もう1回」は続けて2回まで（3回目は何も起こらず、つぎの人の番になります）。
        <strong>いじわるマス</strong>をありにすると「ふりだしにもどる」が入ります（はじめは入っていません）。
      </p>
      <p>
        ゴールの止まり方は2つ。<strong>こえてもOK</strong>（はじめの設定）はゴールを越える目が出てもゴールです。
        <strong>ぴったり</strong>はちょうどの目でしかゴールできず、余った目のぶんだけゴールで折り返して戻ります。
        サイコロは1個がはじめの設定で、早く終わらせたいときは2個（合計）にもできます（「ぴったり」のときは1個だけ）。
      </p>
      <p>
        <strong>今日の盤</strong>は日付で決まる盤で、同じ日なら誰が開いても同じ盤になります。
        「新しい盤」を押すと、その場で別の盤を作ります。
        「アニメを短く」でコマの動きを速くでき、端末で動きを減らす設定をしているときは、はじめから短くなります。
      </p>

      <h2>長さのめやす</h2>
      <table>
        <thead>
          <tr>
            <th>長さ</th>
            <th>マス</th>
            <th>1人あたりのサイコロの回数</th>
            <th>時間（2人）</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>みじかい</td>
            <td>20</td>
            <td>5〜8回</td>
            <td>1〜2分</td>
          </tr>
          <tr>
            <td>ふつう</td>
            <td>40</td>
            <td>10〜14回</td>
            <td>3分前後</td>
          </tr>
          <tr>
            <td>ながい</td>
            <td>60</td>
            <td>15〜20回</td>
            <td>4〜5分</td>
          </tr>
        </tbody>
      </table>
      <p>
        サイコロ1個・こえてもOK・いじわるマスなしのときのめやすです。人数が倍なら時間もおよそ倍になります。
        サイコロを2個にすると回数はほぼ半分、「ぴったり」にすると少し長くなります。
        「ながい」はスマホでは盤が小さくなるので、自分の番には今のコマのまわりを大きく出します（「盤ぜんたい」で戻せます）。
      </p>

      <h2>印刷して紙で遊ぶ</h2>
      <ul>
        <li>
          <strong>「印刷する」</strong>で、A4縦の1枚目に今の盤、2枚目にコマ（4人ぶん）とサイコロの展開図が出ます
        </li>
        <li>コマは線にそって切りとり、名前を書いて使います。ボタンや小石をコマにしてもかまいません</li>
        <li>
          サイコロは展開図を切りとって、線で山おりにし、のりしろにのりをつけて組み立てます。
          厚めの紙に印刷すると丈夫になります
        </li>
        <li>線は黒、背景は白で、インクをあまり使いません。広告やボタンは印刷されません</li>
      </ul>

      <h2>すごろくの歴史（絵双六と盤双六）</h2>
      <p>
        「双六（すごろく）」には、<strong>絵双六</strong>と<strong>盤双六</strong>の2つがあります。
        盤双六は白と黒の駒をたくさん動かして陣地をとる遊びで、5〜6世紀ごろから貴族の遊びとして流行しましたが、
        江戸時代にはすたれました。いま「すごろく」と聞いて思いうかべるのは絵双六のほうで、
        主に江戸時代に、庶民の楽しみとして広まりました。
      </p>
      <p>
        はじめは、サイコロの目のとおりに順番にコマを進める「廻り双六」だけでしたが、
        やがて「一回休み」のマスが作られたり、サイコロの目によって離れたマスへ飛ぶ「飛び双六」が生まれたりして、
        遊びとして発展しました。このゲームの「1回やすみ」や「2つすすむ」のマスも、その流れをくむものです。
        （このゲームの盤・絵・マスの文言は、すべてこのサイトで作ったものです）
      </p>
      <p className="sg-sources">
        出典：国立国会図書館「
        <a href="https://www.ndl.go.jp/kaleido/entry/12/index.html" rel="noopener">
          本の万華鏡 第12回 紙の上の旅・人・風俗 ―江戸の双六（すごろく）―
        </a>
        」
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
          .filter((g) => g.slug !== 'sugoroku')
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
