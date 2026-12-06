import type { Metadata } from 'next';
import Link from 'next/link';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import { monthsLabel, PRE_REVISION, quickTable, TERMS } from '@/lib/komuin-bonus';
import Calculator from './Calculator';

const title = '公務員のボーナス（期末手当・勤勉手当）計算機｜2026年12月期2.375月・地方は条例の月数に';
const description =
  '俸給月額・扶養手当・地域手当・役職段階別加算・在職期間から、公務員の期末手当と勤勉手当を別々に計算します。2026年の人事院勧告（年4.70月）を受けた改正給与法の月数に対応し、地方公務員は条例の月数に差し替え可能。共済の掛金・源泉所得税を引いた手取りと、改正前との差額、俸給月額20万〜50万円の早見表つき。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/komuin-bonus/` },
  robots: robotsFor('komuin-bonus'),
};

const yen = (v: number) => `${v.toLocaleString('ja-JP')}円`;
const manInt = (v: number) => `${Math.round(v / 10_000).toLocaleString('ja-JP')}万円`;

const DEC = TERMS.find((t) => t.id === '2026-12')!;
const NEXT = TERMS.find((t) => t.id === '2027-06')!;
const table = quickTable(DEC);
const tableNext = quickTable(NEXT);

const EGOV_KYUYO = 'https://laws.e-gov.go.jp/law/325AC1000000095';
const EGOV_940 = 'https://laws.e-gov.go.jp/law/338RJNJ09040000';
const EGOV_KOYO = 'https://laws.e-gov.go.jp/law/349AC0000000116';
const NTA_2523 = 'https://www.nta.go.jp/taxes/shiraberu/taxanswer/gensen/2523.htm';

const faq = [
  {
    q: '期末手当と勤勉手当の違いは何ですか？',
    a: '期末手当は在職期間に応じて一律の月数で支給され、基礎額に扶養手当（とそれに対する地域手当）が入ります。勤勉手当は人事評価の結果による成績率と勤務期間による期間率を掛けて支給され、基礎額に扶養手当は入りません。同じ俸給でも、扶養手当がある人は期末手当だけが多くなります。',
  },
  {
    q: '2026年の人事院勧告で冬のボーナスはいくら増えましたか？',
    a: `年間の支給月数が4.65月から4.70月に0.05月引き上げられ、国家公務員の一般の職員では2026年12月期に年間の増分をまとめて支給します。12月期は期末手当が${monthsLabel(PRE_REVISION.kimatsu)}月から${monthsLabel(DEC.kimatsu)}月、勤勉手当の平均が${monthsLabel(PRE_REVISION.kinbenAverage)}月から${monthsLabel(DEC.kinbenAverage)}月になり、合計2.375月です。2027年6月期からは各期2.35月に戻して配分されます。`,
  },
  {
    q: '地方公務員の12月の差額はいつ払われますか？',
    a: '地方公務員の月数は自治体の給与条例で決まり、多くは国に準じて12月議会で改正します。条例の改正が12月10日の支給日に間に合わない自治体では、いったん改正前の月数で支給し、改正後に差額を支払います。支払いの時期は自治体によるので、勤め先の人事・給与担当でご確認ください。',
  },
  {
    q: '途中で採用されたり、育休から復帰したりした場合はどうなりますか？',
    a: '期末手当は基準日（6月1日・12月1日）以前6か月の在職期間に応じて、6か月なら100%、5か月以上80%、3か月以上60%、3か月未満30%になります。勤勉手当は勤務期間に応じた期間率（100%〜5%の13段階）が掛かります。育児休業・休職の期間の除き方は細かい決まりがあるので、勤め先の人事担当でご確認ください。',
  },
  {
    q: '公務員のボーナスの手取りが民間より多く見えるのはなぜですか？',
    a: '常勤の国家・地方公務員は雇用保険の適用除外のため、雇用保険料が引かれないからです。社会保険は共済組合の掛金（厚生年金・退職等年金給付・短期・介護）が引かれ、所得税は民間と同じ「賞与に対する源泉徴収税額の算出率の表」で計算します。住民税は民間と同じく賞与からは引かれません。',
  },
];

const trail = breadcrumbFor('komuin-bonus');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: '公務員のボーナス（期末手当・勤勉手当）計算機',
      url: `${SITE_URL}/komuin-bonus/`,
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      dateModified: toolUpdatedAt('komuin-bonus'),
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
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <Breadcrumb trail={trail} />

      <h1>公務員のボーナス（期末手当・勤勉手当）計算機</h1>
      <p className="lead">
        俸給月額と扶養手当・地域手当の率を入れると、<strong>期末手当と勤勉手当を別々に</strong>
        計算します。月数は2026年の人事院勧告（年4.70月）を受けた改正給与法（令和8年11月18日公布）の値で、
        地方公務員は条例の月数に書き換えられます。国家公務員・地方公務員の一般の職員向けの目安です。
      </p>

      <Calculator buildDate={new Date().toISOString()} />

      <AdUnit position="below-tool" />

      <h2>期末手当と勤勉手当の計算式</h2>
      <ul>
        <li>
          <strong>期末手当</strong> ＝（俸給 ＋ 扶養手当 ＋ それらに対する地域手当 ＋ 役職段階別加算額）×
          期末の月数 × 在職期間別割合
        </li>
        <li>
          <strong>勤勉手当</strong> ＝（俸給 ＋ 俸給に対する地域手当 ＋ 役職段階別加算額）× 成績率 × 期間率
          — <strong>扶養手当は入りません</strong>
        </li>
        <li>
          <strong>役職段階別加算額</strong> ＝（俸給 ＋ 俸給に対する地域手当）× 加算割合。行政職俸給表（一）では3級5%・4〜5級10%・6〜7級15%・8級以上20%
        </li>
      </ul>
      <p>
        勤勉手当の「平均の月数」（12月期なら{monthsLabel(DEC.kinbenAverage)}月）は、各省庁が支給できる<strong>総額の枠</strong>
        です。個人に当てるのは人事院規則9-40の成績率で、「良好（標準）」は{monthsLabel(DEC.kinbenStandard)}
        と、平均より低く決められています。このツールは標準の成績率で計算し、「優秀」以上の方は率を書き換えられます。
      </p>

      <h2>支給月数（国家公務員・一般の職員）</h2>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>期</th>
              <th>期末手当</th>
              <th>勤勉手当（平均）</th>
              <th>勤勉（標準の成績率）</th>
            </tr>
          </thead>
          <tbody>
            {TERMS.map((t) => (
              <tr key={t.id} style={{ whiteSpace: 'nowrap' }}>
                <th scope="row">
                  {t.label}
                  {t.id === '2027-06' ? '以降' : ''}
                </th>
                <td>{monthsLabel(t.kimatsu)}月</td>
                <td>{monthsLabel(t.kinbenAverage)}月</td>
                <td>{monthsLabel(t.kinbenStandard)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">
        2026年6月期は改正前（年4.65月）の月数で支給済みです。2026年度の年間は期末2.55月＋勤勉2.15月＝4.70月。
        特定管理職員（行政職（一）7級以上の多く）・指定職・定年前再任用短時間勤務職員は月数が違い、このツールの対象外です。
      </p>

      <h2>ボーナスの早見表（扶養なし・地域手当なし・加算なし）</h2>
      <p>
        在職6か月・勤勉手当は標準の成績率の場合です。扶養手当・地域手当・役職段階別加算がある方は上の計算機で確かめてください。
      </p>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>俸給月額</th>
              <th>{DEC.label}</th>
              <th>うち期末</th>
              <th>{NEXT.label}</th>
            </tr>
          </thead>
          <tbody>
            {table.map((row, i) => (
              <tr key={row.salary} style={{ whiteSpace: 'nowrap' }}>
                <th scope="row">{manInt(row.salary)}</th>
                <td>{yen(row.total)}</td>
                <td>{yen(row.kimatsu)}</td>
                <td>{yen(tableNext[i].total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>手取りで民間と違うところ</h2>
      <ul>
        <li>
          <strong>雇用保険料がかからない</strong> — 常勤の国家・地方公務員は雇用保険の適用除外です（
          <a href={EGOV_KOYO} target="_blank" rel="noopener noreferrer">
            雇用保険法 6条6号
          </a>
          ）
        </li>
        <li>
          <strong>共済組合の掛金</strong> — 標準期末手当等の額（1,000円未満切り捨て）に、厚生年金9.15%・退職等年金給付0.75%と、組合ごとの短期・介護の率を掛けます。厚生年金の分は1回150万円が上限です
        </li>
        <li>
          <strong>所得税は民間と同じ</strong> — 前月の給与（社会保険料等控除後）と扶養親族等の数で「賞与に対する源泉徴収税額の算出率の表」の率を引きます
        </li>
        <li>
          <strong>住民税は引かれない</strong> — 毎月の給与から特別徴収されています
        </li>
      </ul>

      <h2>このツールが扱わないこと</h2>
      <ul>
        <li>
          <strong>特定管理職員・指定職・再任用職員</strong> — 月数が違うため計算しません。管理職員特別勤務手当や管理職加算も入れていません
        </li>
        <li>
          <strong>会計年度任用職員</strong> — 雇用保険の被保険者になる方が多く、社会保険も協会けんぽ・厚生年金のことがあるため対象外です
        </li>
        <li>
          <strong>自治体ごとの月数</strong> — 地方公務員は条例の月数を入れてください
        </li>
        <li>
          <strong>育児休業・休職期間の細かい除算</strong> — 勤め先の人事担当でご確認ください
        </li>
      </ul>

      <h2>関連する計算</h2>
      <ul>
        <li>
          <Link href="/shoyo-tedori/">賞与（ボーナス）手取り計算機</Link> — 会社員（協会けんぽ）の賞与の手取り
        </li>
        <li>
          <Link href="/nenmatsu-chosei/">年末調整 還付金 計算機</Link> — ボーナスで多めに引かれた所得税が12月にいくら戻るか
        </li>
      </ul>

      <h2>よくある質問</h2>
      <dl>
        {faq.map((f) => (
          <div key={f.q} style={{ marginBottom: 16 }}>
            <dt style={{ fontWeight: 700, marginBottom: 4 }}>{f.q}</dt>
            <dd style={{ margin: 0 }}>{f.a}</dd>
          </div>
        ))}
      </dl>

      <AdUnit position="below-faq" />

      <RelatedTools current="komuin-bonus" />

      <ToolMeta slug="komuin-bonus" ymyl>
        本ツールの金額は概算の目安であり、支給額を保証するものではありません。月数・在職期間別割合は
        <a href={EGOV_KYUYO} target="_blank" rel="noopener noreferrer">
          一般職の職員の給与に関する法律（19条の4・19条の7・11条の3）
        </a>
        、成績率・期間率・役職段階別加算の割合・支給日は
        <a href={EGOV_940} target="_blank" rel="noopener noreferrer">
          人事院規則9-40（期末手当及び勤勉手当）
        </a>
        （いずれも令和8年11月18日公布の改正後）、所得税の率は
        <a href={NTA_2523} target="_blank" rel="noopener noreferrer">
          国税庁 タックスアンサー No.2523「賞与に対する源泉徴収」
        </a>
        によります。地方公務員の月数・加算割合・共済の掛金率は、勤め先の条例・規程でご確認ください。
      </ToolMeta>
    </>
  );
}
