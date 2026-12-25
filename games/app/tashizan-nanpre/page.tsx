import type { Metadata } from 'next';
import Link from 'next/link';
import { publicGames, robotsFor, SITE_URL } from '@/lib/registry';
import { breadcrumbFor, breadcrumbList } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import AdUnit from '@/app/AdUnit';
import GameIcon from '@/app/GameIcon';
import Game from './Game';

/*
 * 仕様: docs/features/game-tashizan-nanpre.md
 * 「数独」は登録商標なので使わない（keywords にも入れない）。表示名は商標確認（J-PlatPat）が
 * 済むまで「足し算ナンプレ」だけにし、「キラー」は本文のジャンルの説明にとどめる。
 */

const title = '足し算ナンプレ 無料｜ケージの合計で解く数字パズル・今日の1問';
const description =
  '無料の足し算ナンプレ（キラー型ナンプレ）。点線で囲んだケージの合計だけを手がかりに1〜9を埋めます。かんたん・ふつう・むずかしいの3段階と毎日変わる今日の1問。答えは必ず1通りで、理詰めで解けます。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/tashizan-nanpre/` },
  robots: robotsFor('tashizan-nanpre'),
};

const faq = [
  { q: '無料で遊べますか？', a: 'すべて無料です。会員登録もアプリのインストールも不要で、ブラウザだけで遊べます。' },
  {
    q: '普通のナンプレと何が違いますか？',
    a: '行・列・3×3ブロックに1〜9を1つずつ入れるのは同じです。違うのは手がかりで、最初から入っている数字の代わりに、点線で囲んだケージの合計が書いてあります。ケージの中では同じ数字を2回使えません。',
  },
  {
    q: '答えは1通りですか？当て推量は要りますか？',
    a: 'どの問題も答えは必ず1通りです。さらに、単一候補・ケージの組み合わせ・45 の法則という手筋だけで解き切れることをコンピュータで確かめた問題だけを出しているので、当て推量は要りません。',
  },
  {
    q: '「組み合わせ」とは何ですか？',
    a: 'ケージのマスを選ぶと、そのマス数と合計で作れる数字の組み合わせを盤の下に出します。たとえば3マスで合計7なら {1,2,4} の1通りしかありません。かんたん・ふつうでは常に、むずかしいでは「組み合わせ」を押したときだけ表示します。',
  },
  {
    q: '今日の1問とは何ですか？',
    a: 'その日はみんなが同じ問題を解く日替わりの1問です。日付はお使いの端末の日付で決まり、毎日解くと連続日数が数えられます。',
  },
  {
    q: 'メモ（候補の書き込み）はできますか？',
    a: 'できます。「メモ」をオンにして数字を押すと、マスに小さく候補を書けます（キーボードなら M で切り替え）。数字を確定すると、同じ行・列・ブロックのメモからその数字が消えます。',
  },
  {
    q: '途中で保存できますか？',
    a: '盤面の保存機能はありません。ページを閉じると解きかけの問題はリセットされます。難易度ごとのベストタイム・クリア回数・今日の1問の連続日数は、お使いのブラウザに保存されます。',
  },
];

const trail = breadcrumbFor('tashizan-nanpre');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'VideoGame',
      name: '足し算ナンプレ',
      url: `${SITE_URL}/tashizan-nanpre/`,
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

      <h1>足し算ナンプレ</h1>
      <p className="lead">
        点線の<strong>ケージの合計</strong>だけを手がかりに1〜9を埋める、ナンプレの変種（キラー型）。答えは必ず1通りです。
      </p>

      <Game />

      <AdUnit position="below-tool" />

      <h2>遊び方</h2>
      <ol>
        <li>タテ・ヨコの各列と、太線で区切られた3×3のブロックに、1〜9を1つずつ入れます（ナンプレと同じ）</li>
        <li>盤は点線のケージに分かれていて、左上の小さな数字がそのケージの合計です</li>
        <li>ケージの中では同じ数字を2回使えません</li>
        <li>マスを選んで数字ボタン（キーボードなら1〜9、矢印で移動、Backspace で消す）で入力します</li>
        <li>重複や合計違いは赤く表示されます。すべて正しく埋まればクリアです</li>
      </ol>
      <p>
        「メモ」をオンにすると候補を小さく書けます（キーボードの M で切り替え）。「元に戻す」で1手ずつ戻せます。
        タイムは最初に数字を入れた瞬間から計ります。
      </p>

      <h2>コツ</h2>
      <ul>
        <li>
          <strong>組み合わせが1通りのケージ</strong>から始めます。2マスで3なら {'{1,2}'}、2マスで17なら {'{8,9}'}、
          3マスで6なら {'{1,2,3}'}、3マスで24なら {'{7,8,9}'} しかありません
        </li>
        <li>
          <strong>45 の法則</strong>：1つの行・列・ブロックの合計は必ず45です。ブロックの中に収まるケージの合計を45から引くと、
          はみ出したマスの合計が分かります
        </li>
        <li>数字が決まったら、普通のナンプレと同じく「その数字が置ける場所が1つしかない」マスを探します</li>
      </ul>

      <h2>足し算ナンプレというパズルについて</h2>
      <p>
        ケージの合計を手がかりにするナンプレは、1990年代から新聞・雑誌で広く遊ばれている定番の変種で、
        海外では「キラー」の名で呼ばれることもあります。このページの問題はすべてコンピュータが自前で生成し、
        答えが1通りであることと、手筋だけで解き切れることを確かめてから出しています。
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
          .filter((g) => g.slug !== 'tashizan-nanpre')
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
