import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import PublicToolLink, { ToolLink } from '@/app/PublicToolLink';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import { calcShokiHiyo, checkBrokerage, taxIncludedPart } from '@/lib/shoki-hiyo';
import Calculator from './Calculator';

/*
 * 賃貸の初期費用 計算機
 * 仕様: docs/features/hikkoshi-shoki-hiyo.md
 *
 * 例の額は本文に手で書かず、lib の関数で作る（docs/features/thin-tool-content.md）。
 * 個別の不動産会社・ポータル名、値引き交渉のコツ、違法・不当の断定は書かない。
 * 保証料の相場の数字も書かない（FAQ 7）。
 */

const SLUG = 'shoki-hiyo';

const title = '賃貸の初期費用 計算機｜敷金・礼金・前家賃・日割りと仲介手数料の上限（0.55か月）';
const description =
  '家賃・共益費・敷金／礼金の月数・入居日を入れると、賃貸の契約時に払う初期費用を項目ごとに計算。入居月の日割り・前家賃、戻る見込みのある敷金を分けて出し、仲介手数料は告示の上限（承諾がなければ借主からは家賃の0.55か月分）と見積もりを比べます。消費税の課税・非課税も。登録不要・無料。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/${SLUG}/` },
  robots: robotsFor('shoki-hiyo'),
};

const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;

// 本文の例（仕様書のテストと同じ入力）
const example = calcShokiHiyo({
  rent: 80_000,
  fee: 5_000,
  moveIn: { year: 2027, month: 3, day: 20 },
  deposit: { kind: 'months', months: 1 },
  keyMoney: { kind: 'months', months: 1 },
  brokerageQuote: 44_000,
  prepay: 'next-month',
  guarantee: null,
  insurance: null,
  keyChange: null,
  other: null,
})!;
const exRow = (id: string) => example.rows.find((r) => r.id === id)!.amount;
const cap80k = checkBrokerage(80_000, 0, null);

const faq = [
  {
    q: '仲介手数料は家賃の1か月分が上限ではないのですか？',
    a: `国土交通大臣の告示（昭和45年建設省告示第1552号）では、貸借の媒介で宅建業者が受けられる報酬は、貸主と借主の双方から受ける合計で家賃の1.1か月分（消費税込み）以内です。そのうえで、居住用の建物では、依頼者の一方（たとえば借主）から受けられるのは、媒介の依頼を受けるに当たってその依頼者の承諾を得ている場合を除き、家賃の0.55か月分以内と決まっています。家賃8万円なら、承諾がなければ借主からは${yen(cap80k.capOneSide)}まで、承諾があっても双方の合計で${yen(cap80k.capTotal)}までです。消費税の課税事業者でない業者の場合は上限の倍率が少し低くなります。`,
  },
  {
    q: '「承諾」とは何ですか。いつ求められますか？',
    a: '告示は、0.55か月分を超えて借主から受けられるのは「媒介の依頼を受けるに当たって」借主の承諾を得ている場合としています。つまり、部屋探しを頼む（媒介を依頼する）時点での承諾が前提です。見積書で初めて1か月分と知った場合は、いつ・どの書面で承諾したことになっているのかを業者に確かめましょう。個別の契約が告示に合っているかの判断が要るときは、都道府県の宅地建物取引業の相談窓口に相談できます。',
  },
  {
    q: '敷金は全額戻りますか？',
    a: '民法622条の2で、敷金は賃貸借が終わって部屋を明け渡したとき、未払いの家賃などを差し引いた残りを返すものと決まっています。また民法621条で、ふつうに住んでいてできた傷み（通常損耗）や年数による劣化は、借主の原状回復の義務に含まれません。国土交通省の「原状回復をめぐるトラブルとガイドライン」もこの考え方です。ただし、契約に敷引き・償却（敷金のうち一定額を返さない）の定めがあれば、その分は戻りません。いくら戻るかは契約と部屋の状態しだいなので、このツールは「戻る見込みのあるお金」として合計とは別に示すだけにしています。',
  },
  {
    q: '礼金・家賃に消費税はかかりますか？',
    a: '居住用の住宅の家賃は消費税が非課税です（消費税法 別表第二）。共益費や、敷金・保証金・一時金のうち返さない部分（礼金など）も家賃に含まれるので非課税です。返す前提の敷金は、そもそも消費税の対象外（不課税）です。一方、仲介手数料・鍵交換・ハウスクリーニング・消毒などのサービスの料金には10%の消費税がかかります。保証会社の保証料と火災保険料は非課税です。',
  },
  {
    q: '前家賃とは何ですか。入居日で合計はどう変わりますか？',
    a: '家賃は前払い（翌月分を当月末までに払う）が多いので、契約時に入居月の日割り家賃と翌月分の家賃をまとめて払うことがあり、これを前家賃と呼びます。月の後半に入居すると、日割りは少なくても翌月分が1か月まるごと乗るので、契約時の支払いは大きく見えます。上の計算機の「入居日を月末にずらすと」で、同じ条件のまま入居日だけを当月末・翌月1日にした合計を並べています。どちらが得かは住む期間と引っ越しの事情で決まるので、このツールは判断しません。',
  },
  {
    q: '長期の空家の特例（2024年7月〜）で借主の負担は増えますか？',
    a: '2024年7月1日から、長期間使われていない空家などの貸借では、宅建業者が貸主から受けられる報酬が増えました（貸主と借主から受ける合計で家賃の2.2か月分まで）。ただし、借主から受けられる上限は変わっていません。居住用で承諾がなければ、借主からは今までどおり家賃の0.55か月分までです。',
  },
  {
    q: '保証会社の保証料の相場はいくらですか？',
    a: '保証料は保証会社・プラン・入居者の条件で大きく違うため、このツールでは相場の数字を書かず、既定の額も入れていません。見積書や保証会社の案内に書かれた額（または率）をそのまま入れてください。入れたときだけ合計に足します。',
  },
];

const trail = breadcrumbFor('shoki-hiyo');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: '賃貸の初期費用 計算機',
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

const EGOV = (lawId: string) => `https://laws.e-gov.go.jp/law/${lawId}`;
const ext = { target: '_blank', rel: 'nofollow noopener noreferrer' } as const;

const TAX_TABLE: [string, string, string][] = [
  ['家賃・共益費（居住用）', '非課税', '消費税法 別表第二 13号'],
  ['礼金（返さない一時金）', '非課税', '家賃に含まれる（国税庁 No.6226）'],
  ['敷金（返す前提）', '不課税', '資産の譲渡等の対価ではない'],
  ['仲介手数料・鍵交換・クリーニング・消毒', '課税（10%）', 'サービスの対価'],
  ['保証会社の保証料', '非課税', '別表第二 3号（信用の保証）'],
  ['火災保険（家財）料', '非課税', '別表第二 3号（保険料）'],
];

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>賃貸の初期費用 計算機</h1>
      <p className="lead">
        家賃・共益費・敷金／礼金・入居日を入れると、契約時に払う額を<strong>項目ごと</strong>に出します。
        <strong>戻る見込みのある敷金</strong>を分け、仲介手数料は<strong>告示の上限（承諾がなければ借主からは家賃の0.55か月分）</strong>
        と見積もりを比べます。入力はどこにも送りません。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>初期費用の項目：戻るお金と戻らないお金</h2>
      <p>
        賃貸の契約時に払うお金は、おおまかに<strong>敷金</strong>（退去時に精算して戻る前提のお金）、<strong>礼金</strong>（貸主に払い、戻らないお金）、
        <strong>前家賃</strong>（入居月の日割りと翌月分）、<strong>仲介手数料</strong>、保証会社の保証料・火災保険・鍵交換などに分かれます。
      </p>
      <p>
        たとえば家賃8万円・共益費5千円・敷金1か月・礼金1か月で3月20日に入居し、前家賃を翌月分まで払う場合、敷金 {yen(exRow('deposit'))}・礼金{' '}
        {yen(exRow('key-money'))}・3月の日割り {yen(exRow('prorated'))}（{example.proratedDays}日分）・4月分 {yen(exRow('next-month'))}・仲介手数料{' '}
        {yen(exRow('brokerage'))}で、合計 <strong>{yen(example.total)}</strong>（家賃の{example.monthsOfRent.toFixed(1)}か月分）です。このうち敷金の{' '}
        {yen(example.refundable)}は戻る見込みのあるお金で、戻らないお金は {yen(example.nonRefundable)}です。
      </p>

      <h2>仲介手数料の上限：1.1か月と0.55か月</h2>
      <p>
        宅地建物取引業法46条にもとづく国土交通大臣の告示（昭和45年建設省告示第1552号 第4）で、貸借の媒介の報酬は、
        <strong>貸主と借主の双方から受ける合計で家賃の1.1か月分以内</strong>（消費税込み）です。さらに居住用の建物では、
        <strong>依頼者の一方から受けるのは、媒介の依頼を受けるに当たって承諾を得ている場合を除き、家賃の0.55か月分以内</strong>
        と決まっています。家賃8万円なら、承諾がなければ借主からは {yen(cap80k.capOneSide)}まで、承諾があっても合計 {yen(cap80k.capTotal)}までです。
      </p>
      <p>
        見積もりの額が0.55か月分を超えていても、それだけで違法とは限りません（承諾があれば受けられます）。上の計算機は「承諾があるときだけ受けられる額か」「告示の上限を超えているか」を事実として示すだけで、判断はしません。
      </p>

      <h2>消費税がかかる項目・かからない項目</h2>
      <p>入力した額は税込みとして扱い、課税の項目だけ「うち消費税」を内訳に出します（税込み額 × 10 ÷ 110 の円未満切り捨て。仲介手数料 88,000円なら {yen(taxIncludedPart(88_000))}）。</p>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th scope="col">項目</th>
              <th scope="col">居住用の扱い</th>
              <th scope="col">根拠</th>
            </tr>
          </thead>
          <tbody>
            {TAX_TABLE.map(([item, cls, basis]) => (
              <tr key={item}>
                <th scope="row">{item}</th>
                <td>{cls}</td>
                <td>{basis}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>計算式</h2>
      <ul>
        <li>敷金・礼金（月数で入れたとき）＝ 家賃 × 月数（共益費は含めない）</li>
        <li>入居月の日割り ＝ （家賃＋共益費）× 入居日から月末までの日数 ÷ その月の日数（円未満切り捨て）</li>
        <li>前家賃（翌月分まで）＝ 日割り ＋ 翌月の家賃＋共益費</li>
        <li>仲介手数料の上限 ＝ 家賃 × 0.55（承諾なし・借主から）／家賃 × 1.1（双方の合計）。いずれも円未満切り捨て</li>
        <li>保証料（率で入れたとき）＝ （家賃＋共益費）× 率</li>
      </ul>
      <PublicToolLink slug="hiwari-keisan">
        <p>
          日割りを30日割・365日割で計算する契約もあります。方式ごとの額は<ToolLink slug="hiwari-keisan">日割り計算</ToolLink>で比べられます。
        </p>
      </PublicToolLink>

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
        仲介手数料は e-Gov 法令検索の
        <a href={EGOV('327AC1000000176')} {...ext}>宅地建物取引業法</a>（46条）と
        <a href="https://www.pref.osaka.lg.jp/o130200/kenshin/kokuji/index.html" {...ext}>
          昭和45年建設省告示第1552号（大阪府の掲載）
        </a>
        、長期の空家等の特例は国土交通省「
        <a href="https://www.mlit.go.jp/report/press/tochi_fudousan_kensetsugyo16_hh_000001_00073.html" {...ext}>
          不動産業による空き家対策推進プログラム
        </a>
        」、敷金・原状回復は<a href={EGOV('129AC0000000089')} {...ext}>民法</a>（621条・622条の2）と国土交通省「
        <a href="https://www.mlit.go.jp/jutakukentiku/house/jutakukentiku_house_tk3_000020.html" {...ext}>
          原状回復をめぐるトラブルとガイドライン
        </a>
        」、消費税は<a href={EGOV('363AC0000000108')} {...ext}>消費税法</a>（6条・別表第二）と国税庁「
        <a href="https://www.nta.go.jp/taxes/shiraberu/taxanswer/shohi/6226.htm" {...ext}>No.6226 住宅の貸付け</a>
        」にもとづいています。個別の契約や見積もりが告示に合っているかの判断はしません。
      </ToolMeta>
    </>
  );
}
