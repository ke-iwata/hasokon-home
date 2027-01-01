import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import PublicToolLink, { ToolLink } from '@/app/PublicToolLink';
import {
  GENMEN_LIMITS,
  KUBUN_LINES,
  KYUFU_MONTHLY,
  SCHOOL_LABELS,
  type School,
} from '@/lib/shugaku-shien';
import Calculator from './Calculator';

const title = '大学無償化（修学支援新制度）判定｜課税証明書の2つの数字で支援区分・減免額・給付型奨学金';
const description =
  '住民税の課税証明書の「課税標準額」と「調整控除額」から支給額算定基準額を出し、第I〜第IV区分・多子世帯のどれに当たるか、授業料・入学金の減免と給付型奨学金の月額、4年間の合計を判定します。上の子が扶養を外れて多子世帯でなくなる半期も表で示します。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/shugaku-shien/` },
  robots: robotsFor('shugaku-shien'),
};

const yen = (v: number) => `${v.toLocaleString('ja-JP')}円`;

const faq = [
  {
    q: '年収いくらまでが対象ですか？',
    a: `目安は、両親・本人・中学生の4人家族で第I区分（住民税非課税）が約270万円、第II区分が約300万円、第III区分が約380万円、第IV区分（多子世帯・私立理工農系）が約600万円までです。ただしこれは世帯の形を決め打ちした目安で、実際は年収ではなく住民税の「支給額算定基準額」（課税標準額×6%−市町村民税の調整控除額）で決まります。共働き・自営業・扶養の人数・政令指定都市かどうかで目安は簡単に外れるので、課税証明書の数字で確かめてください。`,
  },
  {
    q: '多子世帯は何人目から？上の子が就職したらどうなりますか？',
    a: '生計維持者が扶養する子が3人以上の世帯が多子世帯で、大学等に通うどの子も授業料・入学金の減免（上限まで満額）の対象になります。上の子が就職などで扶養を外れて2人になると、在学中でも多子世帯ではなくなります。ただし判定に使うのは12月31日時点の扶養で、翌年の10月から1年間効くため、4月に就職してもその年度にすぐ外れるわけではありません。扶養を外れた年の12月31日の情報が使われる翌年10月から外れます。',
  },
  {
    q: 'ふるさと納税や住宅ローン控除をしていると不利になりますか？',
    a: 'なりません。支給額算定基準額は課税標準額×6%から調整控除額（と調整額）だけを引いて出すので、ふるさと納税の寄附金税額控除や住宅ローン控除などの税額控除は判定に影響しません。課税証明書の「所得割額」はこれらの控除で小さくなっていますが、判定には所得割額ではなく課税標準額を使います。',
  },
  {
    q: '政令指定都市だと何が違いますか？',
    a: '政令指定都市は市民税の税率が8%（ほかは6%）で、調整控除額も大きくなります。そのまま引くと有利になりすぎるため、政令指定都市に市民税を納めている人は（調整控除額＋調整額）に3/4を掛けてから課税標準額×6%から引きます。このツールでは「政令指定都市に住んでいる」にチェックすると自動で3/4を掛けます。',
  },
  {
    q: '区分はいつ見直されますか？',
    a: '毎年10月に見直されます。4〜9月分は前々年の所得（前年度の住民税）、10〜翌3月分は前年の所得（今年度の住民税）で区分を決めます。収入が増えれば区分が下がったり対象外になったりし、減れば上がることもあります。多子世帯かどうかも同じ時期に、12月31日時点の扶養で見直されます。',
  },
  {
    q: '成績の要件はありますか？',
    a: 'あります。入学前は高校の成績や学修意欲（学修計画書など）で、入学後は修得単位数・GPA・出席の状況で確認され、要件を満たさないと支援が打ち切られたり止まったりします。このツールは家計の基準（所得・資産・多子世帯）だけを判定していて、学業の要件や在留資格、進学先が対象機関（確認大学等）かどうかは判定していません。',
  },
];

const trail = breadcrumbFor('shugaku-shien');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: '大学無償化（修学支援新制度）判定',
      url: `${SITE_URL}/shugaku-shien/`,
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      dateModified: toolUpdatedAt('shugaku-shien'),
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

const SCHOOLS = Object.keys(SCHOOL_LABELS) as School[];

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>大学無償化（修学支援新制度）判定</h1>
      <p className="lead">
        いわゆる「大学無償化」（高等教育の修学支援新制度）の支援区分を、住民税の課税証明書・決定通知書の2つの数字（課税標準額・市町村民税の調整控除額）から判定します。
        授業料・入学金の減免（上限あり）と給付型奨学金の月額、在学中の合計に加え、上の子が扶養を外れて多子世帯でなくなる時期も半期ごとに示します。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>支援区分の決まり方</h2>
      <p>
        区分は、学生本人と生計維持者（原則として父母の2人）の<strong>支給額算定基準額</strong>の合計で決まります。
        支給額算定基準額は次の式で出し、100円未満を切り捨てます。所得割が非課税なら0円です。
      </p>
      <p>
        <strong>課税標準額 × 6% −（市町村民税の調整控除額 ＋ 調整額）</strong>
        <br />
        政令指定都市に市民税を納めている人は、（調整控除額＋調整額）に 3/4 を掛けます。
      </p>
      <table>
        <thead>
          <tr>
            <th>区分</th>
            <th>支給額算定基準額の合計</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style={{ textAlign: 'left' }}>第I区分</td>
            <td>{yen(KUBUN_LINES.k1)}未満（市町村民税所得割が非課税）</td>
          </tr>
          <tr>
            <td style={{ textAlign: 'left' }}>第II区分</td>
            <td>
              {yen(KUBUN_LINES.k1)}以上 {yen(KUBUN_LINES.k2)}未満
            </td>
          </tr>
          <tr>
            <td style={{ textAlign: 'left' }}>第III区分</td>
            <td>
              {yen(KUBUN_LINES.k2)}以上 {yen(KUBUN_LINES.k3)}未満
            </td>
          </tr>
          <tr>
            <td style={{ textAlign: 'left' }}>第IV区分</td>
            <td>
              {yen(KUBUN_LINES.k3)}以上 {yen(KUBUN_LINES.k4)}未満（多子世帯 または 私立理工農系）
            </td>
          </tr>
          <tr>
            <td style={{ textAlign: 'left' }}>多子世帯</td>
            <td>所得制限なし（授業料・入学金の減免のみ）</td>
          </tr>
        </tbody>
      </table>
      <p>
        資産（預貯金・有価証券などの合計。不動産は含めない）は、学生本人と生計維持者の合計で5,000万円未満が条件です（多子世帯の減免は3億円未満）。
      </p>

      <h2>「無償化」でも全額無料ではない</h2>
      <p>
        支援は<strong>授業料・入学金の減免（国の上限額まで）</strong>と<strong>給付型奨学金</strong>の2つです。学校の授業料が上限額を超えていれば差額は自己負担で、施設設備費・教材費なども対象外です。
        多子世帯でない第II区分は上限額の2/3、第III区分は1/3になります。多子世帯は区分にかかわらず上限額まで満額減免され、区分で変わるのは給付型奨学金の月額だけです。
      </p>
      <h3>授業料・入学金の減免の上限額（年額・満額）</h3>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>学校</th>
              <th>国公立 入学金</th>
              <th>国公立 授業料</th>
              <th>私立 入学金</th>
              <th>私立 授業料</th>
            </tr>
          </thead>
          <tbody>
            {SCHOOLS.map((s) => (
              <tr key={s}>
                <td style={{ textAlign: 'left' }}>{SCHOOL_LABELS[s]}</td>
                <td>{yen(GENMEN_LIMITS.kokkoritsu[s].nyugaku)}</td>
                <td>{yen(GENMEN_LIMITS.kokkoritsu[s].jugyo)}</td>
                <td>{yen(GENMEN_LIMITS.shiritsu[s].nyugaku)}</td>
                <td>{yen(GENMEN_LIMITS.shiritsu[s].jugyo)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>給付型奨学金の月額（大学・短大・専門学校）</h3>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>区分</th>
              <th>国公立 自宅</th>
              <th>国公立 自宅外</th>
              <th>私立 自宅</th>
              <th>私立 自宅外</th>
            </tr>
          </thead>
          <tbody>
            {(['k1', 'k2', 'k3', 'k4'] as const).map((k) => (
              <tr key={k}>
                <td style={{ textAlign: 'left' }}>
                  {{ k1: '第I区分', k2: '第II区分', k3: '第III区分', k4: '第IV区分（多子世帯に限る）' }[k]}
                </td>
                <td>{yen(KYUFU_MONTHLY.kokkoritsu.jitaku[k])}</td>
                <td>{yen(KYUFU_MONTHLY.kokkoritsu.jitakugai[k])}</td>
                <td>{yen(KYUFU_MONTHLY.shiritsu.jitaku[k])}</td>
                <td>{yen(KYUFU_MONTHLY.shiritsu.jitakugai[k])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        私立理工農系（多子世帯でない）の第IV区分は、授業料のうち文系との差額だけが減免の対象で、入学金の減免と給付型奨学金はありません。
        多子世帯で支給額算定基準額が{yen(KUBUN_LINES.k4)}以上のときは、減免だけで給付は0円です。
      </p>

      <h2>多子世帯の落とし穴：上の子が扶養を外れる年</h2>
      <p>
        多子世帯は「生計維持者が扶養する子が3人以上」です。上の子が就職などで扶養を外れて2人になると、<strong>在学中でも対象外</strong>になります。
        判定に使うのは<strong>12月31日時点の扶養</strong>で、その翌年の10月から1年間効きます。
      </p>
      <p>
        たとえば長子が2028年3月に卒業して4月に就職すると、2028年12月31日の扶養は2人です。この情報が使われるのは2029年10月からなので、2027年4月に入学した本人は3年生の後期（2029年10月〜）から多子世帯でなくなります。
        「長子が就職した年度から外れる」と考えると、1年半早く見積もってしまいます。
      </p>

      <h2>課税証明書のどこを見るか</h2>
      <p>
        自治体によって様式は違いますが、「課税標準額（課税総所得金額等）」と「調整控除額」の欄があります。
        調整控除額は<strong>市町村民税（市区町村民税）の分だけ</strong>を使います。市町村民税と道府県民税の合計で1欄に書かれているときは、
        合計に3/5（政令指定都市は4/5）を掛けると市町村民税の分になります。道府県民税の分まで足して入れると、基準額が小さく出て実際より有利な区分に見えてしまいます。
      </p>
      <PublicToolLink slug="juminzei-hikazei">
        <p>
          第I区分は「市町村民税の所得割が非課税」の世帯です。収入から非課税かどうかを見るなら
          <ToolLink slug="juminzei-hikazei">住民税非課税 判定</ToolLink>へ。
        </p>
      </PublicToolLink>
      <PublicToolLink slug="juminzei-keisan">
        <p>
          課税標準額と調整控除額を収入から出すなら<ToolLink slug="juminzei-keisan">住民税 計算機</ToolLink>へ。
        </p>
      </PublicToolLink>
      <PublicToolLink slug="koko-jugyoryo">
        <p>
          高校の授業料（就学支援金）は<ToolLink slug="koko-jugyoryo">高校授業料 実質負担 計算機</ToolLink>で。
        </p>
      </PublicToolLink>

      <div className="note">
        このツールの判定は目安です。採用は日本学生支援機構と学校が決めます。学業の要件（成績・出席）、在留資格、進学先が対象機関（確認大学等）かどうかは判定していません。
        対象機関は文部科学省の
        <a href="https://www.mext.go.jp/a_menu/koutou/hutankeigen/1420041.htm" target="_blank" rel="nofollow noopener noreferrer">
          確認大学等の一覧
        </a>
        で確かめてください。
      </div>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current="shugaku-shien" />

      <ToolMeta slug="shugaku-shien" ymyl>
        出典：日本学生支援機構「
        <a href="https://www.jasso.go.jp/shogakukin/about/kyufu/kakei/zaigaku.html" target="_blank" rel="nofollow noopener noreferrer">
          給付奨学金の家計基準（在学採用）
        </a>
        」（区分の線・支給額算定基準額の算定式・資産基準）、「
        <a href="https://www.jasso.go.jp/shogakukin/about/kyufu/kingaku.html" target="_blank" rel="nofollow noopener noreferrer">
          給付奨学金の支給額
        </a>
        」（月額の表）、「支給額算定基準額及び貸与額算定基準額の算定方法等に関する細則」、文部科学省「
        <a href="https://www.mext.go.jp/a_menu/koutou/hutankeigen/index.htm" target="_blank" rel="nofollow noopener noreferrer">
          高等教育の修学支援新制度
        </a>
        」（授業料等減免の上限額・多子世帯の減免）および「令和7年度からの奨学金制度の改正（多子世帯の大学等の授業料等減免）に係るFAQ」にもとづき作成。
        数字は令和8年度（2026年度）の公表値で、令和9年度の公表後に見直します。
      </ToolMeta>
    </>
  );
}
