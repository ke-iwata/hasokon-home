import type { Metadata } from 'next';
import Link from 'next/link';
import { publicGames, robotsFor, SITE_URL } from '@/lib/registry';
import { breadcrumbFor, breadcrumbList } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import AdUnit from '@/app/AdUnit';
import GameIcon from '@/app/GameIcon';
import { PUZZLES } from '@/lib/crossword-puzzles';
import Game from './Game';

const title = 'ミニ・クロスワード（5×5・毎日1問）無料｜ブラウザですぐ遊べる';
const description =
  'カギ（ヒント）を読んで5×5のマスをカタカナで埋める、毎日1問の無料クロスワード。1問3〜6分。PCはローマ字でそのまま、スマホは画面のかなキーボードで入力できます。ヒント3種・A4印刷つき、インストール不要。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/mini-crossword/` },
  robots: robotsFor('mini-crossword'),
};

const faq = [
  {
    q: '小さい字（ャ・ッ）や長音（ー）はどう書きますか？',
    a: '小さい字は大きい字で書きます。「キャ」は「キ」「ヤ」の2マス、「キッテ」は「キ」「ツ」「テ」の3マスです。長音の「ー」は1マスに入れます。濁点・半濁点は1マスに含めます（「ガ」で1マス）。',
  },
  {
    q: 'PCで日本語入力をオンにする必要はありますか？',
    a: 'いりません。ローマ字を打つと、このページがそのままカタカナに直してマスに入れます。日本語入力はオフのままで遊べます。ヘボン式（shi・chi・tsu）と訓令式（si・ti・tu）のどちらでも打てます。',
  },
  {
    q: 'スマホではどう入力しますか？',
    a: '盤の下のかなキーボードを使います。「あ・か・さ…」の行を選ぶと、その行の字が並ぶので1つ選びます。濁点（゛）・半濁点（゜）は字を入れたあとに押します。マスを2回タップするとヨコとタテが切り替わります。',
  },
  {
    q: '問題はいつ変わりますか？',
    a: '毎日0時（お使いの端末の日付）に次の1問に変わります。同じ日に開いた人には全員同じ問題が出ます。きのうまでの問題も、日付を選べば遊べます。',
  },
  {
    q: 'ヒントを使うと記録はどうなりますか？',
    a: 'クリアの記録に「ヒントあり」と残ります。連続日数（その日の問題をその日に解いた日数）は、ヒントを使っても途切れません。',
  },
  {
    q: '印刷できますか？',
    a: 'できます。「印刷する」でA4の紙1枚に、空欄の盤とカギ、下に小さく天地逆の答えを出します。紙で解きたいときや、レクリエーションに使えます。',
  },
  {
    q: '問題はどこから持ってきていますか？',
    a: `すべてこのサイトで作った問題です（いまは全${PUZZLES.length}問）。盤の形・語・カギの文章は、雑誌や新聞、ほかのアプリの問題を写したものではありません。カギに実在の人物・会社・商品の名前は使っていません。`,
  },
  {
    q: '記録はどこに保存されますか？',
    a: 'お使いの端末のブラウザに保存しています（サーバーには送りません）。別の端末やブラウザでは引き継げず、プライベートブラウズでは残りません。',
  },
];

const trail = breadcrumbFor('mini-crossword');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'VideoGame',
      name: 'ミニ・クロスワード',
      url: `${SITE_URL}/mini-crossword/`,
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

/** 関連：日替わりのパズル・ことばのパズル（公開中のものだけ） */
const RELATED = ['kotoba-ate', 'jukugo-puzzle', 'nanpre'];

export default function Page() {
  const related = publicGames.filter((g) => RELATED.includes(g.slug));
  const others = publicGames.filter((g) => g.slug !== 'mini-crossword' && !RELATED.includes(g.slug));
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>ミニ・クロスワード</h1>
      <p className="lead">
        カギを読んで、<strong>5×5</strong>のマスを<strong>カタカナ</strong>で埋めます。
        <strong>毎日1問</strong>、3〜6分で解けます。
      </p>

      <Game />

      <AdUnit position="below-tool" />

      <h2>遊びかた</h2>
      <ol>
        <li>
          盤の上に出ている<strong>カギ（ヒント）</strong>を読んで、答えをマスに入れます。
          番号の付いたマスから、<strong>ヨコ</strong>は右へ、<strong>タテ</strong>は下へ書きます
        </li>
        <li>
          PCは<strong>ローマ字</strong>でそのまま打てます（日本語入力はオフのまま）。
          矢印キーで移動、Space でヨコ⇔タテ、Backspace で1字消します
        </li>
        <li>
          スマホは盤の下の<strong>かなキーボード</strong>で、行を選んでから字を選びます。
          マスを2回タップするとヨコ⇔タテが切り替わります
        </li>
        <li>全部のマスが正しく埋まるとクリアです。かかった時間が記録されます</li>
      </ol>

      <h2>カギの読みかたと書きかたの約束</h2>
      <p>
        答えはすべてカタカナで書きます。ひらがなや漢字で書くことばも、マスにはカタカナで入れます
        （「さくら」は「サクラ」）。<strong>小さい字は大きい字で書きます</strong>。
        「キャ」は「キ」と「ヤ」の2マス、「キッテ（切手）」は「キ」「ツ」「テ」の3マスです。
        のばす音の<strong>「ー」は1マス</strong>、濁点・半濁点は字といっしょに1マス（「ガ」「パ」）です。
        カギの最後の「（3文字）」は、その答えが入るマスの数です。
        ヨコとタテの答えは必ずどこかで交わっているので、分かるところから埋めると、
        交わったマスの字が次のカギの手がかりになります。
      </p>

      <h2>ヒントは3種類</h2>
      <ul>
        <li>
          <strong>1マスあける</strong>：選んでいるマスの答えを1字だけ出します
        </li>
        <li>
          <strong>答え合わせ</strong>：今入っている字のうち、違うものに印（赤い字と「×」）を付けます。正解は出しません
        </li>
        <li>
          <strong>1語あける</strong>：選んでいるカギの答えを全部出します
        </li>
      </ul>
      <p>
        ヒントを使ったクリアは「ヒントあり」として記録しますが、<strong>連続日数は途切れません</strong>。
        連続日数に数えるのは、その日の問題をその日に解いたときです。
        クリア後の「結果をコピー」の文面には、答えの字は入りません。
      </p>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      {related.length > 0 && (
        <>
          <h2>日替わりのパズル</h2>
          <div className="game-grid">
            {related.map((g) => (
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
      )}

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
