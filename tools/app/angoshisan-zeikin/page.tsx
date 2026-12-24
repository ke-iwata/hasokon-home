import type { Metadata } from 'next';
import Link from 'next/link';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import PublicToolLink, { ToolLink } from '@/app/PublicToolLink';
import { SEPARATE_TAX_START_YEAR, SEPARATE_TAX_STATUS, extraTax, DEFAULT_OTHER, separateTaxEstimate } from '@/lib/angoshisan-zeikin';
import Calculator from './Calculator';

const title = '暗号資産（仮想通貨）の税金 計算｜令和8年分の確定申告・20万円の判定・2028年からの20%と比較';
const description =
  '給与・年金に暗号資産の利益を足すと、所得税・住民税がいくら上乗せされるかを内訳で計算。取引から総平均法・移動平均法で取得価額を出し、20万円以下でも住民税の申告が要るかを判定。2028年分からの見込みの20.315%分離課税とも並べます。登録・送信なし。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/angoshisan-zeikin/` },
  robots: robotsFor('angoshisan-zeikin'),
};

const NTA = 'https://www.nta.go.jp';
const NTA_FAQ = `${NTA}/publication/pamph/pdf/virtual_currency_faq_03.pdf`;
const NTA_SHEET = `${NTA}/publication/pamph/shotoku/kakuteishinkokukankei/kasoutuka/index.htm`;
const MOF_OUTLINE = 'https://www.mof.go.jp/about_mof/bills/221diet/st080220y.html';
const MOF_EXPLANATION = 'https://www.mof.go.jp/tax_policy/tax_reform/outline/fy2026/explanation/PDF/p0089-0140.pdf';
const EGOV = (id: string) => `https://laws.e-gov.go.jp/law/${id}`;

/** 本文の計算例（lib から作る。額を手で書かない） */
const EXAMPLES = [
  [5_000_000, 300_000],
  [5_000_000, 1_000_000],
  [8_000_000, 1_000_000],
  [3_000_000, 1_000_000],
].map(([salary, crypto]) => ({ salary, crypto, r: extraTax({ ...DEFAULT_OTHER, salary }, crypto), sep: separateTaxEstimate(crypto) }));

const man = (yen: number) => `${(yen / 10_000).toLocaleString('ja-JP')}万円`;
const fmtYen = (yen: number) => `${yen.toLocaleString('ja-JP')}円`;

const faq = [
  {
    q: '暗号資産どうしの交換や、買い物の支払いに使っただけでも税金がかかりますか？',
    a: 'かかります。手放した暗号資産の取得価額と、受け取った暗号資産の時価（支払いなら商品の価額）との差が所得になります。日本円に換えていなくても、交換・支払いの時点で利益が確定したものとして計算します。',
    source: { label: '国税庁「暗号資産等に関する税務上の取扱い及び計算書について（FAQ）」1-2・1-3', url: NTA_FAQ },
  },
  {
    q: '利益が20万円以下なら申告しなくていいのですか？',
    a: '1か所から給与を受けて年末調整を受けている人（給与2,000万円以下）は、給与以外の所得が20万円以下なら所得税の確定申告は不要です。公的年金等の収入が400万円以下の人も、年金以外の所得が20万円以下なら不要です。ただし住民税にはこの特例が無いので、市区町村への住民税の申告は必要です。医療費控除などで確定申告をするときは、20万円以下でも含めて申告します。',
    source: { label: '国税庁 タックスアンサー No.1900', url: `${NTA}/taxes/shiraberu/taxanswer/shotoku/1900.htm` },
  },
  {
    q: '損をした分は翌年に繰り越せますか？',
    a: '令和8年分（2026年の取引）では繰り越せません。暗号資産の損失は雑所得の中でしか差し引けず、給与などほかの所得とも相殺できません。申告分離課税が始まると、特定暗号資産の損失は翌年以後3年間繰り越せるようになる見込みです。',
    source: { label: '財務省「所得税法等の一部を改正する法律案要綱」', url: MOF_OUTLINE },
  },
  {
    q: '総平均法と移動平均法はどう違いますか？届出は要りますか？',
    a: '総平均法は1年間に買った分（年初の残高を含む）をまとめて平均した単価を使い、移動平均法は買うたびに平均単価を出し直します。届出をしていなければ総平均法です。移動平均法を使うには、所轄の税務署に評価方法の届出書を出します。同じ取引でも、どちらを使うかで売った分の取得価額が変わります。',
    source: { label: '国税庁 FAQ 2-4・2-6', url: NTA_FAQ },
  },
  {
    q: `20%の分離課税はいつから始まりますか？`,
    a: `改正法は2026年に成立していますが、適用は「金融商品取引法等の改正法の施行日の属する年の翌年1月1日」からです。施行日は政令で決まり、2027年中に施行されれば${SEPARATE_TAX_START_YEAR}年分からになります。施行日の政令が確認できるまで、この計算機では「${SEPARATE_TAX_STATUS}」として表示しています。`,
    source: { label: '財務省「令和8年度 税制改正の解説」所得税法等の改正', url: MOF_EXPLANATION },
  },
  {
    q: '株やNISAの損益と相殺できますか？',
    a: 'できません。上場株式等の譲渡損益は申告分離課税、暗号資産はいまは雑所得（総合課税）で、区分が違うため通算できません。NISA口座の損益はそもそも無かったものとされます。',
    source: { label: '国税庁 タックスアンサー No.1524', url: `${NTA}/taxes/shiraberu/taxanswer/shotoku/1524.htm` },
  },
];

const trail = breadcrumbFor('angoshisan-zeikin');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: '暗号資産（仮想通貨）の税金 計算機（令和8年分）',
      url: `${SITE_URL}/angoshisan-zeikin/`,
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      dateModified: toolUpdatedAt('angoshisan-zeikin'),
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

const ext = { target: '_blank', rel: 'nofollow noopener noreferrer' } as const;

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>暗号資産（仮想通貨）の税金 計算機（令和8年分）</h1>
      <p className="lead">
        給与や年金などのほかの所得に、暗号資産の利益（雑所得）を足したとき、<strong>所得税・復興特別所得税・住民税がいくら増えるか</strong>を内訳で出します。
        取引を入れれば総平均法・移動平均法で売った分の取得価額も計算し、確定申告が要るか（20万円以下でも住民税の申告は要る）も判定します。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>計算例（給与のみ・40歳未満・社会保険料は概算）</h2>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>給与の収入</th>
              <th>暗号資産の所得</th>
              <th style={{ textAlign: 'right' }}>増える税金</th>
              <th style={{ textAlign: 'right' }}>上乗せ率</th>
            </tr>
          </thead>
          <tbody>
            {EXAMPLES.map(({ salary, crypto, r }) => (
              <tr key={`${salary}-${crypto}`}>
                <td>{man(salary)}</td>
                <td>{man(crypto)}</td>
                <td style={{ textAlign: 'right' }}>{fmtYen(r.total)}</td>
                <td style={{ textAlign: 'right' }}>{r.effectiveRate === null ? '—' : `${(Math.round(r.effectiveRate * 1000) / 10).toFixed(1)}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">
        増える税金＝所得税＋復興特別所得税＋住民税（令和9年度）。給与が多いほど所得税の税率（5〜45%の累進）が上がるので、同じ利益でも上乗せ率が変わります。
      </p>

      <h2>計算のしかた</h2>
      <ol>
        <li>暗号資産の所得＝収入金額（売却代金・交換で受け取った暗号資産の時価・支払った商品の価額）− 売った分の取得価額 − 売却時の手数料</li>
        <li>売った分の取得価額は、総平均法（届出が無ければこちら）か移動平均法で出します。購入時の手数料は取得価額に含めます</li>
        <li>給与・年金などのほかの所得と合算して、所得税（5〜45%の累進）と復興特別所得税（所得税額の2.1%）、住民税（10%）を計算します</li>
        <li>暗号資産がある場合と無い場合の差を、暗号資産の分の税金として表示します。住民税は基礎控除の額や調整控除が所得税と違うので、所得割を2回計算した差で出しています</li>
      </ol>

      {/* separate-tax:start */}
      <h2>
        {SEPARATE_TAX_START_YEAR}年分からの申告分離課税（{SEPARATE_TAX_STATUS}）
      </h2>
      <p>
        国内の登録業者を通じた特定暗号資産の譲渡などは、ほかの所得と分けて20.315%（所得税15%・復興特別所得税0.315%・住民税5%）の税率で課税される見込みです。
        改正法は成立済みで、適用開始は金融商品取引法等の改正法の施行日（政令で決まる）の翌年1月1日です。上の計算機では、同じ所得に20.315%を当てた額を総合課税の結果の下に並べています。
        たとえば暗号資産の所得が{man(EXAMPLES[1].crypto)}なら、分離課税では{fmtYen(EXAMPLES[1].sep.total)}です。
        海外の業者を通じた取引・マイニング・ステーキングの報酬などは総合課税のままと整理されています。
      </p>
      {/* separate-tax:end */}

      <h2>この計算機で扱わないもの</h2>
      <p>
        取引履歴ファイルの取り込み、暗号資産の価格の取得（円換算額は自分で入れます）、法人の暗号資産、マイニング・ステーキングの所得の計算、海外業者の扱いの判定は対象外です。
        <PublicToolLink slug="shotokuzei-keisan">
          給与・年金・副業をまとめた所得税の申告額は<ToolLink slug="shotokuzei-keisan">確定申告の所得税 計算機</ToolLink>へ。
        </PublicToolLink>
        申告が必要かどうかの詳しい条件は<Link href="/kakutei-shinkoku-hantei/">確定申告が必要か 判定</Link>で確かめられます。
        暗号資産の所得が増えると、<Link href="/furusato-nozei/">ふるさと納税の上限</Link>も変わります。
      </p>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
          <p className="hint">
            出典：
            <a href={f.source.url} {...ext}>
              {f.source.label}
            </a>
          </p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current="angoshisan-zeikin" />

      <ToolMeta slug="angoshisan-zeikin" ymyl>
        出典：
        <a href={EGOV('340AC0000000033')} {...ext}>
          所得税法
        </a>
        （35条・48条の2・69条・89条・121条）、
        <a href={EGOV('340CO0000000096')} {...ext}>
          所得税法施行令
        </a>
        （119条の2〜119条の5）、
        <a href={NTA_FAQ} {...ext}>
          国税庁「暗号資産等に関する税務上の取扱い及び計算書について（FAQ）」
        </a>
        、
        <a href={NTA_SHEET} {...ext}>
          国税庁「暗号資産の計算書（総平均法用・移動平均法用）」
        </a>
        、
        <a href={MOF_OUTLINE} {...ext}>
          財務省「所得税法等の一部を改正する法律案要綱」
        </a>
        、
        <a href={MOF_EXPLANATION} {...ext}>
          財務省「令和8年度 税制改正の解説」
        </a>
        にもとづき作成。
      </ToolMeta>
    </>
  );
}
