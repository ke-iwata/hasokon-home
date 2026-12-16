import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import Calculator from './Calculator';

// 仕様: docs/features/konin-hiyo-keisan.md

const title = '婚姻費用 計算ツール｜別居中の生活費を裁判所の算定表（令和元年版）で計算';
const description =
  '別居中の配偶者に払う・もらう生活費（婚姻費用）の月額の目安を、家庭裁判所の標準算定方式で計算。双方の年収と子の人数・年齢を入れると算定表の欄まで出ます。子が双方に分かれて住む場合や、離婚後の養育費との比較にも対応。登録不要・相談誘導なし';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/konin-hiyo-keisan/` },
  robots: robotsFor('konin-hiyo-keisan'),
};

const faq = [
  {
    q: '婚姻費用とは何ですか？',
    a: '夫婦が分担する生活費のことで、民法760条は「夫婦は、その資産、収入その他一切の事情を考慮して、婚姻から生ずる費用を分担する」と定めています。別居していても婚姻が続いている間はこの分担の義務は残るので、収入の多い側は少ない側に、配偶者本人と子の生活費を支払うのが原則です。額は家庭裁判所の標準算定方式（算定表）を目安に決めるのが一般的です。',
  },
  {
    q: '養育費とどう違いますか？',
    a: '養育費は離婚した後の子の生活費だけですが、婚姻費用は配偶者本人の生活費も含みます。そのため同じ年収・同じ子の構成なら、婚姻費用のほうが養育費より高くなるのがふつうです。離婚が成立すると婚姻費用の分担は終わり、子の養育費に切り替わります。この計算機では、同じ入力で離婚後の養育費の目安も並べて出しています。',
  },
  {
    q: '相手のほうが収入が少なくても請求されることはありますか？',
    a: 'あります。婚姻費用は双方の基礎収入（年収から税・社会保険料・仕事のための経費などを除いた額）の合計を、それぞれの世帯の人数と子の年齢で分け合う考え方で計算します。収入の多い側が子と一緒に暮らしている場合などは、収入の少ない側に支払う額が出ないこともあり、逆に収入の多い側が請求する側になることもあります。この計算機は、入力した向きで支払う額が出ないときに、立場を入れ替えた額を「逆向きに請求できる目安」として出します。',
  },
  {
    q: '住宅ローンを払っている場合はどうなりますか？',
    a: '算定表は住宅ローンを考慮していません。たとえば家を出た側がローンを払い続け、相手がその家に住んでいる場合は、住居費を二重に負担していることになるので、調停・審判では個別の事情として婚姻費用から一定額を差し引く扱いがされることがあります。どの程度考慮されるかは事情によって異なるので、この計算機の額はローンを考慮しない目安として見てください。私立学校の学費や持病の医療費なども同じく個別に考慮されます。',
  },
  {
    q: '話し合いで決まらないときはどうすればよいですか？',
    a: '家庭裁判所に「婚姻費用の分担請求調停」を申し立てることができます。調停では、双方の収入がわかる資料（源泉徴収票・確定申告書など）をもとに、算定表を参考にして話し合います。話し合いがまとまらず調停が不成立になった場合は、自動的に審判の手続きに移り、裁判官が一切の事情を考慮して額を決めます。決まった後に収入の大きな変化などの事情の変更があれば、額の変更を求める調停を申し立てることもできます。',
  },
  {
    q: '入力した年収はどこかに送られますか？',
    a: '送られません。計算はすべてお使いのブラウザの中で行っていて、入力した年収や結果をサーバーに送ったり、ブラウザに保存したりはしていません。ページを閉じると入力は消えます。アクセス解析では「計算が使われたこと」と子の住み方の区分だけを記録しており、年収や金額は送っていません。',
  },
];

const trail = breadcrumbFor('konin-hiyo-keisan');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: '婚姻費用 計算ツール',
      url: `${SITE_URL}/konin-hiyo-keisan/`,
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      dateModified: toolUpdatedAt('konin-hiyo-keisan'),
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

      <h1>婚姻費用 計算ツール</h1>
      <p className="lead">
        別居中の配偶者に払う・もらう生活費（婚姻費用）の月額の目安を、家庭裁判所が使う標準算定方式で計算します。算定表の欄、
        <strong>子が双方に分かれて住む場合</strong>、<strong>離婚した後の養育費</strong>
        との比較まで出ます。登録不要・相談への誘導なしで使えます。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>婚姻費用の計算手順（標準算定方式）</h2>
      <p>
        裁判所の婚姻費用の算定表（表10〜表19）は、次の方式で計算した結果を1万円または2万円の幅にまとめた早見表です。この計算機は表の値を写すのではなく、方式そのものを計算しています。
      </p>
      <ol>
        <li>
          <strong>基礎収入を出す</strong> — 年収 × 基礎収入割合。割合は給与所得者で38〜54%、自営業者で48〜61%（養育費と同じ表です）
        </li>
        <li>
          <strong>生活費指数で世帯ごとに分ける</strong> — 親は100、子は0〜14歳が62・15歳以上が85。請求する側と住む子の指数の合計を Cr、支払う側と住む子の指数の合計を Ca とします
        </li>
        <li>
          <strong>請求する側の世帯の生活費を出す</strong> — Z ＝（X ＋ Y）×（100 ＋ Cr）÷（200 ＋ Cr ＋ Ca）。X・Y は支払う側・請求する側の基礎収入です
        </li>
        <li>
          <strong>分担額を出す</strong> — Z − Y が婚姻費用の年額で、12で割ると月額になります
        </li>
      </ol>
      <p>
        子がいないときは表10、子が全員請求する側と住んでいるときは表11〜表19と同じ結果になります。
        <strong>子が支払う側と住んでいる・双方に分かれて住んでいる場合は算定表がありません</strong>
        。この計算機は同じ式で手計算した目安を出し、その旨を結果に添えています。
      </p>

      <h3>支払う側にならないとき（逆向きの請求）</h3>
      <p>
        Z − Y が0以下になるときは、入力した「支払う側」は支払う側になりません。この計算機は立場を入れ替えて計算し直し、逆向きに請求できる目安を出します。入れ替えるときは年収と収入の種別だけでなく、<strong>子がどちらと住んでいるかの割り当ても入れ替わります</strong>
        （入れ替える前に「支払う側と住む」だった子は、入れ替えた後の「請求する側と住む」子になります）。
      </p>

      <h3>離婚後の養育費との違い</h3>
      <p>
        婚姻費用は配偶者本人の生活費を含むので、同じ年収・同じ子の構成なら養育費より高くなるのがふつうです。離婚が成立すると婚姻費用は止まり、養育費に切り替わります。この計算機では子が全員請求する側と住むときに、同じ入力の養育費の目安と、取り決めずに離婚した場合の法定養育費（子1人月2万円。2026年4月1日以降の離婚）を並べています。
      </p>

      <h3>算定表の範囲を超える場合</h3>
      <p>
        算定表が想定しているのは、年収が給与2,000万円・自営1,567万円まで、子は3人までです。これを超える場合は方式をそのまま延長した額が妥当とは限らないので、
        <strong>この計算機は範囲外では金額を出しません</strong>（養育費 計算機と同じ扱いです）。
      </p>

      <div className="note">
        この計算機は、住宅ローン・私立学校の学費・持病の医療費といった個別の事情による増減や、別居を始めた時期にさかのぼる過去分の額は計算しません。いつの分から支払うかは個別の判断で、調停・審判では一般に請求した時点以降の分が対象とされることが多いとされています。
      </div>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current="konin-hiyo-keisan" />

      <ToolMeta slug="konin-hiyo-keisan" ymyl="legal">
        出典：裁判所「
        <a
          href="https://www.courts.go.jp/toukei_siryou/siryo/H30shihou_houkoku/index.html"
          target="_blank"
          rel="nofollow noopener noreferrer"
        >
          平成30年度司法研究（養育費，婚姻費用の算定に関する実証的研究）の報告について
        </a>
        」（令和元年12月23日公表。標準算定方式・婚姻費用の算定表（表10〜表19）と、その説明書）、裁判所「
        <a
          href="https://www.courts.go.jp/saiban/syurui/syurui_kazi/kazi_07_03/"
          target="_blank"
          rel="nofollow noopener noreferrer"
        >
          婚姻費用の分担請求調停
        </a>
        」、民法760条にもとづき作成。
      </ToolMeta>
    </>
  );
}
