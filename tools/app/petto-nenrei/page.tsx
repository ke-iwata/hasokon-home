import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import { OUT_OF_TABLE_LABEL, dnaHumanAge, humanAge } from '@/lib/petto-nenrei';
import Calculator from './Calculator';
import { CurrentAgeProvider } from './CurrentAge';
import QuickTable from './QuickTable';

const title = '犬・猫の年齢 人間換算｜環境省の表で計算（小型・大型犬・猫）・誕生日から';
const description =
  '犬・猫の年齢が人間の何歳にあたるかを、環境省の換算表で計算。小型・中型犬／大型犬／猫を選んで誕生日を入れるだけ。年の途中・1歳未満も補い、人間換算で還暦などを迎える日も出します。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/petto-nenrei/` },
  robots: robotsFor('petto-nenrei'),
};

const KANKYOSHO_URL = 'https://www.env.go.jp/nature/dobutsu/aigo/2_data/pamph/h2509a/07.pdf';
const KANKYOSHO_INDEX_URL = 'https://www.env.go.jp/nature/dobutsu/aigo/2_data/pamph/h2509a.html';
const WANG_URL = 'https://doi.org/10.1016/j.cels.2020.06.006';

// 本文・FAQの数字は lib から作る（式を直せば文章も追随する）
const small = (a: number) => humanAge('small', a).value;
const large = (a: number) => humanAge('large', a).value;
const dna = (a: number) => Math.round(dnaHumanAge('small', a) ?? 0);

const faq = [
  {
    q: '犬の1歳は人間の何歳ですか？',
    a: `環境省の換算表では、小型・中型犬（と猫）の1歳は人間の${small(1)}歳、大型犬の1歳は人間の${large(1)}歳です。2歳になると小型・中型犬は${small(2)}歳、大型犬は${large(2)}歳まで進みます。生まれてから1〜2年で一気に大人になり、その後はゆっくり年をとる、という形の表です。`,
  },
  {
    q: '大型犬のほうが早く年をとるのはなぜ、表でそうなっているのですか？',
    a: `表の数字の違いとしては、小型・中型犬は2歳以降1年に人間の4歳ずつ、大型犬は1歳以降1年に7歳ずつ進むように書かれています。そのため若いうちは小型・中型犬のほうが上でも、大型犬は4歳（人間${large(4)}歳）で小型・中型犬（人間${small(4)}歳）を追い越し、10歳では${large(10)}歳と${small(10)}歳まで開きます。なぜそうなるのかの理由について、出典の表は説明していません。`,
  },
  {
    q: '「犬の年齢 × 7」は正しいですか？',
    a: `環境省の表と比べると、若いうちは合いません。1歳を×7で換算すると7歳ですが、表では小型・中型犬が${small(1)}歳、大型犬が${large(1)}歳です。2歳でも×7の14歳に対して表は${small(2)}歳と${large(2)}歳です。大型犬は1歳以降1年に7歳ずつ進むので、年をとるほど「×7」との差は一定（5歳）になりますが、小型・中型犬は10歳で×7の70歳に対して表は${small(10)}歳と、逆に×7のほうが上になります。`,
  },
  {
    q: '猫と小型犬が同じなのはなぜですか？',
    a: '出典の環境省の換算表が「小・中型犬、猫」を1つの列にまとめているためです。このツールもその表に従い、猫と小型・中型犬は同じ値を出しています。品種や飼育環境によって違ってくる、というのが表の注記です。',
  },
  {
    q: 'DNAの式と表の違いは何ですか？',
    a: `DNAの式（人間の年齢 ＝ 16 × ln（犬の年齢）＋ 31）は、ラブラドール・レトリーバー104頭のDNAメチル化（年齢とともに変わる目印）を人間と比べた研究（Wang ほか 2020）によるものです。1歳で${dna(1)}歳、2歳で約${dna(2)}歳、10歳で約${dna(10)}歳と、若いうちを表より高く見積もります。1犬種だけの研究なので、このツールでは犬の参考値として小さく出すだけにし、猫には出していません。`,
  },
  {
    q: '1歳未満の子犬・子猫は計算できますか？',
    a: `計算はできますが、${OUT_OF_TABLE_LABEL}の値です。環境省の表は1歳からなので、0か月＝0歳から1歳の値までを直線で補っています（たとえば小型・中型犬、猫の6か月は${humanAge('small', 0.5).value}歳）。1歳までは成長が特に速く、月齢による換算は出典ごとに差が大きいので、目安として見てください。`,
  },
];

const trail = breadcrumbFor('petto-nenrei');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: '犬・猫の年齢 人間換算',
      url: `${SITE_URL}/petto-nenrei/`,
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      dateModified: toolUpdatedAt('petto-nenrei'),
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

      <h1>犬・猫の年齢 人間換算</h1>
      <p className="lead">
        犬・猫の年齢が人間の何歳にあたるかを、環境省の換算表で計算します。小型・中型犬／大型犬／猫を選んで誕生日（分からなければ年齢）を入れるだけ。年の途中・1歳未満も補い、人間換算で還暦などの節目を迎える日も出します。
      </p>

      <CurrentAgeProvider>
        <Calculator buildDate={new Date().toISOString()} />

        <AdUnit position="below-tool" />

        <h2>犬・猫の年齢 早見表（1〜20歳）</h2>
        <p>
          環境省の換算表（1〜17歳）を、上の計算機と同じ式で表にしました。計算機に入れた年齢の行に印が付きます。
        </p>
        <QuickTable />
      </CurrentAgeProvider>

      <h2>表は2本の直線でできている</h2>
      <p>
        環境省の換算表は、17行すべてが次の式と一致します。このツールは表の値を写さず、この式で計算しています。
      </p>
      <ul>
        <li>
          <strong>小・中型犬、猫</strong>：1歳＝15歳、2歳＝24歳、2歳からは 24 ＋ 4 ×（年齢 − 2）
        </li>
        <li>
          <strong>大型犬</strong>：12 ＋ 7 ×（年齢 − 1）
        </li>
      </ul>
      <p>
        年の途中は表の行の間を直線で補います（例：小型犬の3歳6か月は28歳と32歳の中間の{small(3.5)}歳）。誕生日を入れたときは、満年齢に「前の誕生日から何日たったか」を足した小数の年齢で計算します。
        1歳未満と17歳を超える年齢は表にないので、{OUT_OF_TABLE_LABEL}として、0歳＝0からの直線と最後の行の伸び方で延ばしています。
      </p>

      <h2>人間換算で還暦を迎える日</h2>
      <p>
        誕生日を入れると、人間換算で次に迎える節目（成人20歳・還暦60歳・緑寿66歳・古希70歳・喜寿77歳・傘寿80歳・米寿88歳・卒寿90歳・白寿99歳・百寿100歳）の日付を出します。長寿の祝いは満年齢で数えています。
      </p>
      <p>
        たとえば小型犬なら、還暦は2 ＋（60 − 24）÷ 4 ＝ 11歳の誕生日ちょうど。大型犬は1 ＋（60 − 12）÷ 7 ＝ 7と6/7歳なので、7歳の誕生日から8歳の誕生日までの6/7が過ぎた日（人間換算が60歳以上になる最初の日）です。
      </p>

      <h2>7歳ごろからはシニアの年代</h2>
      <p>
        環境省のパンフレットは、犬・猫とも7歳ごろからをシニアの年代としています。体調や暮らし方で気になることがあれば、かかりつけの獣医師に相談してください。
      </p>

      <div className="note">
        換算はあくまで目安です。環境省の表の注記のとおり、品種や飼育環境等によって違ってきます。体の大きさの区分（小型・中型／大型）も表に定義がないので、迷ったら両方の値を見比べてください。
      </div>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current="petto-nenrei" />

      <ToolMeta slug="petto-nenrei">
        換算は
        <a href={KANKYOSHO_URL} target="_blank" rel="nofollow noopener noreferrer">
          環境省 動物愛護管理室「捨てず 増やさず 飼うなら一生」（平成25年9月）7ページ「人間の年齢に換算した犬・猫の年齢の目安」
        </a>
        （
        <a href={KANKYOSHO_INDEX_URL} target="_blank" rel="nofollow noopener noreferrer">
          パンフレットの一覧
        </a>
        ）の表にもとづいています。1歳未満・17歳超は表にないため、{OUT_OF_TABLE_LABEL}です。DNAの式は Wang T, et al. &quot;
        <a href={WANG_URL} target="_blank" rel="nofollow noopener noreferrer">
          Quantitative Translation of Dog-to-Human Aging by Conserved Remodeling of the DNA Methylome
        </a>
        .&quot; <i>Cell Systems</i> 11(2):176–185, 2020 によります。
      </ToolMeta>
    </>
  );
}
