import type { Metadata } from 'next';
import Link from 'next/link';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import { DEFAULT_INPUT, calcJuminzei } from '@/lib/juminzei-keisan';
import Calculator from './Calculator';

const title = '住民税 計算機（令和8年度・令和9年度）— 所得割・均等割の内訳と月々の額';
const description =
  '給与・年金・副業の収入と控除から、住民税の所得割と均等割を決定通知書の欄と同じ内訳で計算。令和8年度と令和9年度を並べて差を出し、6月からの月々の額、所得税0円でも住民税がかかる帯、ふるさと納税・住宅ローン控除・指定都市にも対応します。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/juminzei-keisan/` },
  robots: robotsFor('juminzei-keisan'),
};

const fmtYen = (yen: number) => `${yen.toLocaleString('ja-JP')}円`;

/** FAQ の数字は計算機と同じ関数で出す（本文に額を手で書かない） */
const single = (salary: number) => calcJuminzei({ ...DEFAULT_INPUT, nendo: 'R9', salary, socialInsurance: 0 });
const s103 = single(1_030_000);
const s110 = single(1_100_000);
const s119 = single(1_190_000);
const s150 = single(1_500_000);

const faq = [
  {
    q: '住民税はいつから引かれますか？',
    a: '住民税は前年1〜12月の所得に対して、翌年6月から翌々年5月までの1年間で納めます。会社員なら6月の給与から12回に分けて天引き（特別徴収）され、6月分に端数が寄せられます。2026年の所得にかかる令和9年度の住民税は、2027年6月から引かれます。新社会人の1年目は前年の所得が無いので、2年目の6月から引かれ始めます。',
  },
  {
    q: '退職したら住民税はどうなりますか？',
    a: '1〜5月に退職した場合は、5月までに納める残りの額が最後の給与・退職金からまとめて引かれます（一括徴収）。6〜12月に退職した場合は、本人が申し出れば一括徴収、そうでなければ残りの額を自分で納める普通徴収に切り替わり、市区町村から納税通知書が届きます。転職先で引き続き天引きにしてもらうこともできます。',
  },
  {
    q: 'ふるさと納税は住民税のどこに出ますか？',
    a: '決定通知書の「税額控除額」（寄附金税額控除）に入り、所得割から直接引かれます。基本分（寄附額 − 2,000円の10%）と特例分（所得割の20%が上限）の合計で、ワンストップ特例を使った場合は所得税で戻るはずだった分（申告特例控除）も住民税から引かれます。確定申告をした場合は、その分が所得税の還付になり、住民税の控除は少なくなります。',
  },
  {
    q: '年収103万・110万・119万円だと住民税はいくらですか？',
    a: `令和9年度（2026年の収入）で、扶養する家族がいない給与だけの方なら、給与収入103万円は${fmtYen(s103.annual)}、110万円は${fmtYen(s110.annual)}、119万円は${fmtYen(s119.annual)}です。給与所得控除の最低保障が74万円に上がり、非課税の線（合計所得45万円）と合わせて119万円まで非課税になります。120万円を超えると均等割（標準5,000円）と所得割がかかり、たとえば150万円なら年${fmtYen(s150.annual)}（社会保険料0円の場合）です。`,
  },
  {
    q: '計算結果が通知書の金額と合いません',
    a: '次の場合は合いません。（1）所得割・均等割の税率が標準と違う自治体（市民税の減税をしている市、所得割や均等割に県独自の上乗せがある県など。均等割の上乗せは入力欄で足せます）。（2）ふるさと納税でワンストップ特例を使った（申告特例控除が住民税から引かれる）。（3）年の途中で引っ越した（住民税は1月1日に住んでいた市区町村がその年度の1年分を課税します）。（4）株式や土地の譲渡など分離課税の所得、配当控除がある。通知書の欄の名前を計算結果の各行に添えているので、どの欄が違うかを見比べてください。',
  },
];

const trail = breadcrumbFor('juminzei-keisan');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: '住民税 計算機（令和8年度・令和9年度）',
      url: `${SITE_URL}/juminzei-keisan/`,
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      dateModified: toolUpdatedAt('juminzei-keisan'),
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

const EGOV = (id: string) => `https://laws.e-gov.go.jp/law/${id}`;

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>住民税 計算機（令和8年度・令和9年度）</h1>
      <p className="lead">
        給与・年金・副業の収入と控除から、住民税の所得割と均等割を、6月に届く決定通知書の欄と同じ内訳で計算します。令和8年度（いま払っている分）と令和9年度（2027年6月から）を同じ入力で並べ、月々の額も出します。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>住民税のしくみ</h2>
      <p>
        個人の住民税は、<strong>前年1〜12月の所得</strong>にかかり、<strong>6月から翌年5月</strong>
        までの1年間で納めます。所得に応じてかかる<strong>所得割</strong>（課税標準額の10%。市区町村6%・道府県4%、指定都市は8%・2%）と、定額の
        <strong>均等割</strong>（標準は市区町村3,000円・道府県1,000円。これに国の森林環境税1,000円が一緒に徴収される）の合計です。
      </p>
      <p>
        所得割は「総所得金額 − 所得控除」を1,000円未満切り捨てた課税標準額に税率を掛け、調整控除・住宅ローン控除・寄附金税額控除（ふるさと納税）を引いて、
        <strong>市区町村分と道府県分をそれぞれ100円未満切り捨て</strong>して出します。10%を一度に掛けた額とは最大200円弱ずれます。
      </p>

      <h2>令和9年度に変わること</h2>
      <ul>
        <li>
          給与所得控除の最低保障が65万円から<strong>74万円</strong>に（令和9・10年度は本則69万円に特例5万円を加えた額）。給与収入が190万円未満の方を中心に、給与所得が最大9万円下がります
        </li>
        <li>配偶者・扶養親族の所得要件が58万円から62万円に（給与だけなら年収123万円 → 136万円）</li>
        <li>
          19〜22歳の子が特定扶養の線を超えても、給与197万円まで<strong>特定親族特別控除</strong>（住民税は最大45万円）が段階的に続きます（令和8年度から。令和8年度は188万円まで）
        </li>
        <li>
          一方で<strong>住民税の基礎控除は43万円のまま</strong>です
        </li>
      </ul>

      <h2>所得税は0円なのに住民税がかかる理由</h2>
      <p>
        2026年分の所得税の基礎控除は、合計所得489万円以下なら104万円です。給与所得控除74万円と合わせると、給与だけの方は178万円まで所得税がかかりません。一方、住民税の基礎控除は43万円で、非課税の線も単身なら合計所得45万円（給与119万円）です。このため単身・給与だけなら、
        <strong>給与119万円を超え178万円以下</strong>の帯は「所得税は0円なのに住民税はかかる」ことになります。
      </p>

      <h2>均等割は自治体で違う</h2>
      <p>
        均等割は標準で年5,000円（森林環境税を含む）ですが、多くの府県が森林・水源の保全などのために数百円〜1,200円ほどを上乗せしています（超過課税）。通知書の均等割が5,000円より多ければ、計算機の「均等割の上乗せ」にその差を入れてください。所得割の税率そのものが標準と違う市もあり、その場合は結果が通知書と合いません。
      </p>

      <h2>この計算機で扱わないもの</h2>
      <p>
        株式の譲渡・申告分離課税の配当・土地建物の譲渡・退職所得などの分離課税、配当控除・外国税額控除、自治体ごとの所得割の超過課税、定額減税（令和6年度で終了）は計算に入れていません。
      </p>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current="juminzei-keisan" />

      <p style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>
        関連ツール：<Link href="/juminzei-hikazei/">住民税 非課税 判定</Link>／<Link href="/furusato-nozei/">ふるさと納税 控除上限額</Link>／
        <Link href="/tedori-keisan/">手取り計算機</Link>
      </p>

      <ToolMeta slug="juminzei-keisan" ymyl>
        出典：
        <a href={EGOV('325AC0000000226')} target="_blank" rel="nofollow noopener noreferrer">
          地方税法
        </a>
        （35条・38条・310条・314条の2・314条の3・314条の6・314条の7・321条の5・附則5条の4の2・附則5条の7・295条・附則3条の3）、
        <a href={EGOV('431AC0000000003')} target="_blank" rel="nofollow noopener noreferrer">
          森林環境税及び森林環境譲与税に関する法律
        </a>
        、
        <a href="https://www.city.osaka.lg.jp/zaisei/page/0000678587.html" target="_blank" rel="nofollow noopener noreferrer">
          大阪市「令和9年度から実施される市民税・府民税の税制改正について」
        </a>
        、計算例の照合に
        <a href="https://www.city.minato.tokyo.jp/kazei/keisan.html" target="_blank" rel="nofollow noopener noreferrer">
          港区「特別区民税・都民税の計算」
        </a>
        ・
        <a href="https://www.city.nagano.nagano.jp/n062000/contents/p000368.html" target="_blank" rel="nofollow noopener noreferrer">
          長野市「個人市民税・県民税の計算例」
        </a>
        ・
        <a href="https://www.city.hiroshima.lg.jp/living/zei/1006016/1025578/1025579/1019104.html" target="_blank" rel="nofollow noopener noreferrer">
          広島市「個人市民税・県民税の計算例」
        </a>
        にもとづき作成。
      </ToolMeta>
    </>
  );
}
