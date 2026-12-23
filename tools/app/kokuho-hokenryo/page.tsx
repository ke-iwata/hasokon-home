import type { Metadata } from 'next';
import Link from 'next/link';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import {
  INVOLUNTARY_RATIO_PERCENT,
  KOKUHO_DATA_CHECKED_AT,
  SENIOR_PENSION_JUDGE_DEDUCTION,
  UNIFIED_WARDS_NOTE,
} from '@/lib/kokuho';
import Calculator from './Calculator';
import { KEIGEN_ROWS, SALARY_ROWS, T } from './tables';

const SLUG = 'kokuho-hokenryo';

const title = '国民健康保険料 計算機（令和8年度・令和9年度）｜子ども・子育て支援金分と軽減つき';
const description =
  '世帯の人数・年齢・前年の所得から国保料の年額と月額を、医療・後期・介護・子ども分の内訳と7/5/2割軽減つきで計算。東京23区の料率が既定、他の市区町村は料率を入れ替えて使えます';

export const metadata: Metadata = {
  title,
  description,
  keywords: ['国民健康保険料', '国保', '計算', '令和8年度', '子ども・子育て支援金', '7割軽減', 'フリーランス', '自営業'],
  alternates: { canonical: `${SITE_URL}/${SLUG}/` },
  robots: robotsFor('kokuho-hokenryo'),
};

const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;
const man = (n: number) => `${(Math.round(n / 1_000) / 10).toLocaleString('ja-JP')}万円`;
const pct = (bp: number) => `${(bp / 100).toFixed(2)}%`;
const ja = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${y}年${m}月${d}日`;
};

const CAP_TOTAL = T.iryo.cap + T.shien.cap + T.kaigo.cap + T.kodomo.cap;
const S300 = SALARY_ROWS.find((r) => r.salary === 3_000_000)!;

const faq = [
  {
    q: '前年の所得とはいつの所得？',
    a: `4月から始まる年度の保険料は、その前の年の1〜12月の所得で決まります。令和8年度（2026年4月〜2027年3月）は令和7年（2025年）の所得、令和9年度は令和8年（2026年）の所得です。確定申告や住民税の申告をした所得がそのまま使われます。`,
  },
  {
    q: '扶養の家族も保険料を払うの？',
    a: `国保には「扶養」がありません。加入者1人ごとに均等割がかかり、世帯主がまとめて払います（東京23区の令和8年度は医療分${yen(T.iryo.perCapita)}・後期高齢者支援金分${yen(T.shien.perCapita)}など）。収入の無い家族は所得割はかかりませんが、均等割はかかります。未就学児は医療分・後期分の均等割が5割、18歳の年度末までの子は子ども分の均等割が0円です。`,
  },
  {
    q: '上限はいくら？',
    a: `区分ごとに限度額があり、東京23区の令和8年度は医療分${man(T.iryo.cap)}・後期高齢者支援金分${man(T.shien.cap)}・介護分${man(T.kaigo.cap)}・子ども分${man(T.kodomo.cap)}、合計${man(CAP_TOTAL)}です。限度額は全国の上限（政令）と同じか低い額を市区町村が決めます。`,
  },
  {
    q: '会社を辞めたら国保はいくら？',
    a: `前年の給与で決まるので、辞めた年度は高めです。倒産・解雇・雇止めなどで辞めた人（非自発的失業者）は、前年の給与所得を${INVOLUNTARY_RATIO_PERCENT}/100とみなして計算する軽減があり、この計算機の「会社都合などで辞めた」で反映できます。任意継続と比べるなら退職後の健康保険 比較を使ってください。`,
  },
  {
    q: 'フリーランス・自営業の所得は何を入れる？',
    a: '事業所得（売上 − 経費 − 青色申告特別控除）を「その他の所得」に入れます。国保の所得割は、総所得金額等から基礎控除43万円を引いた額にかかり、扶養控除・社会保険料控除・医療費控除などの所得控除は引けません。',
  },
  {
    q: '7割軽減になる所得はいくら？',
    a: `世帯の加入者（と国保に入っていない世帯主）の所得の合計が${man(T.keigen.base)}以下なら7割です（給与所得者等が2人以上なら1人につき${man(T.keigen.perEarner)}上がる）。5割は加入者1人につき${man(T.keigen.perMember5)}、2割は${man(T.keigen.perMember2)}を足した額以下です。65歳以上の人の年金所得は判定のときだけ${man(SENIOR_PENSION_JUDGE_DEDUCTION)}を引きます。全員の所得の申告が前提です。`,
  },
  {
    q: '令和8年度から何が変わった？',
    a: `子ども・子育て支援納付金分（子ども分）が加わり、4区分になりました。東京23区は所得割${pct(T.kodomo.rate)}・均等割${yen(T.kodomo.perCapita)}（18歳以上）・限度額${man(T.kodomo.cap)}です。18歳の年度末までの子の子ども分の均等割は全額軽減され、その分を18歳以上の均等割に上乗せしています。`,
  },
  {
    q: '年度の途中で国保に入ったら？',
    a: '入った月から月割りで計算します（年額 × 入っている月数 ÷ 12）。届出が遅れても、保険料は資格を得た月までさかのぼってかかります。抜けたときは、抜けた月の前月分までです。',
  },
];

const trail = breadcrumbFor('kokuho-hokenryo');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: '国民健康保険料 計算機（令和8年度・令和9年度）',
      url: `${SITE_URL}/${SLUG}/`,
      applicationCategory: 'FinanceApplication',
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

const src = (href: string, text: string) => (
  <a href={href} target="_blank" rel="nofollow noopener noreferrer">
    {text}
  </a>
);

/** 料率表の見方の図。**架空の市・架空の数字**（特定の自治体の公式ページに見えないように） */
const SAMPLE_RATES = [
  ['医療分', '7.00%', '40,000円', '25,000円', '66万円'],
  ['後期高齢者支援金分', '2.50%', '13,000円', '8,000円', '26万円'],
  ['介護分', '2.20%', '15,000円', '6,000円', '17万円'],
  ['子ども・子育て支援納付金分', '0.25%', '1,000円', '800円', '3万円'],
];

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>国民健康保険料 計算機（令和8年度・令和9年度）</h1>
      <p className="lead">
        世帯の加入者ごとの年齢と前年の所得を入れると、国保料の<strong>年額と月々の額</strong>を、
        医療分・後期高齢者支援金分・介護分・<strong>子ども・子育て支援納付金分</strong>の4区分の内訳と、
        7割・5割・2割軽減の判定理由つきで出します。東京23区の料率が既定で、他の市区町村は料率を入れ替えて使えます。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>国保料の計算の仕組み（所得割・均等割・平等割）</h2>
      <p>
        国保料は区分ごとに「所得割＋均等割＋平等割」を出し、限度額で頭打ちにして足します。
      </p>
      <ul>
        <li>
          <strong>所得割</strong>：加入者それぞれの前年の総所得金額等から基礎控除{man(T.baseDeduction)}を引いた額（旧ただし書き所得）の合計 × 率。
          扶養控除・社会保険料控除などは引けません
        </li>
        <li>
          <strong>均等割</strong>：加入者1人ごとの定額。収入の無い家族にもかかります
        </li>
        <li>
          <strong>平等割</strong>：1世帯ごとの定額。東京23区には無く、政令市などの多くにあります
        </li>
      </ul>
      <p>東京23区（特別区の共通基準）の令和8年度の料率は次のとおりです。</p>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>区分</th>
              <th style={{ textAlign: 'right' }}>所得割</th>
              <th style={{ textAlign: 'right' }}>均等割</th>
              <th style={{ textAlign: 'right' }}>限度額</th>
            </tr>
          </thead>
          <tbody>
            {(
              [
                ['医療分', T.iryo],
                ['後期高齢者支援金分', T.shien],
                ['介護分（40〜64歳）', T.kaigo],
                ['子ども・子育て支援納付金分', T.kodomo],
              ] as const
            ).map(([name, p]) => (
              <tr key={name}>
                <td>{name}</td>
                <td style={{ textAlign: 'right' }}>{pct(p.rate)}</td>
                <td style={{ textAlign: 'right' }}>{yen(p.perCapita)}</td>
                <td style={{ textAlign: 'right' }}>{man(p.cap)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">{UNIFIED_WARDS_NOTE}（東京都「令和8年度 特別区国民健康保険料一覧表」）。</p>

      <h2>単身・給与収入だけの年額（令和8年度・東京23区）</h2>
      <p>
        前年（令和7年）の給与収入だけの単身世帯の年額です。給与収入{man(S300.salary)}・39歳以下なら年{yen(S300.young)}です。
      </p>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>給与収入</th>
              <th style={{ textAlign: 'right' }}>19〜39歳</th>
              <th style={{ textAlign: 'right' }}>40〜64歳</th>
            </tr>
          </thead>
          <tbody>
            {SALARY_ROWS.map((row) => (
              <tr key={row.salary}>
                <td>
                  {man(row.salary)}
                  {row.tenths > 0 && <span className="hint">（{row.tenths}割軽減）</span>}
                </td>
                <td style={{ textAlign: 'right' }}>{yen(row.young)}</td>
                <td style={{ textAlign: 'right' }}>{yen(row.kaigo)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>令和8年度から加わった子ども・子育て支援納付金分</h2>
      <p>
        令和8年度から、子ども・子育て支援金の国保の分として4つ目の区分が加わりました。東京23区は所得割{pct(T.kodomo.rate)}・
        均等割{yen(T.kodomo.perCapita)}・限度額{man(T.kodomo.cap)}です。<strong>18歳に達する日以後の最初の3月31日までの子は均等割が全額軽減</strong>され、
        その分を18歳以上の人の均等割に上乗せしています（23区は1,800円＋73円）。会社員の健康保険の支援金率とは別の数字です。
      </p>

      <h2>7割・5割・2割軽減の線（早見表）</h2>
      <p>
        世帯の軽減判定所得（世帯主と加入者全員の前年の所得の合計）が次の額以下なら、均等割と平等割が軽減されます。
        給与所得者等（給与収入55万円超、または年金収入が65歳未満60万円超・65歳以上125万円超の人）が2人以上いる世帯は、
        1人増えるごとに線が{man(T.keigen.perEarner)}上がります。
      </p>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>加入者の人数</th>
              <th style={{ textAlign: 'right' }}>7割</th>
              <th style={{ textAlign: 'right' }}>5割</th>
              <th style={{ textAlign: 'right' }}>2割</th>
            </tr>
          </thead>
          <tbody>
            {KEIGEN_ROWS.map((row) => (
              <tr key={row.members}>
                <td>{row.members}人</td>
                <td style={{ textAlign: 'right' }}>{man(row.lines[7])}以下</td>
                <td style={{ textAlign: 'right' }}>{man(row.lines[5])}以下</td>
                <td style={{ textAlign: 'right' }}>{man(row.lines[2])}以下</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        <strong>軽減は、世帯主と加入者全員の所得の申告（収入が無い人も含む）が前提</strong>です。申告していない人がいると軽減されません。
        65歳以上の人の年金所得は、判定のときだけ{man(SENIOR_PENSION_JUDGE_DEDUCTION)}を引きます。
        未就学児は、軽減後の医療分・後期分の均等割からさらに5割が軽減されます。
      </p>

      <h2>40〜64歳の介護分</h2>
      <p>
        40歳から64歳までの加入者には介護分（東京23区は所得割{pct(T.kaigo.rate)}・均等割{yen(T.kaigo.perCapita)}・限度額{man(T.kaigo.cap)}）がかかります。
        所得割は40〜64歳の人の所得にだけかかります。65歳からは介護保険料として別に払うので、国保料には入りません。
        年度の途中で40歳・65歳になる人は、その月から月割りで変わります（この計算機は年度の区分で見ています）。
      </p>

      <h2>年度の途中で入る・抜けるとき</h2>
      <p>
        国保の保険料は月割りで、入った月から抜けた月の前月までかかります。退職して4月以外に入った人は、年額 × 月数 ÷ 12 になります。
        会社都合などで辞めた人は、離職日の翌日の属する月から翌年度末まで、給与所得を{INVOLUNTARY_RATIO_PERCENT}/100とみなす軽減があります（届出が要ります）。
        任意継続や家族の扶養と比べるなら<Link href="/taishokugo-kenko-hoken/">退職後の健康保険 比較</Link>で月ごとに並べられます。
      </p>

      <h2>産前産後の免除</h2>
      <p>
        令和6年1月から、出産する国保の加入者は、出産予定月の前月から4か月（多胎は3か月前から6か月）の<strong>所得割と均等割</strong>が免除されます。
        出産予定日の6か月前から届け出られます。国民年金の免除は別の制度で、
        <Link href="/kokunen-ikuji-menjo/">国民年金の産前産後・育児期間の免除</Link>で確かめられます。
      </p>

      <h2>お住まいの市区町村の料率表の見方</h2>
      <p>
        市区町村の「保険料の計算方法」のページには、区分ごとの表が載っています。計算機の「自分で入れる」は、その表の並びのまま写せるようにしてあります。
        下は<strong>架空の市の架空の数字</strong>で描いた見本です。
      </p>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <caption style={{ textAlign: 'left', fontSize: 'var(--fs-sm)', paddingBottom: 6 }}>
            見本：◯◯市（架空）の令和8年度の国民健康保険料率
          </caption>
          <thead>
            <tr>
              <th>区分</th>
              <th style={{ textAlign: 'right' }}>所得割率 → 所得割率（%）</th>
              <th style={{ textAlign: 'right' }}>均等割額 → 均等割</th>
              <th style={{ textAlign: 'right' }}>平等割額 → 平等割</th>
              <th style={{ textAlign: 'right' }}>賦課限度額 → 限度額</th>
            </tr>
          </thead>
          <tbody>
            {SAMPLE_RATES.map(([name, ...cells]) => (
              <tr key={name}>
                <td>{name}</td>
                {cells.map((c, i) => (
                  <td key={i} style={{ textAlign: 'right' }}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">
        「基礎分」「基礎賦課額」は医療分のことです。子ども分の均等割が「均等割」と「18歳以上均等割」に分かれている表は、2つを足した額を入れてください。
        資産割のある市区町村は、資産割を除いた額になります。
      </p>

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
        出典：{src('https://laws.e-gov.go.jp/law/333AC0000000192', 'e-Gov「国民健康保険法」')}／
        {src(
          'https://www.hokeniryo.metro.tokyo.lg.jp/documents/d/hokeniryo/tokubetuku202605-pdf',
          '東京都「令和8年度 特別区国民健康保険料一覧表」',
        )}
        ／{src('https://www.city.ota.tokyo.jp/seikatsu/kokunen/kokuho/hokenryou/keisan.html', '大田区「保険料の計算方法」')}／
        {src('https://www.city.shinjuku.lg.jp/hoken/hoken01_002029.html', '新宿区「保険料の計算例について」')}／
        {src('https://www.city.meguro.tokyo.jp/kokuho/kurashi/kokuho/keisan.html', '目黒区「保険料の計算方法」')}／
        {src(
          'https://www.city.nagoya.jp/kurashi/hoken/1011736/1011793/1011807/1011809.html',
          '名古屋市「所得基準による減額制度の対象となる基準所得額」',
        )}
        ／{src(
          'https://www.city.chuo.lg.jp/kurasi/kokuminkenko/kokuminkenko1/fhonen_20100326151515959.html',
          '中央区「未就学児の均等割額の減額」',
        )}
        ／{src('https://www.city.shinjuku.lg.jp/hoken/hoken02_000102.html', '新宿区「非自発的失業者の国民健康保険料の軽減」')}
        。制度データの最終確認日は{ja(KOKUHO_DATA_CHECKED_AT)}です。
      </ToolMeta>
    </>
  );
}
