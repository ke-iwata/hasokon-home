import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import PublicToolLink, { ToolLink } from '@/app/PublicToolLink';
import { DATA_CHECKED_AT, DISCLAIMER, FILING_END, FILING_START, TAX_YEAR_LABEL } from '@/lib/kabu-sonshitsu';
import Calculator from './Calculator';

const title = '株の損失 繰越控除 計算機｜損益通算で戻る税金と繰り越す額（確定申告）';
const description =
  '証券口座ごとの損益と配当、過去3年の繰越損失から、確定申告で戻る所得税・住民税と来年へ繰り越す損失を年ごとに計算。NISA・扶養への影響も。';

export const metadata: Metadata = {
  title,
  description,
  keywords: ['株 損失 繰越 確定申告', '特定口座 損益通算 別の証券会社', '繰越控除 計算', '投資信託 損失 確定申告', '譲渡損失 繰越 3年'],
  alternates: { canonical: `${SITE_URL}/kabu-sonshitsu-kurikoshi/` },
  robots: robotsFor('kabu-sonshitsu-kurikoshi'),
};

/** '2027-02-16' → '2027年2月16日' */
const ja = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${y}年${m}月${d}日`;
};

const faq = [
  {
    q: '取引が無い年も確定申告が必要ですか？',
    a: '必要です。繰越控除を受けるには、損失が出た年に付表をつけて確定申告し、その後も毎年続けて確定申告書（付表つき）を出す必要があります（連続申告の要件）。株や投資信託を売らなかった年も、繰り越す損失がある限り申告します。',
  },
  {
    q: 'NISA口座で出た損失は通算・繰越できますか？',
    a: 'できません。NISA口座の譲渡益や配当が非課税である代わりに、NISA口座内の損失は税金の上では無かったものとされ、特定口座・一般口座の利益や配当との損益通算も、翌年以後への繰越もできません。この計算機にもNISA口座の損益は入れないでください。',
  },
  {
    q: '申告を忘れた年があります。繰越はもう使えませんか？',
    a: '期限（翌年3月15日）を過ぎても、期限後申告で付表つきの確定申告書を出せば、繰越控除の要件の「確定申告書」に含まれます（所得税法2条1項37号で、確定申告書には期限後申告書も含まれます）。抜けた年の分をさかのぼって出せるかは、損失の年と抜けた年によって変わるので、税務署で確かめてください。',
  },
  {
    q: '住民税はどうなりますか？',
    a: '令和6年度分から、上場株式等の所得の課税方式は所得税と住民税で同じになりました。確定申告で申告した分は住民税でも申告したものとして扱われます。確定申告で戻るのは所得税だけで、源泉徴収された住民税（5%）の分は、お住まいの市区町村が翌年度の住民税から差し引くか、差し引ききれない分を還付します（翌年6月以降）。',
  },
  {
    q: '2027年からの防衛特別所得税で、税率は変わりますか？',
    a: '変わりません。令和9年分（2027年）から防衛特別所得税（1%）がかかりますが、復興特別所得税が2.1%から1.1%に下がるので、上場株式等の譲渡益・配当にかかる税率は合計で20.315%（所得税15.315%・住民税5%）のままです。',
  },
].map((f) => ({ ...f, a: `${f.a}${DISCLAIMER}` }));

const trail = breadcrumbFor('kabu-sonshitsu-kurikoshi');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: '株・投資信託の損失 繰越控除 計算機',
      url: `${SITE_URL}/kabu-sonshitsu-kurikoshi/`,
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      dateModified: toolUpdatedAt('kabu-sonshitsu-kurikoshi'),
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

const SOURCES = [
  ['https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1474.htm', '国税庁 No.1474 上場株式等に係る譲渡損失の損益通算及び繰越控除'],
  ['https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1463.htm', '国税庁 No.1463 株式等を譲渡したときの課税（申告分離課税）'],
  ['https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1476.htm', '国税庁 No.1476 源泉徴収選択口座を通じて行う上場株式等の譲渡等'],
  ['https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1180.htm', '国税庁 No.1180 扶養控除（合計所得金額の定義）'],
  ['https://laws.e-gov.go.jp/law/332AC0000000026', '租税特別措置法（37条の11・37条の11の5・37条の11の6・37条の12の2）'],
  ['https://laws.e-gov.go.jp/law/332CO0000000043', '租税特別措置法施行令（25条の11の2）'],
  ['https://laws.e-gov.go.jp/law/340AC0000000033', '所得税法（2条1項30号・37号）'],
] as const;

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>株・投資信託の損失 繰越控除 計算機（{TAX_YEAR_LABEL}）</h1>
      <p className="lead">
        証券口座ごとの譲渡損益と配当、前年から繰り越された損失（令和5〜7年分）を入れると、確定申告で戻る<strong>所得税（15.315%）</strong>と、
        市区町村から戻る<strong>住民税（5%）</strong>、来年へ繰り越す損失を<strong>何年分の申告まで使えるか</strong>つきで出します。
        複数の証券会社にまたがる損益通算もできます。入力した内容はどこにも送信されません。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>損益通算と繰越控除のしくみ</h2>
      <ol>
        <li>
          <strong>今年の損と益を合計する</strong>：申告に含める口座の譲渡損益（年間取引報告書の「差引金額」）を足します。別の証券会社の口座どうしでも合計できます。
        </li>
        <li>
          <strong>損が残れば配当と相殺する（損益通算）</strong>：申告分離課税を選んだ上場株式等の配当・分配金から差し引きます。源泉徴収されていた税が戻ります。
        </li>
        <li>
          <strong>それでも残った損は3年間繰り越す（繰越控除）</strong>：翌年以後3年間の譲渡益・配当から、古い年の損失から順に差し引けます。
          {TAX_YEAR_LABEL}の損失なら令和11年分の申告まで使えます。
        </li>
      </ol>
      <p>
        前年から繰り越された損失は、今年の譲渡益から先に差し引き、残りを配当から差し引きます。使いきれなかった分は、生じた年から数えて3年が過ぎると消えます。
      </p>

      <h2>特定口座（源泉徴収あり）でも申告したほうがよい場合</h2>
      <p>
        源泉徴収ありの特定口座は、申告しなくても口座の中で税金が精算されます（口座内の損と配当は年末に自動で通算され、源泉徴収された税が戻ります）。
        それでも次のときは、確定申告すると得になることがあります。
      </p>
      <ul>
        <li>
          <strong>複数の口座で損と益が分かれている</strong>：A社の口座で損、B社の口座で益が出ていても、口座の中では通算されません。両方を申告すれば、B社の口座で源泉徴収された税が戻ります。
        </li>
        <li>
          <strong>損が残って繰り越したい</strong>：口座の中で配当と通算しても損が残るときは、申告しないとその損は翌年に繰り越せません。
        </li>
      </ul>
      <p>
        申告に含めた口座の利益・配当は合計所得金額に入ります。利益しか無い口座まで含めても戻る税金は増えず、国民健康保険料や家族の扶養の判定に響くことがあるので、
        この計算機は戻る額が同じなら所得に入る額が小さい組み合わせを選びます。口座の中で配当と通算されている口座の損失を申告するときは、その口座の配当等も一緒に申告します。
      </p>

      <h2>この計算で扱わないこと</h2>
      <p>
        NISA口座の損益、非上場株式などの一般株式等（上場株式等とは通算できません）、FX・先物取引（先物取引に係る雑所得等で、別の区分です）、暗号資産（総合課税の雑所得で、損失は繰り越せません）、
        総合課税を選んだ配当、外国税額控除は扱いません。給与などほかの所得にかかる税金も計算しません。国民健康保険料の額は市区町村ごとに違うので出しません。
      </p>
      <p>
        {TAX_YEAR_LABEL}の申告期間は{ja(FILING_START)}〜{ja(FILING_END)}です。
      </p>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current="kabu-sonshitsu-kurikoshi" />

      <PublicToolLink slug="haito-kazei">
        <p style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>
          配当を総合課税にしたほうがよいか：<ToolLink slug="haito-kazei">配当金の課税方式 比較</ToolLink>
        </p>
      </PublicToolLink>
      <PublicToolLink slug="kakutei-shinkoku-hantei">
        <p style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>
          そもそも確定申告が要るか：<ToolLink slug="kakutei-shinkoku-hantei">確定申告が必要か 判定</ToolLink>
        </p>
      </PublicToolLink>

      <ToolMeta slug="kabu-sonshitsu-kurikoshi" ymyl>
        出典：
        {SOURCES.map(([href, label], i) => (
          <span key={href}>
            {i > 0 && '／'}
            <a href={href} target="_blank" rel="nofollow noopener noreferrer">
              {label}
            </a>
          </span>
        ))}
        。税率は{TAX_YEAR_LABEL}の分です。一次情報の最終確認日は{ja(DATA_CHECKED_AT)}です。
      </ToolMeta>
    </>
  );
}
