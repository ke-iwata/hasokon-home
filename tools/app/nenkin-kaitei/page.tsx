import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import PublicToolLink, { ToolLink } from '@/app/PublicToolLink';
import {
  BASIC_FULL_BASE,
  birthBoundaryLabel,
  dateLabel,
  latestRevision,
  nextDay,
  pctLabel,
} from '@/lib/nenkin-kaitei';
import Calculator from './Calculator';

// 段階 A（wip）の title。令和9年度の行を足して public にする PR で、
// 仕様書の「title（段階 B の案）」に差し替える（docs/features/nenkin-kaitei-keisan.md の registry）
const title = '年金額 改定 計算機｜4月分から いくら増える？基礎年金・厚生年金を分けて計算';
const description =
  'いまの年金額を老齢基礎年金と厚生年金（報酬比例）に分けて入れ、生年月日も入れると、改定後の年額・6月の振込額（2か月分）・増える額を計算。厚生労働省が公表した改定率だけを使い、新規裁定者（67歳以下）と既裁定者（68歳以上）の違い、マクロ経済スライドの内訳も表で。登録不要。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/nenkin-kaitei/` },
  robots: robotsFor('nenkin-kaitei'),
};

const row = latestRevision();
const yenNum = (v: number) => v.toLocaleString('ja-JP');

const faq = [
  {
    q: '年金はいつから増えますか？',
    a: `改定後の額になるのは4月分からです。年金は2か月分ずつ後払いなので、4月分・5月分がまとめて振り込まれる6月15日（${row.era}は${dateLabel(row.firstPaymentOn)}）の振込から増えます。4月・5月に振り込まれるのは2月分・3月分なので、改定前の額のままです。`,
  },
  {
    q: '物価ほど増えないのはなぜですか？',
    a: `年金額は物価だけでなく賃金の伸び（名目手取り賃金変動率）に合わせて改定され、そこからマクロ経済スライド（現役世代の人数の減り方と平均余命の伸びによる調整）が差し引かれるためです。${row.era}は物価変動率${pctLabel(row.priceRate)}・名目手取り賃金変動率${pctLabel(row.wageRate)}で、賃金のほうが低かったため賃金を基準にし、スライドで基礎年金${pctLabel(row.slideBasic)}・報酬比例${pctLabel(row.slideEarnings)}を調整して、改定率は基礎年金${pctLabel(row.revisionBasicNew)}・報酬比例${pctLabel(row.revisionEarningsNew)}になりました。`,
  },
  {
    q: '68歳以上と67歳以下で増え方が違いますか？',
    a: `違うことがあります。その年度中に68歳になる人より上（既裁定者）は物価変動率、それより若い人（新規裁定者）は賃金変動率を基準にします。ただし物価が賃金を上回る年は、既裁定者も賃金変動率を使うので同じ率になります。${row.era}はこれに当たり、全員が同じ改定率でした。境目は年齢ではなく生年月日で決まり、${row.era}は${birthBoundaryLabel(row.existingFromBirthOnOrBefore)}以前の生まれが既裁定者です。`,
  },
  {
    q: '老齢基礎年金の満額はいくらですか？',
    a: `${row.era}は年${yenNum(row.basicFullYearly)}円（昭和31年4月2日以後生まれ）、年${yenNum(row.basicFullYearlyOlder)}円（昭和31年4月1日以前生まれ）です。満額は${yenNum(BASIC_FULL_BASE)}円に国民年金法の「改定率」を掛けて100円単位に丸めた額で、改定率が毎年度改定されるので満額も毎年変わります。`,
  },
  {
    q: '手取りはいくら増えますか？',
    a: '本ツールが出すのは額面です。年金からは所得税・住民税・介護保険料・国民健康保険料（後期高齢者医療保険料）が差し引かれることがあり、額面が増えると差し引かれる額も変わります。所得税の源泉徴収は年金の源泉徴収 計算機で確かめられます。',
  },
  {
    q: '年金額改定通知書の額とずれるのはなぜですか？',
    a: '報酬比例部分は、過去の給与を「再評価率」で今の価値に直して一人ひとり計算されます。本ツールは「いまの額 × 報酬比例の改定率」の目安なので、通知書の額と数円〜数百円ずれることがあります。加給年金・振替加算は改定を反映していません。正確な額は年金額改定通知書・ねんきんネットでご確認ください。',
  },
];

const trail = breadcrumbFor('nenkin-kaitei');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: '年金額 改定 計算機',
      url: `${SITE_URL}/nenkin-kaitei/`,
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      dateModified: toolUpdatedAt('nenkin-kaitei'),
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

      <h1>年金額 改定 計算機</h1>
      <p className="lead">
        年金額は毎年4月分から改定されます。いまの年金額を<strong>老齢基礎年金と厚生年金（報酬比例）に分けて</strong>
        入れ、生年月日も入れると、改定後の年額・6月の振込額（2か月分）・増える額を出します。
        改定率は厚生労働省が1月下旬に発表する公表値だけを使い、発表前に予想の率では計算しません。入力はどこにも送信・保存しません。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>{row.era}の改定率の内訳</h2>
      <table>
        <thead>
          <tr>
            <th>項目</th>
            <th>基礎年金</th>
            <th>厚生年金（報酬比例）</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style={{ textAlign: 'left' }}>物価変動率</td>
            <td colSpan={2}>{pctLabel(row.priceRate)}</td>
          </tr>
          <tr>
            <td style={{ textAlign: 'left' }}>名目手取り賃金変動率</td>
            <td colSpan={2}>{pctLabel(row.wageRate)}</td>
          </tr>
          <tr>
            <td style={{ textAlign: 'left' }}>マクロ経済スライドによる調整</td>
            <td>{pctLabel(row.slideBasic)}</td>
            <td>{pctLabel(row.slideEarnings)}</td>
          </tr>
          <tr>
            <td style={{ textAlign: 'left' }}>改定率（新規裁定者・67歳以下）</td>
            <td>{pctLabel(row.revisionBasicNew)}</td>
            <td>{pctLabel(row.revisionEarningsNew)}</td>
          </tr>
          <tr>
            <td style={{ textAlign: 'left' }}>改定率（既裁定者・68歳以上）</td>
            <td>{pctLabel(row.revisionBasicExisting)}</td>
            <td>{pctLabel(row.revisionEarningsExisting)}</td>
          </tr>
        </tbody>
      </table>
      <p>
        既裁定者は<strong>{birthBoundaryLabel(row.existingFromBirthOnOrBefore)}以前の生まれ</strong>、新規裁定者は
        {birthBoundaryLabel(nextDay(row.existingFromBirthOnOrBefore))}以後の生まれです（その年度中に68歳に到達するかで分かれ、
        4月1日時点の年齢では判定しません。年齢は誕生日の前日に1つ上がるので、4月1日生まれは前の年度に到達します）。
        {row.era}の改定後の額は{dateLabel(row.firstPaymentOn)}の振込（4・5月分）から反映されました。
      </p>

      <h2>改定の決まり方</h2>
      <ul>
        <li>
          <strong>新規裁定者（67歳以下）</strong>は名目手取り賃金変動率、<strong>既裁定者（68歳以上）</strong>
          は物価変動率を基準にします。物価変動率が賃金変動率を上回るときは、既裁定者も賃金変動率を使います。
        </li>
        <li>
          そこからマクロ経済スライド（公的年金の被保険者数の変動と平均余命の伸び）で調整します。
          名目で前年度を下回らない範囲までしか調整せず、残りは翌年度以降に繰り越されます。
        </li>
        <li>翌年度の改定率は、総務省が前年の消費者物価指数を公表する1月下旬に厚生労働省が発表します。</li>
      </ul>

      <div className="note">
        本ツールの額は「いまの額 × 改定率」の目安です。報酬比例部分は個人ごとの再評価率で計算されるため、
        年金事務所からの通知と数円〜数百円ずれることがあります。実際の額は年金額改定通知書・ねんきんネットでご確認ください。
      </div>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <PublicToolLink slug="nenkin-gensen">
        <p>
          年金から差し引かれる所得税は、
          <ToolLink slug="nenkin-gensen">年金の源泉徴収 計算機</ToolLink>
          で確かめられます。
        </p>
      </PublicToolLink>

      <AdUnit position="below-faq" />

      <RelatedTools current="nenkin-kaitei" />

      <ToolMeta slug="nenkin-kaitei" ymyl>
        出典：
        <a href={row.source} target="_blank" rel="nofollow noopener noreferrer">
          厚生労働省「{row.era}の年金額改定について」
        </a>
        （{dateLabel(row.announcedOn)}発表）／
        <a
          href="https://www.nenkin.go.jp/oshirase/taisetu/kojin/2026/202604/0401.html"
          target="_blank"
          rel="nofollow noopener noreferrer"
        >
          日本年金機構「令和8年4月分からの年金額等について」
        </a>
        （{dateLabel(row.checkedAt)}確認）にもとづき作成。根拠は国民年金法27条〜27条の5、厚生年金保険法43条の2〜43条の5。
      </ToolMeta>
    </>
  );
}
