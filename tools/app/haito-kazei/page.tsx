import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import PublicToolLink, { ToolLink } from '@/app/PublicToolLink';
import {
  DATA_CHECKED_AT,
  DISCLAIMER,
  HAYAMIHYO_DIVIDENDS,
  RESIDENT_NENDO_LABEL,
  TAX_YEAR_LABEL,
  hayamihyo,
} from '@/lib/haito-kazei';
import Calculator from './Calculator';

const title = `配当金の課税方式 比較（${TAX_YEAR_LABEL}）｜総合課税・申告分離・申告不要で戻る額と基礎控除・住民税非課税への影響`;
const description = `上場株式等の配当とほかの所得から、総合課税・申告分離課税・申告不要の3方式の所得税・住民税と、源泉徴収された20.315%から戻る額を並べます。配当控除（10%・5%／2.8%・1.4%）、${TAX_YEAR_LABEL}の基礎控除の段差（合計所得489万円・655万円）、住民税の非課税判定・扶養への影響も。`;

export const metadata: Metadata = {
  title,
  description,
  keywords: ['配当 総合課税 有利', '配当控除 計算', '配当金 確定申告 した方がいい', '配当 申告不要 申告分離', '配当 住民税 申告不要'],
  alternates: { canonical: `${SITE_URL}/haito-kazei/` },
  robots: robotsFor('haito-kazei'),
};

const man = (n: number) => `${(n / 10_000).toLocaleString('ja-JP')}万円`;
const rows = hayamihyo();
/** 早見表のセル：総合課税と申告不要の差（マイナス＝総合課税のほうが少ない） */
const cell = (d: number) => (d < 0 ? `総合が${(-d).toLocaleString('ja-JP')}円少ない` : d > 0 ? `総合が${d.toLocaleString('ja-JP')}円多い` : '同じ');

const faq = [
  {
    q: '所得税は総合課税、住民税は申告不要、という選び方はできますか？',
    a: `できなくなりました。令和4年度税制改正で、令和6年度分（2024年度）の住民税から、上場株式等の配当の課税方式は所得税と住民税で同じものになります。確定申告で総合課税を選べば住民税も総合課税で計算されます。古い解説記事にはこの組み合わせを勧めるものが残っているので注意してください。`,
  },
  {
    q: '申告分離課税を選ぶと、税額は申告不要と同じではないのですか？',
    a: '税率は同じ20.315%ですが、申告すると配当所得が合計所得金額に入ります。合計所得金額は所得税の基礎控除（令和8年分は489万円・655万円で段差）、配偶者控除の本人の所得区分、住民税の非課税判定、国民健康保険などの保険料の計算に使われるので、税が増えたり保険料が上がったりすることがあります。同じ年の上場株式等の譲渡損失と損益通算できるのが申告分離課税の利点です。',
  },
  {
    q: '外国株やREITの配当でも配当控除は使えますか？',
    a: '使えません。外国法人からの配当、REIT（不動産投資法人）の分配金、外国籍ETFの分配金は配当控除の対象外です。総合課税を選ぶと配当控除なしで累進税率がかかるので、税が増えやすくなります。外国株の配当で外国の源泉税が引かれている場合の外国税額控除は、このツールでは計算しません。',
  },
  {
    q: '非上場株式の配当や、持株比率3%以上の大口株主の配当は？',
    a: '申告不要（1回10万円以下などの少額配当を除く）・申告分離課税は使えず、総合課税だけになります。このツールの対象外です。',
  },
  {
    q: '配当を申告すると、国民健康保険料はどのくらい上がりますか？',
    a: '国民健康保険・後期高齢者医療の保険料は、合計所得金額などをもとに自治体ごとの料率で計算するため、このツールでは額を出しません。申告すると上がる合計所得金額の額を出しているので、お住まいの市区町村の料率に当てはめて確かめてください。',
  },
  {
    q: '確定申告で選んだ方式を、あとから変えられますか？',
    a: '原則として、確定申告書を出したあとに方式を変える（更正の請求や修正申告で選び直す）ことはできません。申告する前に比べておくことが大切です。',
  },
].map((f) => ({ ...f, a: `${f.a}${DISCLAIMER}` }));

const trail = breadcrumbFor('haito-kazei');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: `配当金の課税方式 比較（${TAX_YEAR_LABEL}）`,
      url: `${SITE_URL}/haito-kazei/`,
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      dateModified: toolUpdatedAt('haito-kazei'),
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

/** '2026-12-05' → '2026年12月5日' */
const ja = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${y}年${m}月${d}日`;
};

const SOURCES = [
  ['https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1250.htm', '国税庁 No.1250 配当所得があるとき（配当控除）'],
  ['https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1330.htm', '国税庁 No.1330 配当金を受け取ったとき（配当所得）'],
  ['https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1331.htm', '国税庁 No.1331 配当等を受け取ったとき（確定申告不要制度）'],
  ['https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1474.htm', '国税庁 No.1474 上場株式等に係る譲渡損失の損益通算及び繰越控除'],
  ['https://www.soumu.go.jp/main_sosiki/jichi_zeisei/czaisei/czaisei_seido/150790_06.html', '総務省 個人住民税'],
  ['https://laws.e-gov.go.jp/law/340AC0000000033', '所得税法（89条・92条）'],
  ['https://laws.e-gov.go.jp/law/332AC0000000026', '租税特別措置法（8条の4・8条の5・9条の3・37条の12の2）'],
  ['https://laws.e-gov.go.jp/law/325AC0000000226', '地方税法（附則5条ほか）'],
] as const;

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>配当金の課税方式 比較（{TAX_YEAR_LABEL}）</h1>
      <p className="lead">
        上場株式等の配当は、<strong>総合課税</strong>・<strong>申告分離課税</strong>・<strong>申告不要</strong>の3つから課税方式を選べます。
        配当とほかの所得を入れると、方式ごとの所得税・住民税（{RESIDENT_NENDO_LABEL}）と、源泉徴収された20.315%から戻る額（－は追加で払う額）を並べます。
        申告すると合計所得金額が上がって、基礎控除・住民税の非課税判定・保険料に効くことも同じ画面で示します。入力した内容はどこにも送信されません。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>3つの方式の違い</h2>
      <table>
        <thead>
          <tr>
            <th>方式</th>
            <th>税率</th>
            <th>配当控除</th>
            <th>合計所得金額</th>
            <th>譲渡損失との通算</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>申告不要</td>
            <td>20.315%（源泉徴収で終わり）</td>
            <td>なし</td>
            <td>入らない</td>
            <td>できない</td>
          </tr>
          <tr>
            <td>申告分離課税</td>
            <td>20.315%</td>
            <td>なし</td>
            <td>入る</td>
            <td>できる</td>
          </tr>
          <tr>
            <td>総合課税</td>
            <td>所得税 5〜45%（累進）＋住民税 10%</td>
            <td>所得税 10%（5%）・住民税 2.8%（1.4%）</td>
            <td>入る</td>
            <td>できない</td>
          </tr>
        </tbody>
      </table>
      <p className="hint">
        配当控除の（ ）内は、課税総所得金額等が1,000万円を超える部分の率です。所得税の率には復興特別所得税（2.1%）を含みません。
      </p>

      <h2>総合課税と申告不要の差 早見表（{TAX_YEAR_LABEL}）</h2>
      <p>
        ほかの課税所得（所得税の課税総所得金額）と配当の額ごとに、総合課税を選んだときの所得税・住民税の合計が、申告不要と比べていくら違うかです。
        所得控除は基礎控除だけ、配当はすべて配当控除の対象として計算しています。
        課税所得330万円の行で配当100万円だけ逆転しているのは、合計所得金額が489万円を超えて基礎控除が37万円減るためです。
      </p>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>ほかの課税所得</th>
              {HAYAMIHYO_DIVIDENDS.map((d) => (
                <th key={d}>配当{man(d)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.taxable}>
                <td>{man(row.taxable)}</td>
                {row.diffs.map((d, i) => (
                  <td key={HAYAMIHYO_DIVIDENDS[i]}>{cell(d)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">{DISCLAIMER}</p>

      <h2>{TAX_YEAR_LABEL}で気をつけること</h2>
      <h3>基礎控除の段差（合計所得489万円・655万円）</h3>
      <p>
        {TAX_YEAR_LABEL}の所得税の基礎控除は、合計所得金額が489万円以下なら104万円、655万円以下なら67万円、それを超えると62万円です（令和8・9年分の特例加算）。
        配当を申告すると総合課税でも申告分離課税でも配当所得が合計所得金額に入るので、境目をまたぐと基礎控除が37万円（または5万円）減り、配当控除の分を打ち消すことがあります。
        「課税所得695万円以下なら総合課税」といった目安は、この段差を織り込んでいません。
      </p>
      <h3>住民税も同じ方式になった</h3>
      <p>
        令和6年度分から、住民税の課税方式は所得税の確定申告で選んだものと同じになりました。所得税だけ総合課税にして住民税は申告不要にする、という使い分けはできません。
      </p>
      <h3>申告すると上がる「所得」が使われるもの</h3>
      <p>
        国民健康保険・後期高齢者医療・介護保険の保険料、医療費の自己負担の区分（高額療養費・70歳以上の負担割合）、住民税非課税の判定、
        ご家族の配偶者控除・扶養控除の所得要件（{TAX_YEAR_LABEL}は合計所得62万円以下）は、申告した配当を含む所得で決まります。
        税が少なくなる方式でも、保険料などが上がって差し引きで負担が増えることがあります。
      </p>

      <h2>この計算で扱わないこと</h2>
      <p>
        外国税額控除、非上場株式・大口株主の配当、前年以前から繰り越した譲渡損失の繰越控除、障害者控除・ひとり親控除などの控除と135万円の非課税基準、
        配偶者特別控除、住民税の均等割の超過課税（自治体ごとの額）、国民健康保険などの保険料の額、ご家族の税金が増える額は計算しません。
        住民税の生命保険料控除などは所得税より小さいので、住民税は実際より少し少なく出ます（差額×10%程度）。
      </p>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current="haito-kazei" />

      <PublicToolLink slug="kakutei-shinkoku-hantei">
        <p style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>
          そもそも確定申告が要るか：<ToolLink slug="kakutei-shinkoku-hantei">確定申告が必要か 判定</ToolLink>
        </p>
      </PublicToolLink>
      <PublicToolLink slug="juminzei-hikazei">
        <p style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>
          住民税が非課税になるか：<ToolLink slug="juminzei-hikazei">住民税非課税 判定</ToolLink>
        </p>
      </PublicToolLink>

      <ToolMeta slug="haito-kazei" ymyl>
        出典：
        {SOURCES.map(([href, label], i) => (
          <span key={href}>
            {i > 0 && '／'}
            <a href={href} target="_blank" rel="nofollow noopener noreferrer">
              {label}
            </a>
          </span>
        ))}
        。所得税の速算表・基礎控除・人的控除は{TAX_YEAR_LABEL}（令和8年度税制改正後）、住民税は{RESIDENT_NENDO_LABEL}の分です。
        一次情報の最終確認日は{ja(DATA_CHECKED_AT)}です。
      </ToolMeta>
    </>
  );
}
