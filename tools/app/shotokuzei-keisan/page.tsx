import type { Metadata } from 'next';
import Link from 'next/link';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import PublicToolLink, { ToolLink } from '@/app/PublicToolLink';
import { FILING_END, FILING_START, REFUND_YEARS } from '@/lib/shotokuzei-keisan';
import Calculator from './Calculator';

const title = '確定申告の所得税 計算機（令和8年分）｜還付・納付額を第一表の順で';
const description =
  '給与・年金・副業（雑所得）・事業の所得と、医療費控除・ふるさと納税・住宅ローン控除から、令和8年分の確定申告で還付される額・納める額を1円単位で計算。申告書第一表の欄番号つき。登録・送信なし。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/shotokuzei-keisan/` },
  robots: robotsFor('shotokuzei-keisan'),
};

/** '2027-02-16' → '2027年2月16日' */
const jaDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${y}年${m}月${d}日`;
};

const NTA = 'https://www.nta.go.jp';
const EGOV = (id: string) => `https://laws.e-gov.go.jp/law/${id}`;

/** FAQ。各問に出典を1つ（仕様書「出し方（ページ・SEO）」） */
const faq = [
  {
    q: '副業が20万円以下でも、医療費控除で確定申告するなら副業の所得も書くのですか？',
    a: 'はい。給与所得者の「給与以外の所得が20万円以下なら申告不要」は、確定申告をしなくてよいという特例です。医療費控除やふるさと納税のために確定申告をするときは、20万円以下の副業の所得も含めて申告します（住民税の申告は別に必要になることがあります）。',
    source: { label: '国税庁 タックスアンサー No.1900', url: `${NTA}/taxes/shiraberu/taxanswer/shotoku/1900.htm` },
  },
  {
    q: 'ワンストップ特例を出していても、確定申告をするならふるさと納税は全部書くのですか？',
    a: '全部書きます。確定申告をすると、寄附先の数（5団体以内かどうか）に関係なくワンストップ特例の申請は無かったことになります。医療費控除だけのつもりで申告して寄附を書き忘れると、ふるさと納税の控除が受けられなくなります。',
    source: { label: '総務省 ふるさと納税ポータル「ふるさと納税の仕組み」', url: 'https://www.soumu.go.jp/main_sosiki/jichi_zeisei/czaisei/czaisei_seido/furusato/mechanism/deduction.html' },
  },
  {
    q: '源泉徴収票のどの数字を、どこに入れればいいですか？',
    a: '「支払金額」は収入金額等の給与（㋔）、「給与所得控除後の金額（調整控除後）」は所得金額等の給与（⑥）、「社会保険料等の金額」は社会保険料控除（⑬）、「生命保険料の控除額」は⑮、「地震保険料の控除額」は⑯、「源泉徴収税額」は㊾に入ります。住宅ローン控除は「住宅借入金等特別控除可能額」を使います。この計算機は源泉徴収票の欄の名前で入力欄を並べています。',
    source: { label: '国税庁「令和8年分 確定申告の手引き」', url: `${NTA}/taxes/shiraberu/shinkoku/tebiki/2026/pdf/P/P5.pdf` },
  },
  {
    q: '還付はいつ、何年前の分までできますか？',
    a: `還付申告は、申告期間（${jaDate(FILING_START)}〜${jaDate(FILING_END)}）を待たずに、翌年1月1日から出せます。出し忘れた年の分も、その翌年1月1日から${REFUND_YEARS}年間さかのぼって申告できます。`,
    source: { label: '国税庁 タックスアンサー No.2030', url: `${NTA}/taxes/shiraberu/taxanswer/shotoku/2030.htm` },
  },
  {
    q: '住民税はどうなりますか？',
    a: '確定申告の内容は市区町村に送られ、翌年度（令和9年度。2027年6月から）の住民税が計算されます。住民税は所得控除の額（基礎控除43万円など）や税率が所得税と違うため、この計算機では出していません。所得税から引ききれなかった住宅ローン控除の一部は住民税から引かれます。',
    source: { label: '総務省「個人住民税」', url: 'https://www.soumu.go.jp/main_sosiki/jichi_zeisei/czaisei/czaisei_seido/150790_06.html' },
  },
];

const trail = breadcrumbFor('shotokuzei-keisan');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: '確定申告の所得税 計算機（令和8年分）',
      url: `${SITE_URL}/shotokuzei-keisan/`,
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      dateModified: toolUpdatedAt('shotokuzei-keisan'),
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

      <h1>確定申告の所得税 計算機（令和8年分）</h1>
      <p className="lead">
        給与・公的年金・副業（雑所得）・事業の所得と、医療費控除・ふるさと納税・住宅ローン控除などを、確定申告書 第一表の欄の順に入れると、
        <strong>還付される額</strong>か<strong>納める額</strong>を出します。各行に申告書の欄番号を添えています。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>計算の流れ（第一表の順）</h2>
      <ol>
        <li>所得の合計（⑫）：給与所得・公的年金等の雑所得・業務／その他の雑所得・事業所得を足します。給与と年金の両方がある人は、所得金額調整控除（最大10万円）を給与所得から引きます</li>
        <li>所得から差し引かれる金額（㉚）：社会保険料・iDeCo・生命保険料・地震保険料・人的控除・基礎控除に、医療費控除と寄附金控除を足します。医療費の足切り（10万円か総所得金額等の5%）と寄附金の上限（総所得金額等の40%）は、1. の合計で決まります</li>
        <li>課税される所得金額（㉛）＝ ⑫ − ㉚ を1,000円未満切り捨て</li>
        <li>税額（㉜）：所得税の速算表（5〜45%の7段階）</li>
        <li>住宅借入金等特別控除（㉟）を引いて、再差引所得税額（基準所得税額。㊹）</li>
        <li>復興特別所得税（㊺）＝ ㊹ × 2.1%（1円未満切り捨て）</li>
        <li>源泉徴収税額（㊾）と予定納税額を引き、プラスなら納める税金（100円未満切り捨て）、マイナスなら還付される税金（1円単位）</li>
      </ol>

      <h2>令和8年分で変わったところ</h2>
      <ul>
        <li>
          基礎控除が最大<strong>104万円</strong>に（合計所得489万円以下。それを超えると段階的に下がります）。給与所得控除の最低保障は74万円です
        </li>
        <li>19〜22歳の親族の所得が扶養の範囲を超えても、特定親族特別控除（㉔）で段階的に控除が続きます</li>
        <li>
          復興特別所得税は令和8年分まで2.1%です。令和9年分からは1.1%に下がり、別に防衛特別所得税1%がかかるので、
          <strong>この計算機は令和9年分には使えません</strong>
        </li>
      </ul>

      <h2>申告の期間と出し方</h2>
      <p>
        令和8年分の確定申告の期間は<strong>{jaDate(FILING_START)}〜{jaDate(FILING_END)}</strong>
        です。還付申告は2027年1月1日から出せます。申告書の作成と提出は、
        <a href={`${NTA}/taxes/shiraberu/shinkoku/kakutei.htm`} {...ext}>
          国税庁の確定申告書等作成コーナー
        </a>
        かe-Taxで行えます。
      </p>

      <h2>この計算機で扱わないもの</h2>
      <p>
        株式・土地建物の譲渡や申告分離課税の配当などの分離課税、配当控除、損失の繰越控除・純損失、雑損控除、外国税額控除、変動所得・臨時所得の平均課税は計算に入れていません。
        <PublicToolLink slug="haito-kazei">
          配当の課税方式は<ToolLink slug="haito-kazei">配当の課税方式 比較</ToolLink>で比べられます。
        </PublicToolLink>
        <PublicToolLink slug="kabu-sonshitsu-kurikoshi">
          株の損失の繰越は<ToolLink slug="kabu-sonshitsu-kurikoshi">株・投資信託の損失 繰越控除 計算機</ToolLink>へ。
        </PublicToolLink>
        申告が必要かどうかは<Link href="/kakutei-shinkoku-hantei/">確定申告が必要か 判定</Link>で確かめられます。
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

      <RelatedTools current="shotokuzei-keisan" />

      <ToolMeta slug="shotokuzei-keisan" ymyl>
        出典：
        <a href={EGOV('340AC0000000033')} {...ext}>
          所得税法
        </a>
        （28条・35条・73〜86条・89条・120条・122条・別表第五）、
        <a href={EGOV('332AC0000000026')} {...ext}>
          租税特別措置法
        </a>
        （41条の3の11・41条の15の3・41条の16の2・41条の17）、
        <a href={EGOV('423AC0000000117')} {...ext}>
          東日本大震災からの復興のための施策を実施するために必要な財源の確保に関する特別措置法
        </a>
        （13条）、
        <a href={EGOV('337AC0000000066')} {...ext}>
          国税通則法
        </a>
        （74条・118条・119条）、
        <a href={`${NTA}/taxes/shiraberu/shinkoku/tebiki/2026/pdf/P/P5.pdf`} {...ext}>
          国税庁「令和8年分 所得税及び復興特別所得税の確定申告の手引き」（記載例）
        </a>
        （第一表の欄番号）にもとづき作成。
      </ToolMeta>
    </>
  );
}
