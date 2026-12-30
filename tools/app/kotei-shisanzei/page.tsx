import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import PublicToolLink, { ToolLink } from '@/app/PublicToolLink';
import {
  GENGAKU_AREA_CAP,
  GENGAKU_AREA_RULES,
  KAGEN_PENDING_BAND,
  KOTEI_STANDARD_RATE,
  MENZEITEN_LAND,
  SOURCES,
  TOSHI_MAX_RATE,
  calculate,
  formatYen,
  kagenRate,
  menzeitenHouse,
  project,
} from '@/lib/kotei-shisanzei';
import Calculator from './Calculator';

const man = (v: number) => `${(v / 10_000).toLocaleString('ja-JP')}万円`;

const NEW_RULE = GENGAKU_AREA_RULES[GENGAKU_AREA_RULES.length - 1];
const OLD_RULE = GENGAKU_AREA_RULES[0];

/** 本文の例：住宅用地150㎡・評価額1,200万円・前年度の課税標準額160万円（負担水準80%） */
const EXAMPLE_INPUT = {
  nendo: 2027,
  lands: [
    {
      kind: 'jutaku' as const,
      area: 150,
      units: 1,
      value: 12_000_000,
      floorArea: null,
      prevBaseKotei: 1_600_000,
      prevBaseToshi: 3_200_000,
    },
  ],
  house: null,
  rates: { kotei: KOTEI_STANDARD_RATE, toshi: TOSHI_MAX_RATE },
};
const EXAMPLE = calculate(EXAMPLE_INPUT);
const EXAMPLE_NEXT = project(EXAMPLE_INPUT, EXAMPLE).years[0];

const title = '固定資産税・都市計画税 計算機【令和9年度 評価替え】土地・家屋を分けて検算';
const description =
  '課税明細書の評価額・前年度の課税標準額・地積・床面積から、住宅用地の特例（1/6・1/3）・負担調整・新築住宅の1/2減額・免税点まで入れて今年度の固定資産税と都市計画税を計算。評価額は下がったのに税額が上がった理由も数字で出します。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/kotei-shisanzei/` },
  robots: robotsFor('kotei-shisanzei'),
};

const faq = [
  {
    q: '評価額は下がった（据え置き）のに税額が上がったのはなぜ？',
    a: `負担調整のためです。土地の課税標準額は評価額から一気に決めず、前年度の課税標準額から少しずつ近づけます（地方税法附則18条ほか）。住宅用地は「本則（評価額 × 1/6 など）」に対する前年度の割合（負担水準）が100%未満なら、毎年「前年度 ＋ 本則 × 5%」に上がります。評価額が下がっても本則より低い間は上がり続けます。たとえば評価額${man(EXAMPLE_INPUT.lands[0].value)}・前年度${man(EXAMPLE_INPUT.lands[0].prevBaseKotei)}の住宅用地（150㎡）は、令和9年度の課税標準額が${formatYen(EXAMPLE.lands[0].baseKotei)}になります。`,
  },
  {
    q: '新築から3年たったら固定資産税が倍になったのはなぜ？',
    a: `新築住宅の減額（家屋の固定資産税を${GENGAKU_AREA_CAP}㎡までの部分について1/2にする。地方税法附則15条の6）が切れたためです。一般の住宅は3年度分、3階建以上の耐火・準耐火は5年度分、認定長期優良住宅は5年度分（中高層は7年度分）で、新築後に最初に来る1月1日の年度から数えます。都市計画税にはこの減額がありません。`,
  },
  {
    q: '住宅用地の特例が外れるのはどんなとき？',
    a: '家を取り壊して更地にした場合（1月1日時点で住宅が無ければその年度から外れます）、空家等対策特別措置法で「特定空家等」や2023年の改正でできた「管理不全空家等」として市区町村から勧告を受けた場合などです。外れると課税標準額が最大で6倍近く（商業地等と同じ扱い）になります。',
  },
  {
    q: '1月2日に売った・買った土地の税は誰が払う？',
    a: 'その年度の固定資産税は、賦課期日の1月1日に登記簿などで所有者とされている人に1年分がかかります（地方税法343条・359条）。売買のときに日割りで精算するのは不動産取引の慣行で、法律上の義務ではありません。精算の起算日（1月1日か4月1日か）も契約で決めます。',
  },
  {
    q: '令和9年度の評価替えで何が変わる？',
    a: `土地・家屋の評価額は3年ごとに見直され、令和9年度（2027年度）が見直しの年です（地方税法341条6号・349条）。国土交通省の令和9年度税制改正概要は、地価の上昇で商業地等の負担が大きく増える見込みとして、負担調整措置を一部見直したうえで令和11年度まで3年延長し、負担の水準の下限を${Math.round(kagenRate(2027) * 100)}%に引き上げるとしています（改正地方税法の公布前。この計算機は下限を${Math.round(kagenRate(2027) * 100)}%として計算しています）。`,
  },
  {
    q: '都市計画税がかからない土地は？',
    a: '都市計画税は、原則として都市計画区域のうち市街化区域内の土地・家屋にかかります（地方税法702条）。市街化調整区域や都市計画区域の外ならかかりません。税率は0.3%が上限で、それより低い市町村や課税していない市町村もあります。計算機の「税率を変える」で0にできます。',
  },
  {
    q: '納税通知書の金額が違うと思ったら？',
    a: 'まず市区町村の固定資産税の窓口に計算の内訳を問い合わせてください。毎年4月1日から第1期の納期限まで、同じ市区町村の土地・家屋の評価額を見比べられる縦覧の期間があります。評価額に不服があるときは、納税通知書を受け取った日の翌日から3か月以内に固定資産評価審査委員会へ審査の申出ができます（地方税法432条）。',
  },
];

const trail = breadcrumbFor('kotei-shisanzei');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: '固定資産税・都市計画税 計算機（土地・家屋）',
      url: `${SITE_URL}/kotei-shisanzei/`,
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      dateModified: toolUpdatedAt('kotei-shisanzei'),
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

      <h1>固定資産税・都市計画税 計算機（土地・家屋）</h1>
      <p className="lead">
        納税通知書の<strong>課税明細書</strong>にある評価額・前年度の課税標準額・地積・床面積を入れると、
        土地（住宅用地の特例・負担調整）と家屋（新築住宅の減額）を分けて今年度の税額と内訳を出します。
        令和9年度は3年に1度の<strong>評価替え</strong>の年です。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>明細書のどの欄を見ればよいか</h2>
      <p>課税明細書の様式は市区町村ごとに違いますが、ほぼ次の名前の欄があります。</p>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>計算機の欄</th>
              <th>課税明細書の欄の名前（例）</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>地目の区分</td>
              <td>課税地目・現況地目、「住宅用地」「小規模住宅用地」の表示</td>
            </tr>
            <tr>
              <td>地積</td>
              <td>課税地積・現況地積（㎡）</td>
            </tr>
            <tr>
              <td>今年度の評価額</td>
              <td>価格・評価額（土地・家屋とも）</td>
            </tr>
            <tr>
              <td>前年度の課税標準額</td>
              <td>前年度課税標準額（固定資産税・都市計画税の2つの欄）</td>
            </tr>
            <tr>
              <td>延床面積・新築年月日</td>
              <td>床面積・建築年（家屋の行）</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2>計算のしかた</h2>
      <h3>1. 住宅用地の特例</h3>
      <p>
        住宅の敷地は、<strong>200㎡ × 戸数</strong>までの部分（小規模住宅用地）が固定資産税は評価額の1/6、都市計画税は1/3、
        それを超える部分（一般住宅用地。家屋の床面積の10倍まで）が1/3と2/3になります（地方税法349条の3の2・702条の3）。
        床面積の10倍を超える部分は住宅用地にならず、商業地等と同じに計算します。
      </p>
      <h3>2. 負担調整</h3>
      <p>
        評価額 × 特例率（本則課税標準額）に対する前年度の課税標準額の割合を<strong>負担水準</strong>といい、
        固定資産税と都市計画税で別々に計算します。
      </p>
      <ul>
        <li>住宅用地：負担水準100%以上は本則。未満は「前年度 ＋ 本則 × 5%」（本則が上限）</li>
        <li>
          商業地等：負担水準70%超は評価額 × 70%に引き下げ、60%以上70%以下は据え置き、60%未満は「前年度 ＋ 評価額 × 5%」（評価額 × 60%が上限）
        </li>
        <li>
          どちらも下限があり、令和8年度までは{Math.round(kagenRate(2026) * 100)}%、令和9〜11年度は
          {Math.round(kagenRate(2027) * 100)}%として計算しています
        </li>
      </ul>
      <p className="note">{KAGEN_PENDING_BAND}</p>
      <p>
        例：住宅用地150㎡・評価額{man(EXAMPLE_INPUT.lands[0].value)}・前年度の課税標準額{man(EXAMPLE_INPUT.lands[0].prevBaseKotei)}
        （固定資産税）なら、本則{formatYen(EXAMPLE.lands[0].honsokuKotei)}に対して負担水準は
        {Math.round(EXAMPLE.lands[0].parts[0].kotei.level ?? 0)}%。令和9年度の課税標準額は
        {formatYen(EXAMPLE.lands[0].baseKotei)}、固定資産税は{formatYen(EXAMPLE.kotei.tax)}です。
        評価額が変わらなくても、令和10年度は{formatYen(EXAMPLE_NEXT.kotei)}に上がります。
      </p>
      <h3>3. 新築住宅の減額（固定資産税だけ）</h3>
      <p>
        新築の住宅は、居住部分の{GENGAKU_AREA_CAP}㎡までの固定資産税が1/2になります（附則15条の6・15条の7）。
        床面積の要件は、2026年3月31日までの新築が{OLD_RULE.min}㎡以上{OLD_RULE.max}㎡以下、
        2026年4月1日以後の新築は令和8年度税制改正で{NEW_RULE.min}㎡以上{NEW_RULE.max}㎡以下に見直されました
        （計算機はこの区切りで判定しています。改正後の附則の条文で確かめる予定です）。
        都市計画税には減額がなく、減額期間中も満額です。
      </p>
      <h3>4. 免税点と端数</h3>
      <p>
        同じ市区町村にある土地の課税標準額の合計が{man(MENZEITEN_LAND)}未満、家屋が{man(menzeitenHouse(2026))}
        未満（令和9年度から{man(menzeitenHouse(2027))}未満。令和8年法律第2号）なら課税されません（地方税法351条）。
        課税標準額は1,000円未満、税額は100円未満を切り捨てます（20条の4の2）。
      </p>

      <PublicToolLink slug="jutaku-loan-kojo">
        <p>
          住宅を取得した年は<ToolLink slug="jutaku-loan-kojo">住宅ローン控除の計算機</ToolLink>で所得税の戻りも確かめられます。
        </p>
      </PublicToolLink>
      <PublicToolLink slug="shokyaku-shisanzei">
        <p>
          事業用の機械・備品にかかる固定資産税は<ToolLink slug="shokyaku-shisanzei">償却資産税 計算機</ToolLink>で計算できます。
        </p>
      </PublicToolLink>

      <div className="note">
        この計算機は検算のための目安です。市区町村の通知書の額が正です。
        併用住宅の敷地（住宅用地率）、農地・山林、課税標準の特例（わがまち特例など）、
        商業地等の条例による減額、住宅の耐震・省エネ改修の減額は扱っていません。
        住宅用地と非住宅部分が1筆に混じるときは、前年度の課税標準額を負担水準がそろうように按分して計算しています。
      </div>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current="kotei-shisanzei" />

      <ToolMeta slug="kotei-shisanzei" ymyl>
        出典：
        {SOURCES.map((s, i) => (
          <span key={s.url}>
            {i > 0 && '／'}
            <a href={s.url} target="_blank" rel="nofollow noopener noreferrer">
              {s.label}
            </a>
          </span>
        ))}
        にもとづき作成。
      </ToolMeta>
    </>
  );
}
