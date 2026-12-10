import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import { ELECTRONIC_THRESHOLD, FUDOSAN_THRESHOLDS, HOSHU_CATEGORIES, manYen, submissionFor } from '@/lib/hotei-chosho';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import Calculator from './Calculator';

// ビルドした日から見た今回の提出。期限を過ぎてからのデプロイで「次回」に切り替わる
// （画面の中の判定は、開いた日でもう一度切り替える）
const BUILD_DATE = new Date();
const ctx = submissionFor(BUILD_DATE.toISOString().slice(0, 10));
const Y = ctx.submitYear;
const B = ctx.baseYear;

const title = `法定調書の提出 判定｜源泉徴収票・支払調書・e-Tax ${ELECTRONIC_THRESHOLD}枚基準（${Y}年提出）`;
const description = ctx.deadline
  ? `${Y}年1月の提出（${ctx.bunLabel}）から、e-Tax 等の義務は種類ごとに前々年${ELECTRONIC_THRESHOLD}枚以上に。給与支払報告書を出せば源泉徴収票は税務署に出したものとみなされます（みなし提出）。枚数から何を・何枚・紙か電子か・期限（${Number(ctx.deadline.slice(0, 4))}年${Number(ctx.deadline.slice(5, 7))}月${Number(ctx.deadline.slice(8))}日）を判定。`
  : `${Y}年の提出（${ctx.bunLabel}）の法定調書を判定。e-Tax 等の義務は種類ごとに前々年${ELECTRONIC_THRESHOLD}枚以上、給与支払報告書を出せば源泉徴収票は税務署に出したものとみなされます（みなし提出）。何を・何枚・紙か電子かを判定します。`;

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/hotei-chosho/` },
  robots: robotsFor('hotei-chosho'),
};

const faq = [
  {
    q: `${B}年（令和${B - 2018}年）1〜12月に紙で28枚出した。${B + 1}年1月には令和${B - 2018}年分を35枚出す（出した）。e-Tax は必須ですか？`,
    a: `${Y}年1月の提出（${ctx.bunLabel}）の基準年は${B}年で、その年に提出すべきだったのは28枚なので、${Y}年は紙でもよいにあたります。${B + 1}年1月に出した35枚は、基準年${B + 1}年の枚数として、${Y + 1}年1月の提出（令和${Y - 2018}年分）の判定に使います。「◯年分」ではなく、提出した年（暦年）で数えるのがポイントです。`,
  },
  {
    q: '30枚は、すべての法定調書の合計で数えるのですか？',
    a: `いいえ、法定調書の種類ごとに数えます。たとえば基準年に給与所得の源泉徴収票が40枚、報酬・料金の支払調書が15枚なら、源泉徴収票（いまは給与支払報告書）は電子が必要、報酬・料金の支払調書は紙でもよい、と分かれます。合計の55枚では判定しません。`,
  },
  {
    q: '給与所得の源泉徴収票は、もう税務署に出さなくてよいのですか？',
    a: `${Y}年1月1日以後に出す分（${ctx.bunLabel}以後）は、市区町村へ給与支払報告書を出せば、税務署へ源泉徴収票を出したものとみなされます（みなし提出）。給与支払報告書は eLTAX・光ディスク等・紙のどれで出しても対象です。ただし従業員本人に渡す源泉徴収票は、これまでどおり全員分を作って渡します。また、基準年の源泉徴収票が${ELECTRONIC_THRESHOLD}枚以上だった会社は、給与支払報告書を eLTAX 等の電子で出します。`,
  },
  {
    q: '源泉徴収票だけを出していた会社は、法定調書合計表も要らなくなりますか？',
    a: '税務署に出すものが給与所得の源泉徴収票だけで、みなし提出を使うなら、法定調書合計表も要りません。退職所得の源泉徴収票や報酬・料金の支払調書など、ほかの種類を1枚でも出すときは合計表を出し、合計表には実際に税務署へ出すものだけを書きます。',
  },
  {
    q: `開業・設立したばかりで、基準年（${B}年）には何も出していません。今回の枚数が30枚を超えても紙でよいですか？`,
    a: `基準年に提出すべきだった法定調書が無ければ、今回の枚数が${ELECTRONIC_THRESHOLD}枚以上でも電子提出の義務はかかりません（紙でもよいにあたります）。今回の枚数は、2年後（${Y + 2}年1月）の提出の判定に使います。`,
  },
];

const trail = breadcrumbFor('hotei-chosho');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: '法定調書の提出 判定',
      url: `${SITE_URL}/hotei-chosho/`,
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      dateModified: toolUpdatedAt('hotei-chosho'),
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

/**
 * 「30枚はどう数えるか」の図。基準年 → 翌年 → 提出年の3つの1月を横に並べ、
 * どの年の提出が今回の判定に使われるかを示す
 */
function CountDiagram() {
  const cols = [
    { year: B, sub: `令和${B - 2019}年分を出した年`, note: 'この年の枚数で判定', hi: true },
    { year: B + 1, sub: `令和${B - 2018}年分を出した年`, note: `${Y + 1}年の判定に使う`, hi: false },
    { year: Y, sub: `${ctx.bunLabel}を出す年`, note: '今回の提出', hi: false },
  ];
  const w = 104;
  return (
    <svg
      viewBox="0 0 340 128"
      role="img"
      aria-label={`${Y}年の提出は、前々年の${B}年1〜12月に提出すべきだった枚数で判定する。${B + 1}年の枚数は使わない`}
      style={{ width: '100%', maxWidth: 520, height: 'auto', display: 'block', margin: '12px auto' }}
    >
      {cols.map((c, i) => {
        const x = 4 + i * (w + 12);
        return (
          <g key={c.year}>
            <rect
              x={x}
              y={4}
              width={w}
              height={84}
              rx={6}
              fill={c.hi ? 'var(--accent-soft)' : 'transparent'}
              stroke={c.hi ? 'var(--accent)' : 'var(--border)'}
              strokeWidth={c.hi ? 2 : 1}
            />
            <text x={x + w / 2} y={30} textAnchor="middle" fontSize={16} fontWeight={700} fill="currentColor">
              {c.year}年
            </text>
            <text x={x + w / 2} y={52} textAnchor="middle" fontSize={10} fill="currentColor" opacity={0.8}>
              {c.sub}
            </text>
            <text x={x + w / 2} y={74} textAnchor="middle" fontSize={11} fontWeight={c.hi ? 700 : 400} fill="currentColor">
              {c.note}
            </text>
          </g>
        );
      })}
      <path d="M 56 96 Q 56 120 170 120 Q 288 120 288 96" fill="none" stroke="var(--accent)" strokeWidth={2} />
      <path d="M 282 102 L 288 94 L 294 102" fill="none" stroke="var(--accent)" strokeWidth={2} />
      <text x={170} y={114} textAnchor="middle" fontSize={10} fill="currentColor">
        前々年（基準年）の枚数 ≧ {ELECTRONIC_THRESHOLD}枚 なら電子
      </text>
    </svg>
  );
}

const MINASHI_ROWS: { item: string; status: string }[] = [
  { item: '税務署へ出す給与所得の源泉徴収票', status: '要らない（給与支払報告書でみなし提出）' },
  { item: '出すものが源泉徴収票だけのときの法定調書合計表', status: '要らない' },
  { item: '市区町村へ出す給与支払報告書', status: '要る（基準年30枚以上なら eLTAX 等の電子）' },
  { item: '源泉徴収票の作成と本人への交付', status: '要る（全員分。個人番号は書かない）' },
  { item: '退職所得の源泉徴収票', status: `要る（${ctx.bunLabel}から居住者分はすべて）` },
  { item: '報酬・料金、不動産などの支払調書', status: '要る（これまでどおり。合計表も出す）' },
];

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>
        法定調書の提出 判定（{Y}年提出・{ctx.bunLabel}）
      </h1>
      <p className="lead">
        {Y}年1月の提出から、e-Tax 等で出す義務は<strong>種類ごとに前々年{ELECTRONIC_THRESHOLD}枚以上</strong>
        に下がり、給与所得の源泉徴収票は<strong>給与支払報告書を出せば税務署に出したものとみなされます</strong>
        。種類ごとの枚数を入れると、何を・何枚・紙でよいか電子か・期限を1画面で返します。入力はどこにも送りません。
      </p>

      <Calculator buildDate={BUILD_DATE.toISOString()} />

      <AdUnit position="below-tool" />

      <h2>30枚はどう数えるか</h2>
      <CountDiagram />
      <ul>
        <li>
          <strong>種類ごと</strong>
          ：給与所得の源泉徴収票・退職所得の源泉徴収票・報酬・料金の支払調書…と、法定調書の種類ごとに数えます。合計枚数ではありません
        </li>
        <li>
          <strong>前々年（基準年）</strong>：{Y}年1月の提出なら、基準年は{B}年1〜12月。その中身は主に令和{B - 2019}
          年分（{B}年1月に出したもの）で、{B + 1}年1月に出した令和{B - 2018}年分ではありません
        </li>
        <li>
          <strong>提出すべきだった枚数</strong>
          ：実際に出した枚数ではなく、出すべきだった枚数です。出し忘れた分も含め、訂正・取消で出し直した分は同じ人を二重に数えません
        </li>
        <li>
          {ELECTRONIC_THRESHOLD}枚以上の種類は、e-Tax・クラウド等・光ディスク等のどれかで出します。紙で出しても提出したことになりません（2026年12月31日までに出すものは100枚以上が基準でした）
        </li>
      </ul>

      <h2>みなし提出で何が要らなくなるか／要るままか</h2>
      <div className="stack-wrap">
        <table className="stack-table">
          <thead>
            <tr>
              <th>書類・作業</th>
              <th>2027年1月の提出から</th>
            </tr>
          </thead>
          <tbody>
            {MINASHI_ROWS.map((r) => (
              <tr key={r.item}>
                <td data-label="書類・作業">{r.item}</td>
                <td data-label="2027年1月の提出から">{r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        源泉徴収票と給与支払報告書を一度に作って出せた eLTAX の「一元化」機能は2026年9月で終わっています。古い手順の記事に沿って操作しないよう注意してください。
      </p>

      <h2>支払調書の提出範囲（金額基準）</h2>
      <p>同じ人へ1年に支払った合計が、次の額を<strong>超える</strong>ものを出します（ちょうどの額は入りません）。</p>
      <ul>
        {HOSHU_CATEGORIES.map((c) => (
          <li key={c.id}>
            報酬・料金：{c.label} — {manYen(c.threshold)}超
          </li>
        ))}
        <li>不動産の使用料等 — {manYen(FUDOSAN_THRESHOLDS.fudosanShiyo)}超（法人と不動産業者である個人が支払うもの）</li>
        <li>不動産等の譲受けの対価 — {manYen(FUDOSAN_THRESHOLDS.fudosanJoto)}超</li>
        <li>不動産等の売買・貸付けのあっせん手数料 — {manYen(FUDOSAN_THRESHOLDS.fudosanAssen)}超</li>
        <li>退職所得の源泉徴収票 — {ctx.bunLabel}から居住者分はすべて（役員以外の省略は無くなりました）</li>
      </ul>

      <h2>このツールでしないこと</h2>
      <ul>
        <li>調書そのものの作成・様式の出力はしません（会計ソフト・e-Tax で作ります）。個人番号も入力しません</li>
        <li>償却資産申告・給与支払報告書の様式など、地方税の書類は作りません</li>
        <li>
          結果は公表された基準への当てはめで、税務の相談への回答ではありません。最終的には国税庁の手引で確かめてください
        </li>
      </ul>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current="hotei-chosho" />

      <ToolMeta slug="hotei-chosho" ymyl>
        出典：
        <a
          href="https://www.nta.go.jp/publication/pamph/hotei/tebiki2026/PDF/14.pdf"
          target="_blank"
          rel="nofollow noopener noreferrer"
        >
          国税庁「令和8年分 法定調書の作成と提出の手引」（PDF）
        </a>
        、
        <a
          href="https://www.nta.go.jp/users/gensen/hotei/index/minashi.htm"
          target="_blank"
          rel="nofollow noopener noreferrer"
        >
          国税庁「源泉徴収票のみなし提出の特例 特設ページ」
        </a>
        、
        <a
          href="https://www.nta.go.jp/taxes/shiraberu/taxanswer/hotei/7455.htm"
          target="_blank"
          rel="nofollow noopener noreferrer"
        >
          国税庁 タックスアンサー No.7455「法定調書の光ディスク等又はe-Taxによる提出義務基準」
        </a>
        、
        <a
          href="https://www.nta.go.jp/publication/pamph/koho/campaign/r8/Dec/01.htm"
          target="_blank"
          rel="nofollow noopener noreferrer"
        >
          国税庁「法定調書を提出する方はご注意を」
        </a>
        、
        <a
          href="https://www.mof.go.jp/tax_policy/tax_reform/outline/fy2026/explanation/PDF/p0089-0140.pdf"
          target="_blank"
          rel="nofollow noopener noreferrer"
        >
          財務省「令和8年度 税制改正の解説」（PDF）
        </a>
        にもとづき作成。
      </ToolMeta>
    </>
  );
}
