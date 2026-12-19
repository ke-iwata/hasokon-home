import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import PublicToolLink, { ToolLink } from '@/app/PublicToolLink';
import {
  MOCHIIE_NOTE,
  SHOHIZEI_NOTE,
  SOURCES,
  calcRow,
  emptyRow,
  formatYen,
  kaiseiText,
} from '@/lib/kaji-anbun';
import Calculator from './Calculator';

const title = '家事按分 計算機 — 家賃・電気代・通信費を面積・時間で按分（自宅兼事務所）';
const description =
  '費目ごとに面積・時間・日数から事業割合を出し、経費にする額と事業主貸の額を計算。50% 以下でも区分できれば経費にできる（令和4年の通達改正）ことも。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/kaji-anbun/` },
  robots: robotsFor('kaji-anbun'),
};

/** 本文の例（額を手で書かないため lib で出す）。6畳 ÷ 55㎡、家賃 月9万円 */
const EXAMPLE_AREA = calcRow({
  ...emptyRow('家賃'),
  amount: 90_000,
  workArea: 6,
  totalArea: 55,
});
/** 同じ部屋を1日8時間（分母は24時間） */
const EXAMPLE_TIME = calcRow({
  ...emptyRow('電気代'),
  basis: 'menseki-jikan',
  amount: 90_000,
  workArea: 6,
  totalArea: 55,
  workHours: 8,
});
const ex = (r: ReturnType<typeof calcRow>) => (r.kind === 'ok' ? r : null);
const A = ex(EXAMPLE_AREA);
const T = ex(EXAMPLE_TIME);

const faq = [
  {
    q: '白色申告でも家事按分できますか？',
    a: `できます。所得税基本通達 45-2 は、業務に必要な部分が 50% を超えるかで判定し、50% 以下でもその部分を明らかに区分できれば、その部分を必要経費に算入してよいとしています（${kaiseiText()}）。ただし、業務に使った部分を取引の記録などで明らかに区分できることが前提です。面積や時間などの根拠を残しておいてください。`,
  },
  {
    q: '割合はどのくらいが普通ですか？',
    a: '計算で出した割合と、その根拠のメモを残すことが大事です。この計算機は「電気代は30〜50%」のような目安を出しません。根拠のない目安をそのまま使うと、税務調査で説明できない割合になるためです。仕事部屋の面積・仕事に使う時間・稼働日など、自分の使い方から割合を出してください。',
  },
  {
    q: '実家暮らしで家賃を払っていない場合は？',
    a: '自分で払っていない費用は経費になりません。家賃を払っていないなら家賃の按分はできません。自分の名義で払っている電気代や通信費があれば、その分だけを按分します。',
  },
  {
    q: '「面積 × 時間」の分母はなぜ 24 時間なのですか？',
    a: `部屋は1日24時間ずっと住まいとして使っているためです。起きている時間（16時間など）を分母にすると割合が1.5倍に膨らみ、説明のつかない割合になりやすくなります。分母を変える場合は、変えた分母と理由を根拠のメモに残してください（この計算機はメモに「× 8h ÷ 16h」のように分母を書きます）。`,
  },
  {
    q: '経費にしなかった分はどう記帳しますか？',
    a: '事業用の口座やカードから家賃などを払ったなら、事業の分を経費（地代家賃・水道光熱費・通信費など）、私用の分を「事業主貸」として記帳します。年末にまとめて振り替える方法もあります。',
  },
];

const trail = breadcrumbFor('kaji-anbun');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: '家事按分 計算機（家賃・電気代・通信費）',
      url: `${SITE_URL}/kaji-anbun/`,
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      dateModified: toolUpdatedAt('kaji-anbun'),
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

      <h1>家事按分 計算機（家賃・電気代・通信費）</h1>
      <p className="lead">
        自宅兼事務所の家賃・電気代・通信費を、費目ごとに<strong>面積・時間・日数</strong>
        などの基準で按分し、<strong>経費にする額</strong>と<strong>事業主貸に回る額</strong>
        を出します。割合の根拠のメモもまとめてコピーできます。入力はブラウザの中だけで計算し、送信しません。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>家事按分のやり方（3 つの基準）</h2>
      <p>
        家賃や電気代のように、仕事と生活の両方に使う費用（家事関連費）は、仕事に使った割合だけを経費にします。
        割合は、費用の性質に合った基準で決めます。
      </p>
      <ul>
        <li>
          <strong>面積</strong>：家賃など。仕事部屋の面積 ÷ 住まい全体の面積。
          {A && (
            <>
              6畳（不動産表示の1畳＝1.62㎡で9.72㎡）÷ 55㎡ なら {A.percentText}%、家賃 月9万円なら経費は年
              {formatYen(A.expense)}です。
            </>
          )}
        </li>
        <li>
          <strong>時間</strong>：電気代・通信費など。仕事に使う時間 ÷ 使う時間の全体。部屋の電気代なら面積 × 時間で出す方法もあります
          {T && <>（上の部屋を1日8時間使うなら、× 8h ÷ 24h で {T.percentText}%）</>}。
        </li>
        <li>
          <strong>日数・使用量</strong>：月の稼働日 ÷ 月の日数、仕事の走行距離 ÷ 総走行距離など。
        </li>
      </ul>
      <p>
        どの基準でも、<strong>なぜその割合にしたか</strong>を説明できることが大切です。基準は費目ごとに変えてかまいません。
      </p>
      <PublicToolLink slug="tsubo-heibei">
        <p>
          坪・畳・㎡の換算は<ToolLink slug="tsubo-heibei">坪・平米・畳 換算</ToolLink>でもできます。
        </p>
      </PublicToolLink>

      <h2>50% 以下でも経費にできる？（通達 45-2）</h2>
      <p>
        家事関連費のうち経費になるのは、業務に必要な部分を<strong>明らかに区分できる</strong>場合のその部分です（所得税法 45
        条・所得税法施行令 96 条）。所得税基本通達 45-2 は、業務に必要な部分が 50% を超えるかで判定するとしたうえで、
        <strong>50% 以下でも、その部分を明らかに区分できれば必要経費に算入してよい</strong>としています。
        いまの通達は青色申告・白色申告を区別していません（{kaiseiText()}）。
      </p>
      <p>
        「白色申告は 50% を超えないと経費にできない」という説明は、改正前の書き方です。ただし、どちらの申告でも、
        <strong>業務に使った部分を取引の記録などで説明できること</strong>が前提です。
      </p>

      <h2>根拠のメモの残し方</h2>
      <p>
        この計算機は、費目ごとに「6畳（9.72㎡）÷ 55㎡ ＝ 17.7%」のような1行のメモを作ります。
        「コピー」で合計表と一緒に写し、帳簿の摘要や決算のメモに残しておくと、税務調査で割合の理由を聞かれたときに答えられます。
        間取り図・仕事の時間の記録・稼働日の記録なども一緒に保存しておきましょう。
      </p>

      <h2>この計算機で扱わないもの</h2>
      <div className="note">
        <p style={{ margin: 0 }}>{SHOHIZEI_NOTE}</p>
        <p style={{ margin: '8px 0 0' }}>{MOCHIIE_NOTE}</p>
        <p style={{ margin: '8px 0 0' }}>
          給与所得者の特定支出控除は別の制度です。会計ソフトへの取り込み（CSV）は用意していません。コピーした文を使ってください。
        </p>
      </div>

      <PublicToolLink slug="aoiro-shinkoku-kojo">
        <p>
          青色申告にすると控除がいくらになるかは
          <ToolLink slug="aoiro-shinkoku-kojo">青色申告特別控除 判定</ToolLink>で確かめられます。
        </p>
      </PublicToolLink>
      <PublicToolLink slug="kakutei-shinkoku-hantei">
        <p>
          そもそも確定申告が必要かは
          <ToolLink slug="kakutei-shinkoku-hantei">確定申告が必要かの判定</ToolLink>で確かめられます。
        </p>
      </PublicToolLink>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current="kaji-anbun" />

      <ToolMeta slug="kaji-anbun" ymyl>
        出典：
        {SOURCES.map((s, i) => (
          <span key={s.url}>
            {i > 0 && '／'}
            <a href={s.url} target="_blank" rel="nofollow noopener noreferrer">
              {s.label}
            </a>
          </span>
        ))}
        にもとづき作成。この計算機は割合の計算をするもので、その割合が認められるかを判断するものではありません。
      </ToolMeta>
    </>
  );
}
