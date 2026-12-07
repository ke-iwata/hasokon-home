import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import {
  AMOUNT_3_AND_OVER,
  AMOUNT_THIRD_CHILD,
  AMOUNT_UNDER_3,
  DATA_CHECKED_AT,
  type Child,
  childLabels,
  describeChange,
  formatYm,
  thirdChildDrops,
  timeline,
} from '@/lib/jido-teate';
import Calculator from './Calculator';

// 本文はビルドした日の内容で固まる（静的書き出し）。「今月」「いま」と書かず、例は日付を固定して lib から作る

const SLUG = 'jido-teate';
const title = '児童手当 計算機｜いくら・次の支給月の振込額・第3子の数え方と、第3子が外れる月の年表';
const description =
  '子どもの生年月日を入れるだけで、児童手当の月額・次の支給月（2・4・6・8・10・12月）に振り込まれる額・年間の合計を計算。大学生の兄姉を数える第3子の数え方（確認書）と、上の子の卒業で第3子が外れて月3万円→1万円に下がる月を年表で示します。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/${SLUG}/` },
  robots: robotsFor('jido-teate'),
};

const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;

const CFA_URL = 'https://www.cfa.go.jp/policies/kokoseido/jidouteate';
const LAW_URL = 'https://laws.e-gov.go.jp/law/346AC0000000073';

// 本文の例：長子（大学生・確認書あり）・次子・三子。年表の「第3子が外れる月」を lib で出す
const toChild = (iso: string, supported = true): Child => {
  const [year, month, day] = iso.split('-').map(Number);
  return { birth: { year, month, day }, supported };
};
const EXAMPLE = [toChild('2008-06-10'), toChild('2013-09-01'), toChild('2018-04-20')];
const EXAMPLE_BASE = { year: 2026, month: 12 };
const exampleDrop = thirdChildDrops(timeline(EXAMPLE, EXAMPLE_BASE))[0];
const exampleText = exampleDrop
  ? describeChange(exampleDrop.change, exampleDrop.period, childLabels(EXAMPLE))
  : '';
const EXAMPLE_NO_CERT = EXAMPLE.map((c, i) => (i === 0 ? { ...c, supported: false } : c));
const exampleNoCertDrop = thirdChildDrops(timeline(EXAMPLE_NO_CERT, EXAMPLE_BASE))[0];

const faq = [
  {
    q: '児童手当はいくらもらえますか？',
    a: `2024年10月分から、0歳〜3歳未満は月${yen(AMOUNT_UNDER_3)}、3歳〜高校生年代（18歳の年度末まで）は月${yen(AMOUNT_3_AND_OVER)}、第3子以降は年齢にかかわらず月${yen(AMOUNT_THIRD_CHILD)}です。所得制限はありません（児童手当法6条）。`,
  },
  {
    q: '第3子の数え方は？大学生の兄姉も数えますか？',
    a: '児童と、その兄姉のうち22歳の年度末（22歳に達した日以後の最初の3月31日）までの子を年上から数えて3番目以降が第3子です。18歳の年度末を過ぎた兄姉は、親が監護に相当する世話をし生計費の相当部分を負担している場合だけ数えます。市区町村に「監護相当・生計費の負担についての確認書」を出す必要があり、出していないと大学生の兄姉は数えられず、下の子は第3子になりません。',
  },
  {
    q: '上の子が大学を卒業すると、児童手当はいつから下がりますか？',
    a: '兄姉が22歳の年度末（3月31日）を迎えると、その翌月の4月分から数えなくなり、第3子だった子が第2子に繰り上がって月3万円が1万円（3歳未満なら1万5千円）に下がります。4月分は6月に振り込まれるので、6月の振込額で気づく人が多い点に注意してください。',
  },
  {
    q: '2月の振込は何月分ですか？',
    a: '児童手当は2・4・6・8・10・12月の年6回、それぞれ前月までの2か月分が振り込まれます（児童手当法8条4項）。2月は12月・1月分、4月は2月・3月分です。支給日は市区町村ごとに決まり、多くは10日前後です。',
  },
  {
    q: '1月に生まれたのに、2月の振込に入っていないのはなぜですか？',
    a: '児童手当は認定の請求をした月の翌月分から支給されます（児童手当法8条2項）。1月に生まれて1月中に請求すれば2月分からで、2月分は4月に振り込まれます。月末に生まれたときなどは、出生の翌日から15日以内に請求すれば、生まれた月の翌月分から受け取れます（いわゆる15日特例）。',
  },
  {
    q: '18歳の誕生日で児童手当は終わりますか？',
    a: '終わりません。18歳に達した日以後の最初の3月31日（高校3年生の年度末）までが対象で、3月分まで支給されます（児童手当法3条1項）。4月1日生まれは誕生日の前日に18歳に達するので、4月2日生まれより1年早く終わります。',
  },
];

const trail = breadcrumbFor('jido-teate');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: '児童手当 計算機',
      url: `${SITE_URL}/${SLUG}/`,
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      dateModified: toolUpdatedAt(SLUG),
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
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>児童手当 計算機</h1>
      <p className="lead">
        子どもの生年月日を並べると、児童手当の<strong>月額・次の支給月の振込額・年間の合計</strong>と、
        大学生の兄姉を含めた<strong>第3子の数え方</strong>を判定します。上の子の卒業で「第3子」が外れて
        月3万円が1万円に下がる月と、最初に減って振り込まれる月（2か月後）も年表で示します。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>児童手当の額の早見表</h2>
      <p>2024年10月分からの額です（所得制限なし）。月を単位に支給されます。</p>
      <table>
        <thead>
          <tr>
            <th>子の年齢</th>
            <th>第1子・第2子</th>
            <th>第3子以降</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>0歳〜3歳の誕生日の月まで</td>
            <td>月{yen(AMOUNT_UNDER_3)}</td>
            <td>月{yen(AMOUNT_THIRD_CHILD)}</td>
          </tr>
          <tr>
            <td>3歳の誕生日の翌月〜18歳の年度末（3月）まで</td>
            <td>月{yen(AMOUNT_3_AND_OVER)}</td>
            <td>月{yen(AMOUNT_THIRD_CHILD)}</td>
          </tr>
        </tbody>
      </table>
      <div className="note">
        法律は「3歳未満」で分けていますが、額は月の初日の年齢で決まるため、
        3歳の誕生日の月までが{yen(AMOUNT_UNDER_3)}です。1日生まれは誕生日の前月の末日に3歳に達しますが、
        「月の初日に生まれた子は出生の日から3年を経過しないもの」という括弧書き（6条2項5号）があるので、
        やはり誕生日の月まで{yen(AMOUNT_UNDER_3)}になります。
      </div>

      <h2>支給月と振り込まれる分</h2>
      <table>
        <thead>
          <tr>
            <th>支給月</th>
            <th>含まれる分</th>
          </tr>
        </thead>
        <tbody>
          {[
            ['2月', '12月・1月分'],
            ['4月', '2月・3月分'],
            ['6月', '4月・5月分'],
            ['8月', '6月・7月分'],
            ['10月', '8月・9月分'],
            ['12月', '10月・11月分'],
          ].map(([pay, months]) => (
            <tr key={pay}>
              <td>{pay}</td>
              <td>{months}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        支給日は市区町村ごとに決まります（多くは10日前後で、休日なら前の営業日）。
        公務員は市区町村ではなく勤務先から支給されます（額は同じです）。
      </p>

      <h2>第3子の数え方と確認書</h2>
      <p>
        第3子かどうかは、児童と<strong>22歳の年度末までの兄姉</strong>を年上から数えて決まります。
        18歳の年度末を過ぎた兄姉は、親が監護に相当する世話をし、生計費の相当部分を負担している場合だけ数えます。
        市区町村に<strong>「監護相当・生計費の負担についての確認書」</strong>を出して認めてもらう仕組みで、
        出していないと大学生の兄姉は数えられません。
      </p>
      <p>
        例：2008年6月生まれ（大学生）・2013年9月生まれ・2018年4月生まれの3人。確認書を出していれば、
        3人目は長子が22歳の年度末を迎えるまで第3子です。{exampleText}。
        {exampleNoCertDrop && (
          <>
            確認書を出していないと、長子が18歳の年度末を過ぎた{formatYm(exampleNoCertDrop.period.from)}分から、
            もう第2子として数えられます。
          </>
        )}
      </p>

      <h2>受け取り始める月（15日特例）</h2>
      <p>
        児童手当は、市区町村に認定の請求をした月の<strong>翌月分から</strong>支給されます（児童手当法8条2項）。
        さかのぼっては受け取れないので、出生・転入のあとは早めに請求します。
        月末に生まれた・引っ越したときでも、<strong>その翌日から15日以内</strong>に請求すれば、
        出生・転入の月の翌月分から受け取れます（いわゆる15日特例。転入などは同条3項）。
        この計算機は、出生の翌月分から受け取る前提で計算しています。
      </p>

      <h2>この計算に乗らないもの</h2>
      <ul>
        <li>別居・離婚・施設入所・海外在住の子、受給者と生計が別の兄姉（受給者や数え方が変わります）</li>
        <li>児童扶養手当・自治体独自の上乗せの給付（別の制度です）</li>
        <li>2024年9月分以前の額・所得制限（改正前の制度）</li>
      </ul>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current={SLUG} />

      <ToolMeta slug={SLUG} ymyl>
        出典：
        <a href={CFA_URL} target="_blank" rel="nofollow noopener noreferrer">
          こども家庭庁「児童手当」
        </a>
        、
        <a href={LAW_URL} target="_blank" rel="nofollow noopener noreferrer">
          e-Gov法令検索「児童手当法」
        </a>
        （3条・4条・6条・8条。{DATA_CHECKED_AT.replace(/^(\d+)-0?(\d+)-0?(\d+)$/, '$1年$2月$3日')}確認）。
        支給日・確認書の様式はお住まいの市区町村の案内をご確認ください。
      </ToolMeta>
    </>
  );
}
