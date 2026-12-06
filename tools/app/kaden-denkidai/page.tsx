import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import PublicToolLink, { ToolLink } from '@/app/PublicToolLink';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import {
  DEFAULT_UNIT_PRICE,
  PRESETS,
  STANDBY_KWH_PER_YEAR,
  STANDBY_SOURCE,
  type WattPreset,
  calcRow,
  findPreset,
  formatSmallYen,
  formatYen,
  levelsOf,
  presetWatt,
  rowFromPreset,
} from '@/lib/kaden-denkidai';
import {
  SHIEN_CHECKED_ON,
  SHIEN_PERIODS,
  SHIEN_SOURCE_URL,
  billingMonthFor,
  formatYearMonth,
  shienPeriodLabel,
} from '@/lib/denki-gas-shien';
import Calculator from './Calculator';

// ここから下の文はビルドした日の内容で固まる（静的書き出し）。
// 期間を書いた言い回しにして、「現在」「今月」「いま」と書かない（docs/features/aircon-denkidai-fuyu-hojo.md の D）

const SLUG = 'kaden-denkidai';
const title = '家電の電気代 計算機｜W×時間で1回・1日・1か月・1年、何台でも合計と内訳';
const description = `消費電力（W）と使う時間、または年間消費電力量（kWh/年）から、家電の1回・1日・1か月・1年の電気代を計算。こたつ・電気毛布・ドライヤー・電子レンジ・冷蔵庫・PCなどのプリセット付きで、何台でも足して月の合計と内訳を出せます。${shienPeriodLabel()}の電気代の補助（電気・ガス料金支援）を引いた額も。`;

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/${SLUG}/` },
  robots: robotsFor('kaden-denkidai'),
};

// 本文の例（lib の関数で作る。額を手で書かない）
const P = DEFAULT_UNIT_PRICE;
const ex = (id: string) => calcRow(rowFromPreset(findPreset(id)!).row, P);
const dryer = findPreset('dryer') as WattPreset;
const dryerCost = ex('dryer');
const fridge = findPreset('fridge')!;
const fridgeCost = ex('fridge');
const kotatsu = findPreset('kotatsu') as WattPreset;
const standbyYear = STANDBY_KWH_PER_YEAR * P;
const PEAK = SHIEN_PERIODS.find((p) => p.lowVoltageYenPerKwh === Math.max(...SHIEN_PERIODS.map((x) => x.lowVoltageYenPerKwh)))!;
const shienRates = SHIEN_PERIODS.map((p) => `${formatYearMonth(p.usageMonth)}使用分は${p.lowVoltageYenPerKwh.toFixed(1)}円/kWh`).join('、');

/** 1時間あたりの早見表（強弱のある家電は強） */
const hourlyTable = PRESETS.filter((p): p is WattPreset => p.mode === 'watt').map((p) => {
  const w = presetWatt(p);
  return { label: levelsOf(p).length > 0 ? `${p.label}（強）` : p.label, watt: w, perHour: (w / 1000) * P };
});

const faq = [
  {
    q: '31円/kWhとは何ですか？',
    a: `全国家庭電気製品公正取引協議会が定める「電力料金目安単価」（2022年7月改定）で、家電のカタログの電気代の表示に使われる単価です。この計算機の既定値にしています。実際の単価は電力会社・プラン・使用量の段階・燃料費調整額で変わるので、検針票の単価に差し替えるとより正確になります。`,
  },
  {
    q: '自分の電気料金の単価はどう調べればいいですか？',
    a: '検針票（電気ご使用量のお知らせ）やWeb会員ページの「電力量料金」の欄に、1kWhあたりの単価が載っています。多くのプランは使用量で3段階に分かれているので、いちばん多く使っている段の単価を使うのが目安です。燃料費調整単価と再エネ発電促進賦課金の単価を足すと実際に近くなります。補助の値引きは別の行に載っているので、値引き前の単価を入れてください（請求額 ÷ 使用量の単価は値引き後で、補助を二重に引くことになります）。',
  },
  {
    q: '電気代の補助（電気・ガス料金支援）はいつまで・いくらですか？',
    a: `政府の電気・ガス料金支援で、${shienPeriodLabel()}の電気料金が値引きされます。電気（低圧・一般家庭）の値引きは、${shienRates}です。値引きは使用月の翌月の請求書に載ります（たとえば${formatYearMonth(PEAK.usageMonth)}使用分は、原則${formatYearMonth(billingMonthFor(PEAK.usageMonth))}の請求）。申請は不要で、電力会社が自動で差し引きます。`,
  },
  {
    q: 'カタログの年間消費電力量と、実際の電気代が違うのはなぜですか？',
    a: '年間消費電力量は、JIS などで決められた条件（室温・扉の開け閉めの回数・視聴時間など）で測った値です。冷蔵庫なら設置場所の温度や詰め込み具合、テレビなら明るさの設定や見る時間で実際の消費量は変わります。同じ条件で測った値なので、機種どうしの比較には向いていますが、家庭ごとの電気代は目安として見てください。',
  },
];

const trail = breadcrumbFor('kaden-denkidai');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: '家電の電気代 計算機',
      url: `${SITE_URL}/${SLUG}/`,
      applicationCategory: 'UtilitiesApplication',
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

      <h1>家電の電気代 計算機</h1>
      <p className="lead">
        消費電力（W）と使う時間、または年間消費電力量（kWh/年）から、家電の1回・1日・1か月・1年の電気代を計算します。何台でも足して、月の合計と内訳を出せます。使用月を選ぶと、{shienPeriodLabel()}の電気代の補助（電気・ガス料金支援）を引いた額も出ます。
      </p>

      <Calculator />

      <p>
        エアコンは <ToolLink slug="aircon-denkidai">エアコン電気代 計算機</ToolLink> で畳数から計算できます。
      </p>
      <PublicToolLink slug="danbohi-hikaku">
        <p>
          灯油・ガスの暖房と比べるなら <ToolLink slug="danbohi-hikaku">暖房費 比較 計算機</ToolLink>。
        </p>
      </PublicToolLink>

      <AdUnit position="below-tool" />

      <h2>家電の電気代の計算方法</h2>
      <p>
        <strong>電気代（円） = 消費電力（W） ÷ 1000 × 使用時間（h） × 電気料金単価（円/kWh）</strong>
      </p>
      <p>
        たとえば{dryer.watt?.toLocaleString('ja-JP')}Wのドライヤーを1日{dryer.time}分・30日使うと、
        {(dryer.watt ?? 0) / 1000}kW × {dryer.time}/60時間 × 30日 × {P}円 = 月{formatYen(dryerCost.perMonth)}円です。
        年間消費電力量が{fridge.mode === 'kwhYear' ? fridge.kwhPerYear : 0}kWh/年の冷蔵庫なら、
        年{formatYen(fridgeCost.perYear)}円・月{formatYen(fridgeCost.perMonth)}円になります。
      </p>

      <h3>1時間あたりの電気代の目安（{P}円/kWh）</h3>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th style={{ textAlign: 'left' }}>家電</th>
              <th>消費電力</th>
              <th>1時間</th>
            </tr>
          </thead>
          <tbody>
            {hourlyTable.map((r) => (
              <tr key={r.label}>
                <td style={{ textAlign: 'left' }}>{r.label}</td>
                <td>{r.watt.toLocaleString('ja-JP')}W</td>
                <td>約{formatSmallYen(r.perHour)}円</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">
        消費電力は一般的な定格の範囲の目安です（メーカー・機種で変わります）。お使いの機種の取扱説明書や本体の銘板の値で計算してください。
      </p>

      <h2>W と kWh の違い</h2>
      <p>
        W（ワット）は「その瞬間に使っている電気の大きさ」、kWh（キロワット時）は「使った電気の量」です。1,000W（1kW）の家電を1時間使うと1kWhで、電気代は kWh に単価を掛けて決まります。
        ドライヤーや電子レンジは W が大きくても使う時間が短いので、月の電気代はそれほど大きくなりません。逆に、冷蔵庫・Wi-Fiルーター・待機電力のように W が小さくても24時間動き続けるものは、月や年で見ると無視できない額になります。
        冷蔵庫やテレビは、カタログや省エネラベルに「年間消費電力量（kWh/年）」が書かれているので、それを入れると計算できます。
      </p>

      <h2>つけっぱなしと消すのはどちらが得か</h2>
      <p>
        照明・PC・テレビのように、つけた瞬間に大きな電力がかからない家電は、使わないときに消すほど電気代が下がります。
        エアコンは、起動直後に部屋を設定温度まで暖める（冷やす）ときにいちばん電力を使うので、30分〜1時間ほどの外出ならつけっぱなしのほうが安いことがあります。
        PC は、数十分離れるだけならスリープ、それ以上ならシャットダウンが目安です。
        家全体の待機電力は1世帯あたり年{STANDBY_KWH_PER_YEAR}kWhという調査があり、{P}円/kWhで年約{formatYen(standbyYear)}円にあたります（計算機の「待機電力」の行で足せます）。
        使わない機器の主電源を切る・プラグを抜くと減らせます。
      </p>

      <h2>冬に電気代が上がる家電</h2>
      <p>
        冬はエアコンの暖房に加えて、こたつ（強で{presetWatt(kotatsu, 'high')}W前後）・電気カーペット・セラミックファンヒーター・オイルヒーターなど、
        電気を熱に変える家電を長い時間使うので、電気代が上がりやすくなります。ヒーター類は W が大きく、1日数時間でも月数千円になることがあります。
        こたつや電気毛布は「強」と「弱」で消費電力が大きく違うので、計算機で強弱を切り替えて比べてみてください。
      </p>

      <div className="note">
        計算結果は目安です。ヒーター類はサーモスタットで入り切りするので、実際には定格の W で使い続けたときより安くなることが多いです。実際の電気代は契約プラン（段階料金・燃料費調整額・再エネ賦課金）でも変わります。
      </div>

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
        電気料金の目安単価{P}円/kWhは、公益社団法人 全国家庭電気製品公正取引協議会が定める
        <a href="https://www.eftc.or.jp/qa/" target="_blank" rel="nofollow noopener noreferrer">
          「電力料金目安単価」（令和4年7月22日改定）
        </a>
        にもとづきます。待機電力の{STANDBY_KWH_PER_YEAR}kWh/年は
        {STANDBY_SOURCE.kind === 'official' && (
          <a href={STANDBY_SOURCE.url} target="_blank" rel="nofollow noopener noreferrer">
            {STANDBY_SOURCE.label}
          </a>
        )}
        （{STANDBY_SOURCE.checkedOn}確認）、電気・ガス料金支援の値引き単価は
        <a href={SHIEN_SOURCE_URL} target="_blank" rel="nofollow noopener noreferrer">
          資源エネルギー庁「電気・ガス料金支援」
        </a>
        （{SHIEN_CHECKED_ON}確認）によります。そのほかの家電の消費電力は一般的な定格の範囲の目安です。
      </ToolMeta>
    </>
  );
}
