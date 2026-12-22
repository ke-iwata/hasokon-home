import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import { formatJa, parseDate, type DateParts } from '@/lib/date-parts';
import { HOLIDAY_LAST_YEAR, HOLIDAY_UPDATED_AT } from '@/lib/nissu-keisan';
import { calcRent, calcSalary, DEFAULT_ANNUAL_HOLIDAYS, DEFAULT_HOLIDAY_RULE, monthSummaries } from '@/lib/hiwari-keisan';
import Calculator from './Calculator';

/*
 * 日割り計算（家賃・給与・月額料金）
 * 仕様: docs/features/hiwari-keisan.md
 *
 * 例の額は本文に手で書かず、lib の関数で作る（docs/features/thin-tool-content.md）。
 * 民間の個別サービス名は出さない。出典は法令（e-Gov）と官公庁だけ。
 */

const SLUG = 'hiwari-keisan';

const title = '日割り計算｜家賃・給与（入社・退職月・欠勤控除）・月額料金を方式ごとに比較';
const description =
  '月額と期間を入れると、その月の日数・30日・365日・所定労働日（土日祝を除く。祝日込み）で割った日割り額を並べて出します。入居・退去の家賃、入社・退職月の給与と欠勤控除、サブスクなどの月額料金に。社会保険料・住民税が日割りにならない理由もFAQで。登録不要・無料。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/${SLUG}/` },
  robots: robotsFor('hiwari-keisan'),
};

const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;

// 本文の例（仕様書の例と同じ入力）
const rentExample = calcRent({ rent: 80_000, fee: 0, prorateFee: true, event: 'move-in', date: { year: 2026, month: 12, day: 10 } })!;
const salaryExample = calcSalary({
  salary: 300_000,
  closing: 'end',
  event: 'join',
  date: { year: 2027, month: 1, day: 12 },
  rule: DEFAULT_HOLIDAY_RULE,
  annualHolidays: DEFAULT_ANNUAL_HOLIDAYS,
})!;
const rentBy = (id: string) => rentExample.rows.find((r) => r.id === id)!.amount;
const salaryBy = (id: string) => salaryExample.rows.find((r) => r.id === id)!.amount;

const faq = [
  {
    q: '家賃の日割りは法律で決まっていますか？',
    a: '入居・退去のときの家賃をどう日割りするかは、賃貸借契約で決まります。法律に一律の決まりはありません。民法89条2項には、果実（家賃も含みます）を日割りで分ける規定がありますが、これは物件の売買などで家賃を受け取る人が途中で替わったときの分け方の規定で、入居・退去する借り手の家賃の計算方法を決めたものではありません。日割りするかどうか、どの日数で割るかは、まず賃貸借契約書の「賃料の支払」「日割り」の条を見てください。',
  },
  {
    q: '入居日・退去日は数えますか？',
    a: 'ふつうは両方とも数えます（入居は入居日から月末まで、退去は1日から退去日まで）。このツールも両端を数え、結果に「◯日分（12/10〜12/31）」と書きます。なお退去日は、契約書で「解約通知から30日後」などと決まっていることが多いので、退去日そのものも契約書で確かめてください。',
  },
  {
    q: '給料の日割りに決まりはありますか？',
    a: '労働基準法に、入社・退職した月の給与を日割りする計算方法の定めはありません。働かなかった日の賃金は払わなくてよいという考え方（ノーワーク・ノーペイ）があり、どう日割りするかは就業規則・賃金規程で決めます。暦日で割るか、所定労働日で割るか、年間の月平均で割るかで、同じ入社日でも金額が数万円ちがうことがあります。規程に定めが無ければ会社に確認してください。',
  },
  {
    q: '月の途中で退職したら、社会保険料も日割りになりますか？',
    a: 'なりません。健康保険・厚生年金の保険料は月単位で、資格を失った月（資格喪失日＝退職日の翌日、の属する月）の分は、前の月から加入していた人ならかかりません。月末に退職すると資格喪失日が翌月1日になるので、退職した月の分まで会社の保険でかかります。ただし、月末より前に辞めれば得、という意味ではありません。退職した月も、次の保険（国民健康保険と国民年金・健康保険の任意継続・家族の扶養など）のどれかに入るので、その月の保険料は入り先のほうでかかることが多いです（国民年金・国民健康保険は資格を得た月から1か月分。任意継続は会社負担が無くなります。扶養に入れれば本人の負担はありません）。どれが安いかは人によるので、退職後の健康保険の比較で確かめてください。退職日は仕事の引き継ぎ・賞与・退職金・失業給付の条件などで決まるもので、保険料だけで決めるものではありません。',
  },
  {
    q: '月の途中で入社したら、その月の社会保険料はどうなりますか？',
    a: '資格を取った月から1か月分かかります（日割りしません）。1日入社でも31日入社でも同じです。例外として、同じ月に入社して退職した（資格の取得と喪失が同じ月＝同月得喪）ときは、その月の分が1か月分かかります。厚生年金は、その月のうちに国民年金（第2号被保険者を除く）や別の厚生年金に入ると、さきの会社の厚生年金保険料は還付される扱いがあります（手続きは日本年金機構と会社が行います）。健康保険料は還付されません。',
  },
  {
    q: '住民税は日割りになりますか？',
    a: 'なりません。給与から天引きする特別徴収は、年税額を6月から翌年5月までの12回に分けた月単位で、退職した月の分も日割りしません。年の途中で退職したときの残り（翌月以降の分）は、退職した時期で扱いが変わります（地方税法321条の5第2項）。1月1日〜4月30日の退職では、残りを最後の給与・退職手当から原則として一括で引きます（本人の申し出は要りません。給与・退職手当の額が残りの税額より少ないときを除きます）。6月1日〜12月31日の退職では、本人が申し出れば一括で引き、申し出なければ普通徴収（市区町村から届く納付書で自分で納める形）に切り替わります。5月の退職は残りが5月分だけなので、ふつうは最後の給与で引かれて終わります。どの時期でも、転職先がすぐ決まっていれば、転職先の給与から引き続き天引きしてもらえることがあります。',
  },
  {
    q: '欠勤控除と減給の制裁は同じですか？',
    a: '違います。働かなかった分を引く欠勤控除は制裁ではありません。遅刻・欠勤の罰として、働かなかった分を超えて引くのは減給の制裁で、労働基準法91条の上限（1回の額は平均賃金の1日分の半額まで、総額は1賃金支払期の賃金総額の10分の1まで）がかかります。',
  },
  {
    q: '1円未満はどうしますか？',
    a: '契約・規程で決まります。決まっていなければ、このツールは切り捨てを既定にしています（四捨五入・切り上げに切り替えられます）。割り算は「月額 × 日数」を先に掛けてから最後に1回だけ行い、途中で丸めません。',
  },
];

const trail = breadcrumbFor('hiwari-keisan');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: '日割り計算（家賃・給与・月額料金）',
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

/** 早見表の年（2026〜2027年。祝日の表がある年だけ） */
const TABLE_YEARS = [2026, 2027].filter((y) => y <= HOLIDAY_LAST_YEAR);

function MonthTable({ year }: { year: number }) {
  const rows = monthSummaries(year);
  if (!rows) return null;
  return (
    <table>
      <caption style={{ captionSide: 'top', textAlign: 'left', padding: '4px 0' }}>
        {year}年の各月の暦日数と所定労働日数（土日祝休み）
      </caption>
      <thead>
        <tr>
          <th scope="col">月</th>
          <th scope="col" style={{ textAlign: 'right' }}>
            暦日数
          </th>
          <th scope="col" style={{ textAlign: 'right' }}>
            所定労働日数
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.month}>
            <th scope="row">{r.month}月</th>
            <td style={{ textAlign: 'right' }}>{r.days}日</td>
            <td style={{ textAlign: 'right' }}>{r.workDays}日</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const EGOV = (lawId: string) => `https://elaws.e-gov.go.jp/document?lawid=${lawId}`;
const ext = { target: '_blank', rel: 'nofollow noopener noreferrer' } as const;

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>日割り計算（家賃・給与・月額料金）</h1>
      <p className="lead">
        月額と日付を入れると、<strong>その月の日数・30日・365日・所定労働日</strong>
        で割った日割り額を並べて出します。どの方式かは契約書・就業規則で決まるので、1つに決めずに比べられるようにしています。入力はどこにも送りません。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>家賃の日割り：3つの方式</h2>
      <p>
        家賃の日割りでよく使われるのは、<strong>その月の日数で割る</strong>・<strong>30日で割る</strong>・
        <strong>1年（365日）で割る</strong>の3つです。たとえば月8万円の部屋に12月10日に入居すると、12/10〜12/31 の22日分で、
        その月の日数割は {yen(rentBy('month-days'))}、30日割は {yen(rentBy('30-days'))}、365日割は {yen(rentBy('year-days'))}
        （最大 {yen(rentExample.spread)} の差）です。31日の月は30日割が高く、28日の2月は30日割が安くなります。
      </p>
      <p>
        どれを使うかは賃貸借契約書の「賃料の支払」「日割り」の条で決まります。入居が月の後半なら、翌月分の家賃も一緒に前払いする慣習があるので、上の計算機では「翌月分も払う」を選ぶと初回に払う家賃の合計も出ます。
      </p>

      <h2>給与の日割り：暦日割と所定労働日割</h2>
      <p>
        入社・退職した月の給与は、<strong>暦日割</strong>（在籍した暦日 ÷ その期間の暦日数）と
        <strong>所定労働日割</strong>（在籍中の所定労働日 ÷ その期間の所定労働日数）で大きく変わります。
        月給30万円・末締め・2027年1月12日入社・土日祝休みなら、所定労働日割は {yen(salaryBy('work-days'))}（
        {salaryExample.periodWorkDays}日中{salaryExample.employedWorkDays}日）、暦日割は {yen(salaryBy('calendar'))}（
        {salaryExample.periodDays}日中{salaryExample.employedDays}日）です。1月は元日と成人の日の祝日があり、入社前の日に休みが多いぶん、所定労働日割のほうが高くなります。
      </p>
      <p>
        もう1つ、<strong>年間の月平均の所定労働日数</strong>（(365 − 年間休日数) ÷ 12）で割る方式もあります。残業代の時間単価と同じ考え方で、月によって分母が変わりません。欠勤控除はこの方式か所定労働日割を使うことが多く、暦日割は普通使いません。
      </p>
      <div className="note">
        所定労働日の祝日は、内閣府の公表にもとづく{HOLIDAY_LAST_YEAR}年12月31日までの祝日の表で数えます。計算期間に表の無い年が1日でも入るときは（締め日25日で年をまたぐ期間など）、概算せずに祝日を数える方式を出しません。
      </div>

      <h2>月額料金の日割り</h2>
      <p>
        サブスク・保険・駐車場などの月額料金は、その月の日数か30日で割るのが一般的です。ただし
        <strong>月の途中でも日割りしない（1か月分かかる）サービスも多く</strong>
        、利用規約しだいです。年払いの解約返金の目安は「年額 × 日数 ÷ 365」で出せます。
      </p>

      <h2>早見表：各月の暦日数と所定労働日数</h2>
      <p>土日と国民の祝日（振替休日・国民の休日を含む）を休みにしたときの日数です。年末年始（12/29〜1/3）の会社の休みは含みません。</p>
      {TABLE_YEARS.map((y) => (
        <MonthTable key={y} year={y} />
      ))}

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}
      <p>
        退職した月からの保険料は<a href="/tools/taishokugo-kenko-hoken/">退職後の健康保険 比較</a>、天引き後の手取りは
        <a href="/tools/tedori-keisan/">手取り計算</a>で確かめられます。
      </p>

      <AdUnit position="below-faq" />

      <RelatedTools current={SLUG} />

      <ToolMeta slug={SLUG} ymyl>
        法令は e-Gov 法令検索の
        <a href={EGOV('129AC0000000089')} {...ext}>民法</a>（89条2項）・
        <a href={EGOV('322AC0000000049')} {...ext}>労働基準法</a>（24条・91条）・
        <a href={EGOV('211AC0000000070')} {...ext}>健康保険法</a>（36条・156条3項）・
        <a href={EGOV('329AC0000000115')} {...ext}>厚生年金保険法</a>（14条・19条・81条2項）・
        <a href={EGOV('325AC0000000226')} {...ext}>地方税法</a>（321条の5）、同月得喪の扱いは日本年金機構「
        <a href="https://www.nenkin.go.jp/section/faq/kounen/hihokensha/20140902-01.html" {...ext}>
          月の途中で入社したときや、退職したときは、厚生年金保険の保険料はどのようになりますか。
        </a>
        」、祝日は
        <a href="https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html" {...ext}>内閣府「国民の祝日について」</a>
        （{formatJa(parseDate(HOLIDAY_UPDATED_AT) as DateParts)}時点で確認）にもとづいています。日割りの方式は契約・就業規則で決まるため、このページは特定の方式を正しいとは判断しません。
      </ToolMeta>
    </>
  );
}
