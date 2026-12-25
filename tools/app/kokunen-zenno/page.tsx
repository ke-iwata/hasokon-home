import type { Metadata } from 'next';
import Link from 'next/link';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import { FUKA_PREMIUM, MONTHLY_PREMIUM, reiwaFiscalYear } from '@/lib/kokunen-ikuji-menjo';
import { DATA_CHECKED_AT, HAYAWARI_DISCOUNT } from '@/lib/kokunen-zenno';
import Calculator from './Calculator';
import { PUBLISHED_ROWS, PUBLISHED_FY } from './tables';

const title =
  '国民年金保険料の前納 計算機｜2年前納・1年前納・6か月前納・早割はいくら得か、申込期限と社会保険料控除の入れ方';
const description =
  '国民年金保険料を毎月払い・早割・6か月／1年／2年前納で払ったときの合計と割引額を、口座振替・現金・クレジット別に比較。途中の月からの開始、就職・60歳到達での還付の見込み、2年前納の社会保険料控除を全額その年に入れるか按分するかの税の差まで計算します。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/kokunen-zenno/` },
  robots: robotsFor('kokunen-zenno'),
};

const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;

/** '2026-12-25' → '2026年12月25日' */
const ja = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${y}年${m}月${d}日`;
};

const PREMIUM_FY = PUBLISHED_FY;
const PREMIUM_THIS = MONTHLY_PREMIUM[String(PREMIUM_FY)];
const PREMIUM_NEXT = MONTHLY_PREMIUM[String(PREMIUM_FY + 1)];

const faq = [
  {
    q: '2年前納は途中でやめられますか？',
    a: '前納した後に就職して厚生年金に入る、60歳になるなどで国民年金の資格を失うと、資格を失った月以降の分は還付されます。資格はそのままで「やめたい」だけの場合の扱いや、口座振替の前納を毎月払いに戻す手続きは、年金事務所に確かめてください。',
  },
  {
    q: '付加保険料（月400円）も前納できますか？',
    a: `できます。付加保険料（月${yen(FUKA_PREMIUM)}）も国民年金保険料と一緒に前納でき、同じように割り引かれます。このページの額には付加保険料を含めていません。付加年金の損得（何年で元が取れるか）はこのページでは計算していません。`,
  },
  {
    q: '学生納付特例を受けている期間は前納できますか？',
    a: '学生納付特例・免除・納付猶予が承認されている期間は、保険料を納める義務がないので前納の対象になりません。あとから納める「追納」は、承認された年度から3年度目以降は加算額が付きます。追納は年金事務所で確かめてください。',
  },
  {
    q: 'クレジットカードのポイントと口座振替の割引、どちらが得ですか？',
    a: 'クレジットカードで前納したときの割引額は現金（納付書）と同じで、口座振替より少し小さくなります。このページは口座振替とクレジットの割引の差額だけを出しています。ポイントの率はカードごとに違い変わるので、その差額とポイントを比べてください。',
  },
  {
    q: '確定申告・年末調整で必要な書類は？',
    a: '国民年金保険料を納めると、日本年金機構から「社会保険料（国民年金保険料）控除証明書」が届きます（例年11月上旬、10月以降に初めて納めた人は翌年2月上旬）。2年前納で按分するときも、控除証明書に各年の分の額が書かれています。年末調整では勤務先に、確定申告では申告書に添えて出します。',
  },
];

const trail = breadcrumbFor('kokunen-zenno');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: '国民年金保険料の前納 計算機',
      url: `${SITE_URL}/kokunen-zenno/`,
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      dateModified: toolUpdatedAt('kokunen-zenno'),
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

      <h1>国民年金保険料の前納 計算機</h1>
      <p className="lead">
        国民年金保険料は、まとめて前払い（前納）すると割り引かれます。納め始める月と払い方を選ぶと、
        毎月払い・早割・6か月／1年／2年前納の合計と割引額、申込の期限まで並べて出します。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>{reiwaFiscalYear(PREMIUM_FY)}の前納額（日本年金機構の公表値）</h2>
      <table>
        <thead>
          <tr>
            <th>前納の種類</th>
            <th>口座振替</th>
            <th>現金・クレジット</th>
          </tr>
        </thead>
        <tbody>
          {PUBLISHED_ROWS.map((row) => (
            <tr key={row.label}>
              <td style={{ textAlign: 'left' }}>{row.label}</td>
              <td>
                {yen(row.account)}
                <br />
                <span className="hint">−{yen(row.regular - row.account)}</span>
              </td>
              <td>
                {yen(row.cash)}
                <br />
                <span className="hint">−{yen(row.regular - row.cash)}</span>
              </td>
            </tr>
          ))}
          <tr>
            <td style={{ textAlign: 'left' }}>早割（当月末振替）</td>
            <td>
              {yen(PREMIUM_THIS - HAYAWARI_DISCOUNT)}／月
              <br />
              <span className="hint">−{yen(HAYAWARI_DISCOUNT)}</span>
            </td>
            <td>—</td>
          </tr>
        </tbody>
      </table>
      <p className="hint">
        月額保険料は{reiwaFiscalYear(PREMIUM_FY)}が{yen(PREMIUM_THIS)}
        {PREMIUM_NEXT !== undefined && `、${reiwaFiscalYear(PREMIUM_FY + 1)}が${yen(PREMIUM_NEXT)}`}
        。2年前納の割引額は、2年度分を毎月払いしたときとの差です。
      </p>

      <h2>前納額の決まり方</h2>
      <p>
        前納額は、各月の保険料を<strong>年4%の利率で複利で割り戻した</strong>
        額の合計です（国民年金法93条・同法施行令）。口座振替は期間の最初の月の末日に引き落とされ、本来の納期限（翌月末）より1か月早いぶん、現金・クレジットより少しだけ割引が大きくなります。
        このページは公表値がある期間は公表値を、途中の月からの前納や翌年度分（公表前）はこの式で出した額を表示しています。式は上の表の6つの公表値をすべて円単位で再現します。
      </p>

      <h2>申込の期限</h2>
      <ul>
        <li>
          <strong>口座振替・クレジットの2年前納・1年前納・4月からの6か月前納</strong>
          ：申出書を<strong>2月末まで</strong>に（必着）。間に合わないと、その年度は毎月払い（または10月からの6か月前納）になります
        </li>
        <li>
          <strong>10月からの6か月前納</strong>：申出書を8月末までに
        </li>
        <li>
          <strong>現金（納付書）</strong>
          ：4月始まりの前納の納付書は4月上旬に届き、4月末が期限。任意の月から当年度末・翌年度末までの前納もでき、その納付書は年金事務所で受け取ります
        </li>
      </ul>
      <p className="hint">
        2月末が土日にあたる年の締切日の扱いは、年金事務所で確かめてください。残高不足で前納の振替ができなかったときは毎月払いに戻り、次の前納の振替日まで割引はありません。
      </p>

      <h2>2年前納の社会保険料控除は「全額」か「按分」か選べる</h2>
      <p>
        前納した国民年金保険料は、納めた年に全額を社会保険料控除に入れるのが原則ですが、2年前納のように前納の期間が1年を超えるものは、
        <strong>各年の分に按分して入れる</strong>こともできます（国税庁タックスアンサー No.1130）。
        今年の所得が多く来年以降は少ない（退職した年など）なら全額を今年に、今年の所得が少なく控除を使い切れないなら按分のほうが、税が軽くなりやすくなります。
        上の計算機の「詳しい条件」に課税所得の目安を入れると、所得税（復興特別所得税等2.1%を含む）と住民税の合計で差を出します。
      </p>

      <h2>退職して国民年金に切り替えた人は</h2>
      <p>
        会社を辞めて国民年金に切り替えたら、健康保険も任意継続か国民健康保険かを選びます。
        <Link href="/taishokugo-kenko-hoken/">退職後の健康保険 比較</Link>
        で両方の保険料を出せます。出産・育児の期間の国民年金保険料は免除されることがあります（
        <Link href="/kokunen-ikuji-menjo/">国民年金 産前産後・育児期間の保険料免除 計算機</Link>）。
      </p>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current="kokunen-zenno" />

      <ToolMeta slug="kokunen-zenno" ymyl>
        出典：
        <a
          href="https://www.nenkin.go.jp/service/kokunen/hokenryo/zenno.html"
          target="_blank"
          rel="nofollow noopener noreferrer"
        >
          日本年金機構「国民年金保険料の前納」
        </a>
        ／
        <a
          href="https://www.nenkin.go.jp/service/kokunen/hokenryo/20150313-02.html"
          target="_blank"
          rel="nofollow noopener noreferrer"
        >
          同「国民年金保険料の『2年前納』制度」
        </a>
        ／
        <a
          href="https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1130.htm"
          target="_blank"
          rel="nofollow noopener noreferrer"
        >
          国税庁 No.1130 社会保険料控除
        </a>
        、国民年金法93条・同法施行令にもとづき作成。前納額の表の最終確認日は{ja(DATA_CHECKED_AT)}です。
      </ToolMeta>
    </>
  );
}
