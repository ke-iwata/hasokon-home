import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import { calcEntai, periodLabel, ratesFor, PRINCIPAL_RULE, type TaxKind } from '@/lib/entaizei';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import Calculator from './Calculator';

/*
 * 仕様: docs/features/entaizei-entaikin-keisan.md
 * 本文の割合・計算例の額は lib/entaizei.ts から作る（手で書かない。thin-tool-content.md）
 */

const R2025 = ratesFor(2025)!;
const R2026 = ratesFor(2026)!;
const R2027 = ratesFor(2027)!;
const pct = (n: number) => `${n.toFixed(1)}%`;
const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;

/** 仕様書の計算例（テストと同じ入力） */
const EXAMPLES: { title: string; kind: TaxKind; principal: number; due: string; pay: string; dueNote: string }[] = [
  {
    title: '自動車税（地方税）を半年あまり遅れて払った場合',
    kind: 'chihozei',
    principal: 43_500,
    due: '2026-06-01',
    pay: '2027-01-15',
    dueNote: '納期限 2026年6月1日（5月31日が日曜のため繰り下げ）・納付 2027年1月15日',
  },
  {
    title: '所得税（国税）の確定申告の納付が遅れた場合',
    kind: 'kokuzei',
    principal: 123_456,
    due: '2026-03-16',
    pay: '2027-01-29',
    dueNote: '納期限 2026年3月16日（3月15日が日曜のため繰り下げ）・納付 2027年1月29日',
  },
];
const exampleResults = EXAMPLES.map((e) => {
  const r = calcEntai(e.kind, e.principal, e.due, e.pay);
  if (r.status !== 'ok') throw new Error(`計算例が出せない: ${e.title}`);
  return { ...e, r };
});
const ex1 = exampleResults[0].r;

const title = `延滞税・延滞金 計算機｜2027年の割合 ${pct(R2027.low)}／${pct(R2027.high)}・自動車税・住民税・所得税`;
const description = `本税・納期限・納付日を入れると、延滞税（国税）・延滞金（地方税）の見込み額を計算。2027年1月からの割合 ${pct(R2027.low)}／${pct(R2027.high)}（2026年は ${pct(R2026.low)}／${pct(R2026.high)}）、国税2か月・地方税1か月の境目、年またぎ、端数処理を自動で区切って内訳を出します。`;

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/entaizei/` },
  robots: robotsFor('entaizei'),
};

const faq = [
  {
    q: '2027年の延滞税・延滞金の割合はいくつですか？',
    a: `2027年1月1日〜12月31日の期間は、納期限の翌日から2か月（地方税は1か月）までが年${pct(R2027.low)}、その後が年${pct(R2027.high)}です。2026年は${pct(R2026.low)}／${pct(R2026.high)}、2025年は${pct(R2025.low)}／${pct(R2025.high)}でした。金利の上昇で2年続けて上がっています。割合は財務大臣が毎年告示する平均貸付割合から決まり、国税の延滞税と地方税の延滞金で同じ値です。`,
  },
  {
    q: '自動車税を払い忘れたら延滞金はいくらですか？',
    a: `たとえば自動車税 43,500円（納期限 2026年6月1日）を 2027年1月15日に払うと、延滞金は ${yen(ex1.rawTotal)} → 100円未満を切り捨てて ${yen(ex1.total)}の見込みです。延滞金は計算した額が1,000円未満なら全額切り捨てになり、本税が2,000円未満ならかかりません。納期限から1か月以内に払えば、多くの場合は0円になります。`,
  },
  {
    q: '国税と地方税で計算が違うのはどこですか？',
    a: `低い割合の期間が、国税は納期限の翌日から2か月、地方税は1か月です。また計算の基になる本税の切り捨てが、国税は1万円未満（1万円未満ならかからない）、地方税は1,000円未満（2,000円未満ならかからない）と違います。延滞税・延滞金の額を100円未満切り捨て・1,000円未満は全額切り捨てにする点は同じです。`,
  },
  {
    q: '年をまたいだらどう計算しますか？',
    a: `年ごとにその年の割合で、その年の日数ぶんを計算して足します。たとえば2026年12月31日までは${pct(R2026.low)}／${pct(R2026.high)}、2027年1月1日からは${pct(R2027.low)}／${pct(R2027.high)}です。うるう年でも365日で割ります。`,
  },
  {
    q: '延滞金を払わないとどうなりますか？',
    a: '納期限までに納めないと、まず督促状が届きます。督促状を出した日から起算して10日を経過した日までに完納されないと、法律上は財産の差押えができるとされています。延滞税・延滞金は納める日まで日々増えるので、払えない事情があるときは早めに税務署・市区町村の窓口で納税の猶予や分納について相談してください。',
  },
  {
    q: '住民税・固定資産税を分割（期別）で払っています。どう計算しますか？',
    a: '期ごとに納期限が決まっているので、遅れた期ごとに「その期の額・その期の納期限・納付日」で1回ずつ計算して足します。全期の合計額を最初の期の納期限で計算すると多く出ます。',
  },
  {
    q: '期限後申告・修正申告をしました。このツールは使えますか？',
    a: '使えません。延滞税は法定納期限の翌日から数え、低い割合の2か月は申告した日（具体的納期限）の翌日から数えるため、日付が1つでは正しく出せないからです。法定申告期限から1年を超える期間を除く特例もあります。税務署に相談してください。',
  },
];

const trail = breadcrumbFor('entaizei');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: '延滞税・延滞金 計算機',
      url: `${SITE_URL}/entaizei/`,
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      dateModified: toolUpdatedAt('entaizei'),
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

const RATE_YEARS = [2027, 2026, 2025];

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>延滞税・延滞金 計算機（国税／住民税・自動車税ほか地方税）</h1>
      <p className="lead">
        2027年1月1日から、延滞税・延滞金の割合は<strong>
          年{pct(R2027.low)}／{pct(R2027.high)}
        </strong>
        に上がります（2026年は{pct(R2026.low)}／{pct(R2026.high)}）。本税・納期限・納付日を入れると、年の切り替わりと
        「1か月（地方税）／2か月（国税）」の境目で期間を区切り、端数処理をした見込み額を出します。入力はどこにも送りません。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>延滞税・延滞金の割合（年ごと）</h2>
      <div className="stack-wrap">
        <table className="stack-table">
          <thead>
            <tr>
              <th>期間</th>
              <th>納期限の翌日から2か月（地方税は1か月）</th>
              <th>その後</th>
            </tr>
          </thead>
          <tbody>
            {RATE_YEARS.map((y) => {
              const r = ratesFor(y)!;
              return (
                <tr key={y}>
                  <td data-label="期間">{y}年1月1日〜12月31日</td>
                  <td data-label="2か月（1か月）まで">年{pct(r.low)}</td>
                  <td data-label="その後">年{pct(r.high)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p>
        低い方は「7.3%」と「平均貸付割合＋2%」の低い方、高い方は「14.6%」と「平均貸付割合＋8.3%」の低い方です（国税通則法60条2項・租税特別措置法94条1項、地方税法附則3条の2）。平均貸付割合は財務大臣が毎年12月までに翌年分を告示します。
      </p>

      <h2>国税は2か月、地方税は1か月</h2>
      <ul>
        <li>
          <strong>国税</strong>（所得税・消費税・相続税など）：納期限の翌日から<strong>2か月</strong>
          を経過する日までが低い割合、その翌日から納付の日までが高い割合
        </li>
        <li>
          <strong>地方税</strong>（住民税・自動車税・固定資産税・軽自動車税・国保税など）：納期限の翌日から
          <strong>1か月</strong>を経過する日までが低い割合
        </li>
        <li>
          「1か月（2か月）を経過する日」は、納期限の翌日の1か月（2か月）後の同じ日の前日です。同じ日が無い月（1月31日の1か月後など）はその月の末日。この日は土日祝でも繰り下げません（繰り下げるのは納期限だけ）
        </li>
      </ul>

      <h2>端数処理のしかた</h2>
      <ul>
        <li>
          計算の基になる本税：国税は{yen(PRINCIPAL_RULE.kokuzei.unit)}未満を切り捨て（{yen(PRINCIPAL_RULE.kokuzei.min)}
          未満ならかからない）、地方税は{yen(PRINCIPAL_RULE.chihozei.unit)}未満を切り捨て（
          {yen(PRINCIPAL_RULE.chihozei.min)}未満ならかからない）
        </li>
        <li>期間ごとに「本税 × 割合 × 日数 ÷ 365」を計算して1円未満を切り捨て、足し合わせる（うるう年も365で割る）</li>
        <li>合計を100円未満切り捨て。1,000円未満なら全額切り捨て（国税・地方税で共通）</li>
      </ul>

      <h2>計算例</h2>
      {exampleResults.map((e) => (
        <div key={e.title}>
          <h3>{e.title}</h3>
          <p>
            本税 {yen(e.principal)}・{e.dueNote}。計算の基は {yen(e.r.basePrincipal)}。
          </p>
          <div className="stack-wrap">
            <table className="stack-table">
              <thead>
                <tr>
                  <th>期間</th>
                  <th>日数</th>
                  <th>割合</th>
                  <th>額</th>
                </tr>
              </thead>
              <tbody>
                {e.r.rows.map((row) => (
                  <tr key={row.from}>
                    <td data-label="期間">
                      {row.year}年 {periodLabel(row.from, row.to)}
                    </td>
                    <td data-label="日数">{row.days}日</td>
                    <td data-label="割合">{pct(row.rate)}</td>
                    <td data-label="額">{yen(row.amount)}</td>
                  </tr>
                ))}
                <tr>
                  <td data-label="期間">合計</td>
                  <td data-label="日数" />
                  <td data-label="割合" />
                  <td data-label="額">
                    {yen(e.r.rawTotal)} → <strong>{yen(e.r.total)}</strong>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      ))}

      <h2>このツールで扱わないもの</h2>
      <ul>
        <li>
          国税の期限後申告・修正申告・更正・決定、法定申告期限から1年を超える期間を除く特例（国税通則法61条）、納税の猶予・換価の猶予による減免、災害による免除
        </li>
        <li>加算税（無申告・過少申告・不納付）。延滞税とは別に課されます</li>
        <li>国保料・保育料・給食費など税以外の延滞金（市区町村の条例によるため）</li>
        <li>一部を先に納めた場合。一部を納めた日以降は、残りの本税で計算します（このツールは一括で納める場合だけ）</li>
      </ul>
      <p>該当しそうなときは、税務署・市区町村の窓口に相談してください。結果は一般的な計算の見込みで、個別の税務相談への回答ではありません。</p>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current="entaizei" />

      <ToolMeta slug="entaizei" ymyl>
        出典：
        <a
          href="https://www.nta.go.jp/taxes/shiraberu/taxanswer/osirase/9205.htm"
          target="_blank"
          rel="nofollow noopener noreferrer"
        >
          国税庁 タックスアンサー No.9205「延滞税について」
        </a>
        、
        <a
          href="https://www.nta.go.jp/taxes/nozei/entaizei/keisan/index.htm"
          target="_blank"
          rel="nofollow noopener noreferrer"
        >
          国税庁「延滞税の計算方法」
        </a>
        、
        <a
          href="https://www.mof.go.jp/tax_policy/summary/tins/n04_5.pdf"
          target="_blank"
          rel="nofollow noopener noreferrer"
        >
          財務省「延滞税・利子税・還付加算金について」（PDF）
        </a>
        、e-Gov 法令検索（
        <a href="https://laws.e-gov.go.jp/law/337AC0000000066" target="_blank" rel="nofollow noopener noreferrer">
          国税通則法
        </a>
        ・
        <a href="https://laws.e-gov.go.jp/law/332AC0000000026" target="_blank" rel="nofollow noopener noreferrer">
          租税特別措置法
        </a>
        ・
        <a href="https://laws.e-gov.go.jp/law/325AC0000000226" target="_blank" rel="nofollow noopener noreferrer">
          地方税法
        </a>
        ）にもとづき作成。
      </ToolMeta>
    </>
  );
}
