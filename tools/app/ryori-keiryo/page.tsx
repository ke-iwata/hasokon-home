import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import Calculator from './Calculator';
import { FAQ_BUTTER_TBSP, FLOUR_CUP, OVEN_350, RICE_GO_G, RICE_GO_HIROSHIMA, SOY_CUP, STICK_G, US_CUP_ML, US_CUP_WATER_TBSP } from './tables';
import { PRIMARY_SOURCE, US_LEGAL_CUP_ML } from '@/lib/ryori-keiryo';

// 仕様: docs/features/ryori-keiryo-kansan.md
const title = '料理の計量 換算（大さじ・小さじ・カップ ⇔ グラム）— 食材ごとの目安で相互変換、人数の変更、海外レシピのカップ・°Fも';
const description =
  '食材を選ぶと大さじ・小さじ・カップ・合・mL・gを相互に換算します。「大さじ1と小さじ1と1/2」のような量れる形、4人分→3人分の人数の変更、海外レシピのUSカップ（約237mL）・oz・lb・バター1本・°Fにも対応。重さは国民健康・栄養調査の重量目安表に合わせています。入力は送信しません。';

export const metadata: Metadata = {
  title,
  description,
  keywords: ['大さじ1 何グラム', '小さじ1 何g', '1カップ 何cc', '米1合 何グラム', 'バター 大さじ1 g', '海外レシピ カップ 換算', '計量 換算'],
  alternates: { canonical: `${SITE_URL}/ryori-keiryo/` },
  robots: robotsFor('ryori-keiryo'),
};

const faq = [
  {
    q: '大さじ1は何グラムですか？',
    a: '大さじ1は15mLで、重さは食材によって違います。水・酒・酢は15g、しょうゆ・みりん・みそ・塩（食塩）は18g、砂糖（上白糖）・小麦粉（薄力粉）は9g、油・バターは12g、はちみつは21gが目安です（国立健康・栄養研究所の重量目安表。すりきりで量った値）。',
  },
  {
    q: '1カップは何cc（mL）ですか？',
    a: `日本の計量カップは1カップ＝200mL（200cc）です。米を量る計量カップは1合＝180mLで別物です。海外のレシピの1 cup（US）は約237mL（${US_CUP_ML}mL）で、日本のカップより2割ほど多くなります。`,
  },
  {
    q: '米1合は何グラムですか？',
    a: `1合は180mLで、精白米ならおよそ150gが目安です（広島市の換算表は${RICE_GO_HIROSHIMA}g）。重量目安表には1合の値が無く、200mLのカップで160gとしているので、そこから容量の比で出すと${RICE_GO_G}gになります。この計算機では「合」を選ぶと${RICE_GO_G}gを目安として出します。`,
  },
  {
    q: 'バター大さじ1は何グラムですか？',
    a: `バターは大さじ1で12g、小さじ1で4gが目安です。海外のレシピの「バター1 stick」は4オンス＝${STICK_G}gで、大さじにするとおよそ${FAQ_BUTTER_TBSP}杯分です（重さで量るほうが正確です）。`,
  },
  {
    q: '海外レシピの1カップは何mLですか？',
    a: `米国の1 cup は約237mL（236.6mL）です。栄養成分表示では1 cup＝${US_LEGAL_CUP_ML}mLとする決まりがありますが、料理の計量カップは約237mLです。1 cup の水は日本の大さじで約${US_CUP_WATER_TBSP}杯、オーブンの350°Fは${OVEN_350}℃にあたります。`,
  },
];

const trail = breadcrumbFor('ryori-keiryo');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: '料理の計量 換算（大さじ・小さじ・カップ ⇔ グラム）',
      url: `${SITE_URL}/ryori-keiryo/`,
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      dateModified: toolUpdatedAt('ryori-keiryo'),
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

const ext = { target: '_blank', rel: 'nofollow noopener noreferrer' } as const;

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>料理の計量 換算（大さじ・小さじ・カップ ⇔ グラム）</h1>
      <p className="lead">
        食材を選んで量を入れると、大さじ・小さじ・カップ・mL・g を並べて出します（米は「合」も）。大さじ・小さじは
        「大さじ 1 と 1/2」のレシピの書き方と、家の計量スプーンで量れる「大さじ 1 と 小さじ 1 と 1/2」の形の 2 つで。
        4 人分のレシピを 3 人分にする人数の変更や、海外レシピの cup・oz・lb・バター 1 stick・°F も日本の計量に直せます。入力はどこにも送りません。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>大さじ・小さじ・カップは何 mL か</h2>
      <p>
        日本の計量スプーンは<strong>小さじ 5mL・大さじ 15mL</strong>、計量カップは<strong>1 カップ 200mL</strong>です。
        米を量るカップ（炊飯器に付いてくるもの）は<strong>1 合 180mL</strong>で、料理用の 200mL のカップとは別物です
        （尺貫法の 1 合は約 180.39mL。料理では 180mL で扱います）。
        同じ大さじ 1 でも、しょうゆは 18g、砂糖（上白糖）は 9g、小麦粉は 9g と、食材によって重さが変わります。
        カップ 1 のしょうゆは {SOY_CUP}g、小麦粉は {FLOUR_CUP}g です。
      </p>

      <h2>「すりきり」と粉の量り方</h2>
      <p>
        表の重さは<strong>すりきり</strong>（山盛りにしてから、へらや別のスプーンの柄で平らにならした量）の目安です。
        山盛りにすると、粉や砂糖は 1.5〜2 倍ほどになることがあります。小麦粉・かたくり粉などの粉は、袋から押し込まずにふんわりすくってからすりきります。
        ふるってから量ると軽くなるので、レシピに書かれた重さは<strong>ふるう前</strong>に量るのが一般的です。
        粉・砂糖・米のように詰め方で重さが変わるものは、計算機に「すりきりで量った目安です」と出します。正確さが要るお菓子作りは、はかりで量るのが確実です。
      </p>

      <h2>海外レシピの換算の落とし穴</h2>
      <ul>
        <li>
          <strong>US の 1 cup は約 237mL</strong>（236.6mL）で、日本のカップ（200mL）より 2 割近く多くなります。
          米国の栄養成分表示では 1 cup＝{US_LEGAL_CUP_ML}mL とする決まりがありますが、計量カップの容量ではありません。
        </li>
        <li>英国のパイントは 568mL で、米国のパイント（約 473mL）と違います。</li>
        <li>オーストラリアの大さじ（tablespoon）は 20mL で、日本・米国の大さじ（約 15mL）より大きくなります。</li>
        <li>
          <strong>バター 1 stick は 4 オンス＝{STICK_G}g</strong>です。包装には 1/2 cup・8 tbsp の目盛りが付いていますが、
          計算機は重さで換算しています。
        </li>
        <li>oz（オンス）は重さ（約 28.35g）、fl oz（液量オンス）は容量（約 29.6mL）で、別の単位です。</li>
        <li>オーブンの温度は °F（華氏）で書かれていることが多く、350°F は {OVEN_350}℃ です。日本のオーブンは 5℃ や 10℃ 刻みなので、近い目盛りに合わせます。</li>
      </ul>

      <h2>人数を変えるときの注意</h2>
      <p>
        人数を変えるときは、材料を同じ倍率で掛けるのが基本です。ただし塩・こしょうなどの調味料や、お菓子のベーキングパウダーは、
        単純な比例より<strong>控えめにして味を見ながら足す</strong>ほうが失敗しにくい、というのが目安です。
        鍋の大きさが変わると煮詰まり方も変わるので、水分の量は様子を見て調整してください。
        卵のように分けにくい材料は、近い数に丸めて全体を合わせると作りやすくなります。
      </p>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current="ryori-keiryo" />

      <ToolMeta slug="ryori-keiryo">
        出典：
        <a href={PRIMARY_SOURCE.url} {...ext}>
          {PRIMARY_SOURCE.name}
        </a>
        （{PRIMARY_SOURCE.edition}。計量カップ MC2（200ml）・計量スプーン MS3（5ml）・MS4（15ml）の欄。2026年12月3日に値を確認）／
        広島市「調味料 計量カップ・計量スプーンの重量換算表」（突き合わせと米 1 合の {RICE_GO_HIROSHIMA}g）／
        <a href="https://www.nist.gov/pml/owm/publications/nist-handbooks/handbook-44" {...ext}>
          NIST Handbook 44 Appendix C（米国の単位の定義）
        </a>
        ／
        <a href="https://www.ecfr.gov/current/title-21/chapter-I/subchapter-B/part-101/subpart-A/section-101.9" {...ext}>
          21 CFR 101.9(b)(5)(viii)（栄養表示の cup＝{US_LEGAL_CUP_ML}mL）
        </a>
        。重さはすりきりで量った目安で、食材の銘柄・粒の大きさ・詰め方で変わります。
      </ToolMeta>
    </>
  );
}
