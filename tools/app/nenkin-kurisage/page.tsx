import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import PublicToolLink, { ToolLink } from '@/app/PublicToolLink';
import { BASIC_FULL_AMOUNT } from '@/lib/nenkin-kurisage';
import Calculator from './Calculator';

// title の末尾の問いかけ（得かどうか）は、結論の誘導ではない（文言の検査は本文と FAQ の回答だけを見る。
// tests/nenkin-kurisage.test.ts）
const title = '年金の繰下げ・繰上げ 損益分岐 計算機｜何歳まで生きれば得？75歳まで・加給年金も';
const description =
  '年金を何歳から受け取ると得かを、生年月日と年金額から計算。繰下げは月0.7%（75歳で84%）、繰上げは月0.4%（昭和37年4月1日以前生まれは0.5%）を自動で切り替え、65歳受給に追いつく年齢を月単位で表示。加給年金・在職老齢年金で止まる分は増えないことも反映。登録不要。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/nenkin-kurisage/` },
  robots: robotsFor('nenkin-kurisage'),
};

const faq = [
  {
    q: '繰下げの損益分岐は、なぜ「11年11か月」で一定なのですか？',
    a: '繰り下げた月数を n とすると、待っている間に受け取らなかった額は「n か月分」、増えた月額は「本来の月額 × 0.7% × n」です。取り返すのにかかる月数は n ÷ (0.007 × n) ＝ 142.857…か月で、n が消えるので何か月繰り下げても同じです。月単位では143か月目（受け取り始めてから11年11か月）に65歳から受け取った場合の累計を超えます。70歳開始なら81歳11か月、75歳開始なら86歳11か月です（額面。税・保険料は含みません）。',
  },
  {
    q: '繰下げを待っている間に亡くなったらどうなりますか？',
    a: '繰下げの申出は本人しかできないため、遺族が代わりに繰下げの申出をすることはできません。受け取っていなかった年金は、遺族が未支給年金として請求できますが、増額されない65歳時点の額で計算されます（5年の時効があります）。また、繰下げで増えた分は遺族厚生年金の額にも反映されません。',
  },
  {
    q: '老齢基礎年金だけ繰り下げることはできますか？',
    a: 'できます。繰下げは老齢基礎年金と老齢厚生年金で別々に選べるので、「厚生年金は65歳から受け取り、基礎年金だけ繰り下げる」といった組み合わせも可能です。一方、繰上げは基礎年金と厚生年金を同時に請求する決まりで、片方だけを繰り上げることはできません。本ツールでは「老齢厚生年金も同じ年齢から受け取る」のチェックを外すと、別々に選べます。',
  },
  {
    q: '加給年金はどうなりますか？',
    a: '加給年金は老齢厚生年金に付くので、老齢厚生年金を繰り下げて待っている間は加給年金も受け取れません。繰下げで増額もされません。配偶者が65歳になると加給年金は終わるため、待っている期間が長いほど受け取れない加給年金が増え、損益分岐が遅くなります。老齢基礎年金だけを繰り下げ、老齢厚生年金を65歳から受け取る場合は、加給年金は減りません。',
  },
  {
    q: '働いていて止まっている年金も、繰り下げれば増えますか？',
    a: '増えません。在職老齢年金で支給停止される部分は、繰下げの増額の対象外です。増額のもとになるのは「65歳時点の老齢厚生年金 × 平均支給率（待っている間の各月に支給されたはずの割合の平均）」です。また、受け取り始めた後も働き続けていれば、本来の額の部分は引き続き止まります（繰下げで増えた分は止まりません）。止まるのは老齢厚生年金だけで、老齢基礎年金は止まりません。',
  },
  {
    q: '70歳を過ぎてから「やっぱり65歳から受け取る」に戻せますか？',
    a: '戻せます。繰下げを待っている人が、増額された年金ではなく65歳からの本来の年金をさかのぼって請求することもできます。70歳以後（80歳になる前）に請求した場合は、請求の5年前に繰下げの申出があったとみなして増額された額で、5年分を一括で受け取ります（特例的な繰下げみなし増額。昭和27年4月2日以後生まれの方などが対象）。たとえば72歳で請求すると67歳で申出たとみなされ、16.8%増額されます。',
  },
];

const trail = breadcrumbFor('nenkin-kurisage');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: '年金の繰上げ・繰下げ 損益分岐 計算機',
      url: `${SITE_URL}/nenkin-kurisage/`,
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      dateModified: toolUpdatedAt('nenkin-kurisage'),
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

      <h1>年金の繰上げ・繰下げ 損益分岐 計算機</h1>
      <p className="lead">
        老齢年金を60〜75歳のどこから受け取り始めるかで、月額と「何歳まで受け取ると65歳から受け取るより累計で多くなるか」が変わります。
        生年月日から<strong>繰上げの減額率（月0.4%／0.5%）と繰下げの上限（75歳／70歳）</strong>
        を自動で切り替え、損益分岐の年齢を月単位で出します。入力はどこにも送信・保存しません。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>繰上げ・繰下げの率は生年月日で決まる</h2>
      <table>
        <thead>
          <tr>
            <th>区分</th>
            <th>率</th>
            <th>対象</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style={{ textAlign: 'left' }}>繰下げ（66歳0か月〜）</td>
            <td>1か月あたり +0.7%</td>
            <td style={{ textAlign: 'left' }}>全員。上限は75歳（+84%）。昭和27年4月1日以前生まれは70歳（+42%）</td>
          </tr>
          <tr>
            <td style={{ textAlign: 'left' }}>繰上げ（60歳0か月〜64歳11か月）</td>
            <td>1か月あたり −0.4%</td>
            <td style={{ textAlign: 'left' }}>昭和37年4月2日以後生まれ（最大 −24%）</td>
          </tr>
          <tr>
            <td style={{ textAlign: 'left' }}>〃</td>
            <td>1か月あたり −0.5%</td>
            <td style={{ textAlign: 'left' }}>昭和37年4月1日以前生まれ（最大 −30%）</td>
          </tr>
        </tbody>
      </table>
      <p>
        月数は「65歳に達した月」から数えます。65歳に達するのは<strong>65歳の誕生日の前日</strong>
        なので、1日生まれの方は誕生月の前月が「65歳に達した月」になります。繰下げの申出は
        <strong>66歳になってから</strong>（受給権が発生してから1年を経過した日以後）で、65歳1か月〜65歳11か月から受け取り始めることはできません。
      </p>

      <h2>損益分岐の数え方</h2>
      <p>
        本ツールの損益分岐は、<strong>後から受け取り始める側の累計が、先に受け取り始めた側の累計を「超える」最初の月</strong>
        です。同じ額で並んだだけの月は数えません。年金は請求・申出をした月の翌月分から支給されるので、
        「◯年◯月分」はその月の分の年金のことです。
      </p>
      <ul>
        <li>
          <strong>繰下げ</strong>：何か月繰り下げても、受け取り始めてから<strong>143か月目（11年11か月）</strong>
          に65歳受給を超えます。70歳開始なら81歳11か月、75歳開始なら86歳11か月です
        </li>
        <li>
          <strong>繰上げ</strong>：60歳から月0.4%で繰り上げた場合、65歳から190か月で同じ額に並び、191か月目
          （80歳11か月）に65歳受給のほうが超えます。月0.5%なら76歳9か月です
        </li>
      </ul>
      <p>
        どちらも<strong>額面</strong>の計算です。年金が増えると所得税・住民税・介護保険料・国民健康保険料（後期高齢者医療保険料）も増えることがあり、手取りで比べると損益分岐はもう少し遅くなります。
      </p>

      <h2>繰り下げても増えないもの</h2>
      <ul>
        <li>
          <strong>加給年金</strong>：老齢厚生年金を繰り下げて待っている間は受け取れず、増額もされません。
          配偶者が65歳になると終わるので、待っている間の分はそのまま受け取れなくなります
        </li>
        <li>
          <strong>在職老齢年金で止まる分</strong>：65歳以後も働いて止まっている老齢厚生年金は増額の対象外です。
          受け取り始めた後も働いていれば、本来の額の部分は止まり続けます
        </li>
        <li>
          <strong>振替加算</strong>：老齢基礎年金を繰り下げると、待っている間は受け取れず、増額もされません
        </li>
      </ul>
      <PublicToolLink slug="zaishoku-rorei-nenkin">
        <p>
          働きながら受け取ると年金がいくら止まるかは、
          <ToolLink slug="zaishoku-rorei-nenkin">在職老齢年金 計算機</ToolLink>
          で出せます。その結果は、本ツールの「在職で止まる老齢厚生年金」に持ってこられます。
        </p>
      </PublicToolLink>

      <h2>ねんきん定期便のどの数字を入れるか</h2>
      <p>
        50歳以上の方のねんきん定期便には、いまの働き方を60歳まで続けた場合の<strong>65歳時点の見込額</strong>
        が「老齢基礎年金」「老齢厚生年金」に分けて書かれています。その2つを入れてください。加給年金は含めません。
        老齢基礎年金の満額の目安は{BASIC_FULL_AMOUNT.fiscalYear}で年 {BASIC_FULL_AMOUNT.yearly.toLocaleString('ja-JP')}円
        （月 {BASIC_FULL_AMOUNT.monthly.toLocaleString('ja-JP')}円。昭和31年4月2日以後生まれ）です。
        年金額は毎年4月に改定されるので、繰下げの増額はその時点の額にかかります。
      </p>

      <div className="note">
        本ツールは計算結果と制度の説明だけを出し、何歳から受け取るかの判断はしません。
        何歳まで受け取るかは健康・家計・ほかの収入によって人それぞれです。実際の見込額は
        ねんきんネット・年金事務所・ねんきんダイヤルでご確認ください。
      </div>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current="nenkin-kurisage" />

      <ToolMeta slug="nenkin-kurisage" ymyl>
        出典：
        <a
          href="https://www.nenkin.go.jp/service/jukyu/seido/roureinenkin/kuriage-kurisage/20140421-02.html"
          target="_blank"
          rel="nofollow noopener noreferrer"
        >
          日本年金機構「年金の繰下げ受給」
        </a>
        ／
        <a
          href="https://www.nenkin.go.jp/service/jukyu/seido/roureinenkin/kuriage-kurisage/20140421-01.html"
          target="_blank"
          rel="nofollow noopener noreferrer"
        >
          日本年金機構「年金の繰上げ受給」
        </a>
        （2026年12月3日確認）にもとづき作成。根拠は国民年金法28条・附則9条の2、厚生年金保険法44条の3・附則7条の3。
        満額の目安は{BASIC_FULL_AMOUNT.fiscalYear}の額で、毎年4月に改定されます。
      </ToolMeta>
    </>
  );
}
