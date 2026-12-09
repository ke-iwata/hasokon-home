import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, webApplication } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import PublicToolLink, { ToolLink } from '@/app/PublicToolLink';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import { MOJIBAKE_LABELS, explain, restoreMojibake, type MojibakeCharset } from '@/lib/mojibake';
import { encodeShiftJis } from '@/lib/csv-json';
import Calculator from './Calculator';

// 仕様: docs/features/mojibake-fukugen.md

const title = '文字化け 復元｜縺・繧・ã‚ を元の日本語に戻す（送信なし）';
const description =
  '化けた文字を貼るだけで、元の日本語の候補を出します。「縺」「繧」で始まる化け（UTF-8 を Shift_JIS で読んだもの）、「ã‚」の化け、EUC-JP の化けに対応。戻せない化けはその理由も表示します。データはブラウザの外に送りません';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/mojibake/` },
  robots: robotsFor('mojibake'),
};

// 本文の例は TextDecoder で作る（化けた文字を手で書かない）
const enc = new TextEncoder();
const sjisOf = (s: string) => {
  const r = encodeShiftJis(s);
  return r.ok ? r.bytes : new Uint8Array();
};
const EXAMPLES: { original: string; garbled: string; from: MojibakeCharset; via: MojibakeCharset }[] = [
  { original: 'こんにちは', garbled: new TextDecoder('shift_jis').decode(enc.encode('こんにちは')), from: 'utf-8', via: 'shift_jis' },
  { original: 'こんにちは', garbled: new TextDecoder('windows-1252').decode(enc.encode('こんにちは')).replace(/[\u0081\u008d\u008f\u0090\u009d]/g, ''), from: 'utf-8', via: 'windows-1252' },
  { original: 'こんにちは', garbled: new TextDecoder('utf-8').decode(sjisOf('こんにちは')), from: 'shift_jis', via: 'utf-8' },
];
const restorable = (garbled: string) => restoreMojibake(garbled).kind === 'restored';

const faq = [
  {
    q: '「縺」「繧」ばかりの文字化けは何？',
    a: 'UTF-8 で書かれた文章を Shift_JIS として読んだときの化けです。ひらがなの多くは UTF-8 で「E3 81 …」「E3 82 …」のバイトで始まり、これを Shift_JIS で読むと「縺」「繧」になります。カタカナは「繝」になりやすいです。上の入力欄に貼れば、元の日本語に戻します。',
  },
  {
    q: '「�」や「?」になった文字は戻せる？',
    a: 'その文字は戻せません。「�」や「?」は、読めなかったバイトの代わりに置かれた印で、元のバイトはもう残っていないからです。このツールは、ほかの部分を戻して、失われた位置に色を付けます。全部を読みたいときは、元のファイル・メールを、文字コードを指定して開き直してください（化ける前のバイト列は元のファイルに残っています）。',
  },
  {
    q: 'メールが文字化けしたときは？',
    a: 'たいていのメールソフトには、メッセージの表示の「エンコード」や「文字コード」を手で選ぶ設定があります。そこで UTF-8・Shift_JIS・ISO-2022-JP（JIS）を順に試すと、元の文字が読めることが多いです。それでも読めない部分を、ここに貼って戻してください。返信するときは UTF-8 で送るのがいちばん化けにくいです。',
  },
  {
    q: 'Excel で CSV が文字化けするのは？',
    // ツール名は出さない（FAQ は JSON-LD にも入り、公開前の csv-json を PublicToolLink で隠せないため）。
    // 案内はこの FAQ の下に PublicToolLink で出す
    a: 'UTF-8 の CSV を、Excel が Shift_JIS だと思って開いたときに起きます。BOM 付きの UTF-8 で保存し直すか、Shift_JIS で書き出すと化けません。',
  },
  {
    q: 'ZIP を開いたらファイル名が化けた',
    a: 'Windows で作った ZIP のファイル名は Shift_JIS のことが多く、Mac などの展開ソフトが UTF-8 として読むと化けます（逆の向きもあります）。展開ソフトにファイル名の文字コードを選ぶ設定があれば、Shift_JIS を指定して展開し直してください。化けたファイル名をここに貼ると、元の名前の候補がわかります。',
  },
  {
    q: '入力した文字はどこかに送られますか？',
    a: '送りません。変換はすべてこの画面の中（ブラウザ）で行い、入力も結果も保存しません。',
  },
];

const trail = breadcrumbFor('mojibake');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    webApplication({ name: '文字化け 復元', slug: 'mojibake', description }),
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

const codeStyle: React.CSSProperties = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  overflowWrap: 'anywhere',
};

const ext = { target: '_blank', rel: 'nofollow noopener noreferrer' } as const;

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>文字化け 復元</h1>
      <p className="lead">
        <strong>この画面の中だけで戻し、どこにも送りません。</strong>
        「縺」「繧」で始まる化けや「ã‚」の化けを貼ると、どの文字コードで書いたものをどの文字コードで読んでしまったかを総当たりして、元の日本語の候補を出します。戻せない化けは、戻せないとお伝えします。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>使い方</h2>
      <ol>
        <li>化けた文字を入力欄に貼ります。すぐに候補が出ます（最初はサンプルが入っています）。</li>
        <li>1位の候補の上に、なぜ化けたかの1文が出ます。合っていなければ2位・3位の候補も見てください。</li>
        <li>色の付いた「�」は、元の情報が失われた文字です。そこだけは元のファイル・メールを開き直さないと読めません。</li>
        <li>文字コードがわかっているときは「手動で試す」で、元の書き方と読んだ文字コードを選んで1組だけ試せます。</li>
      </ol>

      <h2>文字化けのしくみ</h2>
      <p>
        文字はコンピューターの中ではバイト列です。同じ「こ」でも、UTF-8 では 3 バイト、Shift_JIS・EUC-JP では 2 バイトで、並びが違います。<strong>書いたときと違う文字コードで読むと、バイトの区切り方と対応表がずれて化けます。</strong>化けた文字列を、読んでしまった文字コードでバイト列に書き戻し、元の文字コードで読み直すと元に戻ります。このツールはその組み合わせ（5×4 の 20 通りと、2 回化けたもの）を全部試して、日本語らしいものを並べます。
      </p>
      <table>
        <thead>
          <tr>
            <th>化けた例（元は「こんにちは」）</th>
            <th>なぜ化けたか</th>
          </tr>
        </thead>
        <tbody>
          {EXAMPLES.map((e) => (
            <tr key={e.garbled}>
              <td style={{ textAlign: 'left' }}>
                <code style={codeStyle}>{e.garbled}</code>
              </td>
              <td style={{ textAlign: 'left' }}>
                {explain(e.from, e.via, 1)[0]}
                {!restorable(e.garbled) && <strong>（戻せません）</strong>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>戻せない化け</h2>
      <p>
        {MOJIBAKE_LABELS.shift_jis} の文章を {MOJIBAKE_LABELS['utf-8']} として読むと、読めないバイトがすべて「�」（U+FFFD）に置き換わります。「�」には元のバイトが残っていないので、どんな方法でもその文字は戻せません。メモ帳などで貼り直すと「・」や「?」になっていることもあります。このツールは、無理に候補を並べずに「戻せません」と表示します。
      </p>
      <p>
        化ける前のバイト列は、元のファイルやメールにはそのまま残っています。ファイルなら文字コードを指定して開き直すのが確実です。
      </p>
      <PublicToolLink slug="csv-json">
        <p>
          CSV なら <ToolLink slug="csv-json">CSV ⇔ JSON 変換</ToolLink> が Shift_JIS・UTF-8 を自動で判別して読みます。
        </p>
      </PublicToolLink>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
          {f.q.startsWith('Excel') && (
            <PublicToolLink slug="csv-json">
              <p>
                <ToolLink slug="csv-json">CSV ⇔ JSON 変換</ToolLink> は、どちらの文字コードの CSV も読み、Excel で化けない形で書き出せます。
              </p>
            </PublicToolLink>
          )}
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current="mojibake" />

      <ToolMeta slug="mojibake">
        文字コードの変換は{' '}
        <a href="https://encoding.spec.whatwg.org/" {...ext}>
          WHATWG Encoding Standard
        </a>
        （ブラウザ標準の TextDecoder）にもとづいて当サイトが実装しました。Shift_JIS・EUC-JP・Windows-1252 の書き戻しの表も、TextDecoder で全てのバイト列を読んで作っています（外部のサービスやライブラリは使っていません）。
      </ToolMeta>
    </>
  );
}
