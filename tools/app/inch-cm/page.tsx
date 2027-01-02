import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import { lookupRows, maxInchFor, ppi, roundTo, screenSize, VIEWING_DISTANCE_H } from '@/lib/inch-cm';
import Calculator from './Calculator';

// 仕様: docs/features/inch-cm-henkan.md
// 本文の数値は lib から作る（手で書かない）

const s55 = screenSize(55, '16:9')!;
const s27w = screenSize(27, '21:9')!;
const s27 = screenSize(27, '16:9')!;
const fit120 = maxInchFor(120, undefined, '16:9', 1)!;
const ppi27 = roundTo(ppi(27, 2560, 1440)!, 1);
const cm = (x: number) => roundTo(x, 1);
const rows = lookupRows('16:9');

const title = 'インチ cm 変換｜テレビ・モニターの横幅と高さ（16:9・21:9）、置ける最大サイズも';
const description = `1インチ＝2.54cm。インチとcm・mm・フィートを相互に変換し、テレビ・モニターの「○型」と縦横比（16:9・21:9・16:10・3:2・4:3）から画面の横幅・高さ・面積を出します。55型（16:9）は横${cm(s55.widthCm)}cm・高さ${cm(s55.heightCm)}cm。置き場所の幅から収まる最大の型の逆引き、2画面の比較、画素密度（ppi）、24〜85型の早見表つき。`;

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/inch-cm/` },
  robots: robotsFor('inch-cm'),
};

const faq = [
  {
    q: '1インチは何cmですか？',
    a: '1インチはちょうど2.54cm（25.4mm）です。1959年にアメリカ・イギリスなど6か国が結んだ国際ヤード・ポンド協定で、1フィート＝0.3048mちょうどと定められ、その12分の1の1インチが25.4mmちょうどになりました。近似値ではなく定義なので、10インチは25.4cm、100cmは約39.37インチです。',
  },
  {
    q: 'テレビの「型」と「インチ」は同じですか？',
    a: '同じ数です。テレビの「○型」（V型）は、画面の見える部分の対角線の長さをインチで表したものです。日本の計量法では、インチは法定計量単位ではないため取引や証明に使えず（計量法第8条）、カタログや売り場では「インチ」の代わりに「型」と書かれます。このツールでも「型」と「インチ」を同じ数として計算しています。',
  },
  {
    q: '55型のテレビの横幅は何cmですか？',
    a: `縦横比16:9の55型なら、画面の横幅は約${cm(s55.widthCm)}cm、高さは約${cm(s55.heightCm)}cmです（対角139.7cm）。これは画面の見える部分の寸法で、ふちやスタンドを含む外形は数cm大きくなります。置き台の幅は、製品の仕様表にある外形寸法（スタンドを含む幅と奥行き）で確かめてください。`,
  },
  {
    q: '同じ27インチでも21:9と16:9で大きさが違うのはなぜですか？',
    a: `型（インチ）は対角線の長さなので、対角が同じでも横長になるほど高さが縮み、面積は小さくなります。27インチの16:9は横${cm(s27.widthCm)}×高さ${cm(s27.heightCm)}cm、21:9は横${cm(s27w.widthCm)}×高さ${cm(s27w.heightCm)}cmで、21:9の面積は16:9の約${roundTo(s27w.areaCm2 / s27.areaCm2, 2)}倍です。21:9のモニターは16:9より大きい型で比べるのが目安で、計算機の「2つ目の画面と比べる」で確かめられます。`,
  },
  {
    q: '自転車のタイヤやジーンズのインチは何cmですか？',
    a: 'どちらも1インチ＝2.54cmで換算できますが、測っている場所が違います。自転車の「26インチ」などはタイヤの呼び寸法で、実際の外径とは少しずれます（26インチは約66cmですが、実物はタイヤの太さで前後します）。ジーンズの「W30」などはウエストの周りの長さで、30インチは76.2cmです。換算だけなら計算機の「長さ」タブで出せます。',
  },
];

const trail = breadcrumbFor('inch-cm');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: 'インチ・cm 変換（テレビ・モニターの縦横サイズ）',
      url: `${SITE_URL}/inch-cm/`,
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      dateModified: toolUpdatedAt('inch-cm'),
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

      <h1>インチ・cm 変換（テレビ・モニターの縦横サイズ）</h1>
      <p className="lead">
        <strong>1インチ＝2.54cm（25.4mmちょうど）</strong>
        です。インチとcm・mm・フィートの変換のほか、テレビ・モニターの「○型」と縦横比から画面の横幅・高さを出し、置き場所の幅から収まる最大の型も逆引きできます。
        <a href="#hayamihyo">24〜85型の早見表</a>も下に置いています。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>インチとcmの換算式</h2>
      <p>
        1インチ＝2.54cmなので、<strong>cm＝インチ×2.54</strong>、<strong>インチ＝cm÷2.54</strong>
        です。1フィートは12インチで30.48cm。たとえば10インチは25.4cm、30インチは76.2cm、100cmは約39.37インチです。
      </p>

      <h2>テレビ・モニターの横幅と高さの求め方</h2>
      <p>
        「型（インチ）」は画面の対角線の長さです。縦横比が a:b、対角が d のとき、
        <strong>横＝d×a÷√(a²＋b²)</strong>、<strong>縦＝d×b÷√(a²＋b²)</strong>
        で求められます。16:9 なら √(16²＋9²)＝√337≒18.36 なので、横は対角の約0.872倍、縦は約0.490倍です。55型（対角139.7cm）なら横
        {cm(s55.widthCm)}cm・縦{cm(s55.heightCm)}cmになります。
      </p>
      <p>
        画素密度（ppi）は、<strong>√(横の画素数²＋縦の画素数²)÷対角インチ</strong>
        で出します。27インチのWQHD（2560×1440）なら約{ppi27}ppiです。
      </p>

      <h2 id="hayamihyo">テレビ・モニターのサイズ早見表（16:9）</h2>
      <p>
        16:9 の画面の、見える部分の横幅と高さです（小数1桁に四捨五入）。視聴距離は画面の高さの{VIEWING_DISTANCE_H.fhd}
        倍（フルHD）・{VIEWING_DISTANCE_H['4k']}倍（4K）の目安です。
      </p>
      <table>
        <thead>
          <tr>
            <th>型</th>
            <th>横幅(cm)</th>
            <th>高さ(cm)</th>
            <th>視聴距離の目安 フルHD / 4K</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.inch}>
              <td>{r.inch}型</td>
              <td>{r.widthCm}</td>
              <td>{r.heightCm}</td>
              <td>
                約{roundTo(r.fhdCm / 100, 1)}m / 約{roundTo(r.uhdCm / 100, 1)}m
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="note">
        型は画面の見える部分の対角です。スタンド・ふちを含む外形は製品の仕様表で確認してください。
      </div>

      <h2>置き場所から選ぶときの考え方</h2>
      <p>
        「置けるか」タブは、置き場所の幅（と高さ）から、ふちを左右・上下に足した画面の外形が収まる最大の型を出します。たとえば幅120cmの台にふち1cmの16:9のテレビなら、外形が収まるのは
        {fit120.maxInch}型までで、よく売られている型では{fit120.maxCommonInch}型が目安です。
      </p>
      <p>
        ただし、これは<strong>画面の外形だけの目安</strong>です。スタンドの脚は画面より外に張り出す製品もあり、奥行きも製品ごとに違います。買う前には必ず製品の仕様表の外形寸法（スタンドを含む幅・高さ・奥行き）で確かめてください。
      </p>

      <h2>視聴距離の目安について</h2>
      <p>
        ITU-R（国際電気通信連合 無線通信部門）の報告 BT.2246 は、1画素が視角1分に見える距離を「画面の高さの何倍か」で示しています。フルHD（1920×1080）は約{VIEWING_DISTANCE_H.fhd}倍、4K（3840×2160）は約{VIEWING_DISTANCE_H['4k']}
        倍です。これより離れると画素の細かさを見分けにくくなる、という目安で、「この距離でなければいけない」というものではありません。部屋の広さと好みで決めてください。
      </p>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current="inch-cm" />

      <ToolMeta slug="inch-cm">
        1インチ＝25.4mmは、1フィート＝0.3048mちょうどとした1959年の定義（
        <a href="https://www.nist.gov/pml/us-surveyfoot" target="_blank" rel="nofollow noopener noreferrer">
          NIST「U.S. Survey Foot」
        </a>
        ）から導いています。インチは法定計量単位ではなく、取引・証明には使えません（
        <a
          href="https://elaws.e-gov.go.jp/document?lawid=404AC0000000051"
          target="_blank"
          rel="nofollow noopener noreferrer"
        >
          計量法 第8条
        </a>
        ）。視聴距離の目安は{' '}
        <a href="https://www.itu.int/pub/R-REP-BT.2246" target="_blank" rel="nofollow noopener noreferrer">
          Report ITU-R BT.2246-9
        </a>{' '}
        の Table 1（Rec. ITU-R BT.1845 の最適視距離）によります。画面の寸法は縦横比と対角からの計算値で、実際の製品の表示領域とは数mm前後することがあります。
      </ToolMeta>
    </>
  );
}
