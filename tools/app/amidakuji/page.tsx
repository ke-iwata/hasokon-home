import type { Metadata } from 'next';
import Link from 'next/link';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import { MAX_PEOPLE } from '@/lib/amidakuji';
import { robotsFor, SITE_URL } from '@/lib/registry';
import Calculator from './Calculator';
import { BIAS_TABLE, BIAS_TRIALS, biasFor, percent } from './tables';

/**
 * あみだくじ。仕様: docs/features/amidakuji.md
 *
 * 本文で「公平」と書くときは、必ず「誰がどの当たりになる確率も 1/人数」と根拠を添える（仕様書「ページの本文」）。
 * 「横線の偏り」の数字は tables.ts（lib の素朴な作り方を固定の種で回したもの）から出し、手で書かない。
 */

const title = 'あみだくじ（無料・登録不要）— 名前と当たりを入れるだけ。席替え・プレゼント交換に';
const description =
  '名前と当たりを入れると公平なあみだくじを作ります。結果は乱数で先に決めるので誰がどこに当たる確率も同じ。みんなで横線を足す遊び方、プレゼント交換で自分のものに当たらない設定、結果の一覧と印刷つき。最大30人。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/amidakuji/` },
  robots: robotsFor('amidakuji'),
};

const few5 = biasFor(5, 3);
const few8 = biasFor(8, 5);

const faq = [
  {
    q: '何人まで使えますか？',
    a: `2〜${MAX_PEOPLE}人です。8人以上をスマホで開いたときなど、縦線の間隔が狭くなる場合は、はしごを横向きに回して表示します（名前を左に、当たりを右に並べ、縦にスクロールして読めます）。31人以上ははしごが読めなくなるので、グループ分けやルーレットをお使いください。`,
  },
  {
    q: '横線を足すと結果は変わりますか？',
    a: '変わります。足した横線は結果に必ず効くので、「自分の線で運命が変わった」ことは本当です。ただし、隠れた上の部分は全員が線を足し終えて「開く」を押した瞬間に決まり、最終結果が一様な乱数になるように作られます。そのため、誰がどんな線を足しても、誰がどの当たりになる確率も 1/人数 のままで、公平さは崩れません。',
  },
  {
    q: '結果はどこかに送信・保存されますか？',
    a: '送信しません。あみだくじはすべてブラウザの中で作っています。名前と当たりは次に開いたときのためにお使いの端末（ローカルストレージ）にだけ残しますが、結果は保存しません。ページを閉じたり再読み込みしたりすると、開く前の結果は捨てられます（都合のいい結果が出るまで引き直す、ができないようにするためです）。',
  },
  {
    q: 'ルーレットやグループ分けとの使い分けは？',
    a: '全員の割り当て（誰がどの席・どの係・どのプレゼントか）を一度に決めるならあみだくじ、1人ずつ当たりを発表していく演出ならルーレット、何人かずつの班に分けるならグループ分けが向いています。',
  },
  {
    q: 'プレゼント交換で、自分の持ってきたものに当たることはありますか？',
    a: '「プレゼント交換」を選ぶとありません。最終結果を「誰も自分の番号に当たらない並べ方」の中から等しい確率で引くので、みんなで横線を足しても自分のプレゼントには当たりません。2人のときは交換する1通りだけになります。',
  },
];

const trail = breadcrumbFor('amidakuji');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: 'あみだくじ',
      url: `${SITE_URL}/amidakuji/`,
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      dateModified: toolUpdatedAt('amidakuji'),
      publisher: PUBLISHER_REF,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'JPY' },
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

      <h1>あみだくじ</h1>
      <p className="lead">
        名前と当たり（席・係・景品）を入れて「開く」を押すだけ。誰がどの当たりになる確率も 1/人数 の、公平なあみだくじです。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>使い方</h2>
      <ol>
        <li>参加者の名前と、当たり（席番号・係・景品など）を1行に1つずつ入れます。用途を選ぶと当たりを自動で入れます。</li>
        <li>紙のあみだくじのように遊ぶなら「みんなで線を足す」を選び、順番に好きな位置へ横線を1本ずつ足します。</li>
        <li>「開く」を押すと幕が上がり、線を辿って結果が出ます。結果は一覧表でも確かめられ、コピー・印刷もできます。</li>
      </ol>

      <h2>このあみだくじが公平な理由</h2>
      <p>
        人が引くあみだくじや、横線をでたらめに置いていく作り方では、横線が少ないうちは
        <strong>自分の真下に落ちやすく、反対の端にはまず届きません。</strong>
        各段で左から順に、隣と横線を確率1/2で結ぶ作り方で{BIAS_TRIALS.toLocaleString('ja-JP')}回ずつ試すと、5人・3段では1番の人が1番の下に落ちる確率が
        {percent(few5.straight)}（公平なら{percent(few5.fair)}）、8人・5段では{percent(few8.straight)}（公平なら
        {percent(few8.fair)}）でした。
      </p>
      <table>
        <caption>横線をでたらめに置いたときの偏り（各{BIAS_TRIALS.toLocaleString('ja-JP')}回）</caption>
        <thead>
          <tr>
            <th scope="col">人数</th>
            <th scope="col">段数</th>
            <th scope="col">1番が1番の下に落ちる</th>
            <th scope="col">1番が反対の端に落ちる</th>
            <th scope="col">公平なら</th>
          </tr>
        </thead>
        <tbody>
          {BIAS_TABLE.map((r) => (
            <tr key={`${r.n}-${r.rows}`}>
              <td>{r.n}人</td>
              <td>{r.rows}段</td>
              <td>{percent(r.straight)}</td>
              <td>{percent(r.farEnd)}</td>
              <td>{percent(r.fair)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        そこでこのあみだくじは順序を逆にしています。「開く」を押した瞬間に、<strong>まず最終結果（誰がどの当たりか）をブラウザの暗号用の乱数で一様に引き</strong>、
        それから、その結果になるはしごを描きます。はしごの形に関係なく、誰がどの当たりになる確率も 1/人数 です。
        見た目の横線は、結果を変えない「打ち消し合う線の組」を足して、紙のあみだくじらしい本数にしています。
      </p>
      <p>
        みんなで横線を足したときは、足した線を下の段に、隠れた線を上の段に置きます。上の段は全員が線を足し終えてから
        「みんなの線が作る並べ替え」を打ち消すように決めるので、誰がどんな線を足しても最終結果は一様なまま、
        つまり誰がどの当たりになる確率も 1/人数 です。
      </p>

      <h2>プレゼント交換で自分のものに当たらない仕組み</h2>
      <p>
        「プレゼント交換」を選ぶと、当たりの欄に「◯◯さんのプレゼント」が名前と同じ順で入ります。最終結果は「誰も自分の番号に当たらない並べ方」
        （完全順列）の中から等しい確率で引くので、みんなで横線を足しても自分の持ってきたものには当たりません。
        引いた並べ方に自分のものに当たる人がいたら、捨てて引き直しています。
      </p>

      <h2>席替え・係決め・罰ゲームに</h2>
      <ul>
        <li>
          <strong>席替え</strong> — 席番号を1から人数ぶん自動で入れます。結果を印刷して黒板に貼れます。
        </li>
        <li>
          <strong>係・当番決め</strong> — 係の名前を入れます。人数より係が少ないときは、残りが「はずれ」になります。
        </li>
        <li>
          <strong>罰ゲーム・当たり1本</strong> — 1本だけ「当たり」、残りを「はずれ」にします。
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

      <RelatedTools current="amidakuji" />

      <p style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>
        関連ツール：<Link href="/roulette/">ルーレット</Link>
        ／
        <Link href="/group/">グループ分け</Link>
        ／
        <Link href="/dice/">サイコロ</Link>
      </p>

      <ToolMeta slug="amidakuji" />
    </>
  );
}
