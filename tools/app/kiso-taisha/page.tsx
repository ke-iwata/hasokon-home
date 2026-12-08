import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import {
  AGE_GROUPS,
  BMR_STANDARDS,
  CHILD_EER_TABLE,
  DATA_CHECKED_AT,
  EER_TABLE,
  KCAL_PER_KG_FAT,
  MATERNITY_ADDITION,
  PAL_DESCRIPTIONS,
  PAL_LABELS,
  PAL_LEVELS,
  PAL_VALUES,
} from '@/lib/kiso-taisha';
import Calculator from './Calculator';

const title = '基礎代謝・必要カロリー計算｜食事摂取基準2025年版と日本人向けの式で1日の目安';
const description =
  '性別・年齢・身長・体重から基礎代謝量を2つの方法で計算し、身体活動レベル（低い・ふつう・高い）を掛けた1日の推定エネルギー必要量を表示。目標体重までの1日の目安も、基礎代謝を下回らない範囲で。登録不要';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/kiso-taisha/` },
  robots: robotsFor('kiso-taisha'),
};

/** '2026-12-08' → '2026年12月8日' */
const ja = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${y}年${m}月${d}日`;
};

const n = (v: number | null) => (v === null ? '―' : v.toLocaleString('ja-JP'));

const faq = [
  {
    q: '基礎代謝とは？ 1日の消費のどれくらいですか？',
    a: '基礎代謝は、目を覚ましてじっと横になっているときでも、呼吸・体温の維持・心臓や脳の働きのために使われるエネルギーです。食事摂取基準では、1日の消費（推定エネルギー必要量）を「基礎代謝量 × 身体活動レベル」で見積もります。身体活動レベルが「ふつう」（1.75）の人なら、基礎代謝は1日の消費の約6割（1 ÷ 1.75 ≒ 0.57）にあたります。',
  },
  {
    q: 'なぜサイトによって基礎代謝の数字が違うのですか？',
    a: '使っている式が違うためです。食事摂取基準の方法は体重だけを使い、国立健康・栄養研究所の式は身長・年齢も使います。よく見かけるハリス・ベネディクト式は欧米の人の体格のデータから作られた式で、日本人では高めに出やすいとされています。食事摂取基準の報告書も、推定の方法によって 100〜200 kcal 程度の差が出るのは避けられないとしています。どれか1つが正しいのではなく、幅のある推定値として見てください。',
  },
  {
    q: '身体活動レベルはどれを選べばいいですか？',
    a: `迷ったら「ふつう」を選んでください。「${PAL_LABELS.low}」は${PAL_DESCRIPTIONS.adult.low}場合、「${PAL_LABELS.normal}」は${PAL_DESCRIPTIONS.adult.normal}場合、「${PAL_LABELS.high}」は${PAL_DESCRIPTIONS.adult.high}場合です。75歳以上は「ふつう」が自立している人、「低い」が自宅にいてほとんど外出しない人にあたり、「高い」は設けられていません。`,
  },
  {
    q: '1日何 kcal 減らせば 1kg やせますか？',
    a: `体脂肪 1kg はおよそ ${KCAL_PER_KG_FAT.toLocaleString('ja-JP')} kcal にあたるとされ、この計算機もこの目安を使っています。ただし、体重が減ると体の消費も少しずつ落ちるため、同じ食事を続けても減り方はだんだん緩やかになります。数字どおりに減るとは限らないので、体重の変化を見ながら調整してください。`,
  },
  {
    q: '基礎代謝より少なく食べるとどうなりますか？',
    a: '基礎代謝を下回る食事制限は勧めません。筋肉が落ちやすくなり、栄養素も不足しやすく、続けにくいためです。この計算機は、1日の摂取が基礎代謝量（2つの方法のうち低いほう）を下回る計画になるときは数字を出さず、必要な最短の期間を示します。このページは医療の判断をするものではありません。持病のある方や、医師の指示で食事制限をしている方は、その指示に従ってください。',
  },
  {
    q: '妊娠中・授乳中はどうすればいいですか？',
    a: `食事摂取基準では、妊娠中・授乳中は推定エネルギー必要量に付加量を足します（妊娠初期 +${MATERNITY_ADDITION.early}、中期 +${MATERNITY_ADDITION.mid}、後期 +${MATERNITY_ADDITION.late}、授乳中 +${MATERNITY_ADDITION.lactating} kcal/日）。この計算機は付加量を足すだけで、減量の計算はしません。妊娠中の体重の増え方は、かかりつけの医師・助産師に相談してください。`,
  },
];

const trail = breadcrumbFor('kiso-taisha');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: '基礎代謝・1日の必要カロリー 計算機',
      url: `${SITE_URL}/kiso-taisha/`,
      applicationCategory: 'HealthApplication',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      dateModified: toolUpdatedAt('kiso-taisha'),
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

const left = { textAlign: 'left' } as const;
const link = { target: '_blank', rel: 'nofollow noopener noreferrer' } as const;

export default function Page() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <Breadcrumb trail={trail} />

      <h1>基礎代謝・1日の必要カロリー 計算機</h1>
      <p className="lead">
        基礎代謝量を「食事摂取基準（2025年版）の方法」と「国立健康・栄養研究所の式」の2通りで並べ、身体活動レベルを掛けた1日の推定エネルギー必要量を出します。入力した値は送信しません。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>2つの方法の違い</h2>
      <ul>
        <li>
          <strong>食事摂取基準の方法</strong>：基礎代謝量 ＝ 基礎代謝基準値（体重1kg当たり、性・年齢別）× 体重。
          厚生労働省「日本人の食事摂取基準（2025年版）」が推定エネルギー必要量を決めるのに使っている方法です。
          体重しか使わないので、参照体重（その年代の平均的な体重）から離れた人ほどずれます。
          報告書も「体重当たりの値に体重を掛けると、BMI が低い人では過小に、高い人では過大に見積もる」と注意しています。
        </li>
        <li>
          <strong>国立健康・栄養研究所の式</strong>：（0.1238 ＋ 0.0481 × 体重 ＋ 0.0234 × 身長 − 0.0138 × 年齢 − 0.5473 × 性別）× 1000 ÷ 4.186（性別は男性 1、女性 2）。
          日本人の実測から作られた式で、身長も使うため体格の違いを拾えます。妥当性が確かめられた年齢は 18〜79 歳です。
        </li>
      </ul>
      <p>
        比較としてよく使われるハリス・ベネディクト式は、欧米の人の体格のデータから作られた式で、日本人では高めに出やすいとされています。
        この計算機では使っていません。
      </p>

      <h2>基礎代謝基準値と参照体位（成人）</h2>
      <p>食事摂取基準（2025年版）の値です。参照体位の人なら、基礎代謝基準値 × 参照体重 がその年代の平均的な基礎代謝量になります。</p>
      <div className="stack-wrap">
        <table className="stack-table">
          <thead>
            <tr>
              <th style={left}>年齢</th>
              <th>男性 基準値（参照体重）</th>
              <th>女性 基準値（参照体重）</th>
            </tr>
          </thead>
          <tbody>
            {AGE_GROUPS.map((g) => {
              const m = BMR_STANDARDS.male[g.id];
              const f = BMR_STANDARDS.female[g.id];
              return (
                <tr key={g.id}>
                  <td style={left} data-label="年齢">
                    {g.label}
                  </td>
                  <td data-label="男性">
                    {m.perKg} kcal/kg（{m.refWeightKg.toFixed(1)}kg）
                  </td>
                  <td data-label="女性">
                    {f.perKg} kcal/kg（{f.refWeightKg.toFixed(1)}kg）
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h2>身体活動レベル</h2>
      <p>
        1日の消費が基礎代謝の何倍かを表す値です。2025年版では高齢者の値が見直され、75歳以上は「低い」「ふつう」の2区分になりました。
      </p>
      <div className="stack-wrap">
        <table className="stack-table">
          <thead>
            <tr>
              <th style={left}>年齢</th>
              {PAL_LEVELS.map((l) => (
                <th key={l}>{PAL_LABELS[l]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {AGE_GROUPS.map((g) => (
              <tr key={g.id}>
                <td style={left} data-label="年齢">
                  {g.label}
                </td>
                {PAL_LEVELS.map((l) => {
                  const v = PAL_VALUES[g.id][l];
                  return (
                    <td key={l} data-label={PAL_LABELS[l]}>
                      {v === null ? '―' : v.toFixed(2)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>平均的な体格の人の推定エネルギー必要量（参考表2）</h2>
      <p>食事摂取基準（2025年版）の参考表2 の値（kcal/日）です。参照体位の人を想定した値で、体格が違えば必要量も変わります。</p>
      <div className="stack-wrap">
        <table className="stack-table">
          <thead>
            <tr>
              <th style={left}>年齢</th>
              <th>男性（低い／ふつう／高い）</th>
              <th>女性（低い／ふつう／高い）</th>
            </tr>
          </thead>
          <tbody>
            {AGE_GROUPS.map((g) => (
              <tr key={g.id}>
                <td style={left} data-label="年齢">
                  {g.label}
                </td>
                <td data-label="男性">{PAL_LEVELS.map((l) => n(EER_TABLE.male[g.id][l])).join('／')}</td>
                <td data-label="女性">{PAL_LEVELS.map((l) => n(EER_TABLE.female[g.id][l])).join('／')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        妊婦は初期 +{MATERNITY_ADDITION.early}・中期 +{MATERNITY_ADDITION.mid}・後期 +{MATERNITY_ADDITION.late} kcal、授乳婦は +
        {MATERNITY_ADDITION.lactating} kcal を足します。
      </p>

      <h2>子ども（1〜17歳）の推定エネルギー必要量</h2>
      <p>
        18歳未満はこの計算機では計算しません。成長期は体重を減らす計算をせず、食事の量が気になるときは学校や小児科に相談してください。
        参考に、食事摂取基準の値（参考表2）を載せます。
      </p>
      <div className="stack-wrap">
        <table className="stack-table">
          <thead>
            <tr>
              <th style={left}>年齢</th>
              <th>男子（低い／ふつう／高い）</th>
              <th>女子（低い／ふつう／高い）</th>
            </tr>
          </thead>
          <tbody>
            {CHILD_EER_TABLE.map((row) => (
              <tr key={row.label}>
                <td style={left} data-label="年齢">
                  {row.label}
                </td>
                <td data-label="男子">{PAL_LEVELS.map((l) => n(row.male[l])).join('／')}</td>
                <td data-label="女子">{PAL_LEVELS.map((l) => n(row.female[l])).join('／')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>目標体重の目安に下限を設けている理由</h2>
      <ul>
        <li>
          <strong>基礎代謝を下回る計画には数字を出しません。</strong>
          1日の摂取が基礎代謝量（2つの方法のうち低いほう）を下回る期間を入れると、「この期間では無理があります」と出して、必要な最短の期間を示します。
        </li>
        <li>
          <strong>目標体重が年代別の目標とする BMI の下限を下回るときは、減量の計算をしません。</strong>
          下限は 18〜49歳 18.5／50〜64歳 20.0／65歳以上 21.5 です（食事摂取基準 2025年版）。
          65歳以上の下限が高いのは、フレイル（筋肉量や体の機能の低下）の予防の観点からです。
        </li>
        <li>
          <strong>体脂肪 1kg ≒ 約 7,000 kcal は目安です。</strong>
          体は減量とともに消費が落ちるので、計算どおりに減り続けるとは限りません。
        </li>
      </ul>
      <p>
        推定値です。実際の必要量は体重の変化で確かめてください（食事摂取基準も、エネルギーの過不足は体重・BMI の変化で評価するよう求めています）。
      </p>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current="kiso-taisha" />

      <ToolMeta slug="kiso-taisha">
        出典：
        <a href="https://www.mhlw.go.jp/stf/newpage_44138.html" {...link}>
          厚生労働省「日本人の食事摂取基準（2025年版）」策定検討会報告書
        </a>
        （
        <a href="https://www.mhlw.go.jp/content/10904750/001316461.pdf" {...link}>
          「エネルギー」の章
        </a>
        の表1 目標とする BMI・表2 基礎代謝量の推定式・表3 基礎代謝基準値と参照体重・表4 身体活動レベル・表5 活動内容、
        <a href="https://www.mhlw.go.jp/content/10904750/001316460.pdf" {...link}>
          「総論」
        </a>
        の参照体位）／
        <a href="https://www.mhlw.go.jp/content/10904750/001734207.pdf" {...link}>
          同「策定のポイント」
        </a>
        p.44 参考表2 推定エネルギー必要量／Ganpule AA, Tanaka S, Ishikawa-Takata K, Tabata I. Interindividual variability in sleeping
        metabolic rate in Japanese subjects.{' '}
        <a href="https://doi.org/10.1038/sj.ejcn.1602645" {...link}>
          Eur J Clin Nutr 2007;61:1256-1261
        </a>
        （国立健康・栄養研究所の式）にもとづき作成。データの最終確認日は{ja(DATA_CHECKED_AT)}です。
        <strong>
          このページの数字は推定値で、医療の判断をするものではありません。持病のある方・食事の指示を受けている方は、医師や管理栄養士にご相談ください。
        </strong>
      </ToolMeta>
    </>
  );
}
