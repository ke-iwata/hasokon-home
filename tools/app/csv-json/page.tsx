import type { Metadata } from 'next';
import Link from 'next/link';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, webApplication } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import { MAX_ROWS } from '@/lib/csv-json';
import Calculator from './Calculator';

// 仕様: docs/features/csv-json-henkan.md

const title = 'CSV JSON 変換｜Excelで文字化けしないCSV出力・Shift_JIS対応（送信なし）';
const description =
  'CSV を JSON に、JSON を CSV に変換。Excel で保存した Shift_JIS の CSV やセル内の改行もそのまま読み込み、出力は Excel で文字化けしない BOM 付き UTF-8 か Shift_JIS を選べます。データはブラウザの外に送りません';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/csv-json/` },
  robots: robotsFor('csv-json'),
};

const faq = [
  {
    q: 'Excel で開くと文字化けするのはなぜ？',
    a: 'Excel は、UTF-8 の CSV をダブルクリックで開くとき、ファイルの先頭に BOM（EF BB BF という3バイトの目印）が無いと Shift_JIS として読んでしまいます。BOM の無い UTF-8 で書き出す変換サイトが多いのはこのためです。このツールの既定は「UTF-8（BOM付き・Excel向け）」で、そのまま Excel で開けます。古い業務システムに取り込むなら Shift_JIS も選べます。',
  },
  {
    q: '郵便番号や電話番号の先頭の 0 が消えない？',
    a: 'CSV → JSON では、既定で「すべて文字列」として扱うので 0123456 は "0123456" のまま残ります。「数値・真偽・空を変換」を選んでも、元の書き方に戻せない値（先頭の 0・16 桁を超える数・1.50・1,000 など）は文字列のままにします。JSON → CSV で書き出した CSV を Excel で開いたときに 0 が消えるのは Excel 側の自動変換なので、Excel の「データ」→「テキストまたは CSV から」で列を「文字列」に指定して読み込んでください。',
  },
  {
    q: 'セルの中に改行やカンマがあっても大丈夫？',
    a: '大丈夫です。CSV の決まり（RFC 4180）では、改行・カンマ・" を含むセルは " で囲み、" は "" と2つ重ねて書きます。このツールは読むときも書くときもこの決まりに従うので、Excel で Alt+Enter を押して入れた改行も行がずれません。" が閉じていない行があれば、その行番号を示します。',
  },
  {
    q: '入れ子の JSON はどうなる？',
    a: '{"住所": {"市区町村": "港区"}} のような入れ子は、「住所.市区町村」という列名にドットでつないで平らにします（深さ 3 まで）。それより深いものと配列は、JSON の文字列のままセルに入れます。元から「住所.市区町村」というキーがあってぶつかるときは、後から現れたほうを「住所.市区町村_2」にします。CSV → JSON では、ドット付きの見出しを入れ子に戻さず平らなまま出します。',
  },
  {
    q: "先頭に ' が付くのはなぜ？",
    a: "数式インジェクション（CSV Injection）の対策です。= や + や - や @ で始まるセルは、Excel で開くと数式として実行されることがあり、悪意のあるデータが混ざっていると危険です。先頭に ' を付けると Excel は文字として扱います。-5 や 1.5 のような数には付けません。Excel で開く前提の出力（BOM 付き UTF-8・Shift_JIS）では既定でオン、プログラムに読ませる BOM なし UTF-8 では既定でオフで、どちらも手で切り替えられます。",
  },
  {
    q: 'データはどこかに送られますか？',
    a: '送られません。変換はお使いのブラウザの中（JavaScript）だけで行い、貼った CSV・JSON や選んだファイルをサーバーに送る処理はこのページにありません。保存もしないので、タブを閉じると消えます。確かめたい場合は、ページを開いたあとに通信を切ってから使ってみてください。そのまま動きます。',
  },
];

const trail = breadcrumbFor('csv-json');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    webApplication({ name: 'CSV ⇔ JSON 変換', slug: 'csv-json', description }),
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

      <h1>CSV ⇔ JSON 変換</h1>
      {/* 日本語の文中で改行すると半角スペースが入ってしまうため、1文を1行に収めている */}
      <p className="lead">
        <strong>データはブラウザの外に送りません。</strong>
        Excel で保存した CSV（Shift_JIS・BOM 付き UTF-8・セル内の改行）を貼るかファイルを選ぶと JSON に、JSON を貼ると Excel で文字化けしない CSV にします。区切り文字・見出し行は自動で判定し、壊れた行は行番号で示します。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>使い方</h2>
      <ol>
        <li>「CSV → JSON」か「JSON → CSV」を選びます。開いたときは例が入っているので、そのまま結果が見えます。</li>
        <li>入力欄に貼り付けるか、「ファイルを選ぶ」でファイルを読み込みます（パソコンでは入力欄へのドラッグ＆ドロップでも読めます）。</li>
        <li>結果を「コピー」するか、「.json で保存」「.csv で保存」でファイルにします。</li>
      </ol>

      <h2>CSV → JSON の読み方</h2>
      <ul>
        <li>
          <strong>文字コード</strong> — ファイルは UTF-8 か Shift_JIS かを自動で判別します。先頭に BOM があれば UTF-8 と確定し、BOM は値に混ぜません。判別がずれたときは手で切り替えられます。①・髙 のような機種依存文字や半角カナも読めます。
        </li>
        <li>
          <strong>区切り文字</strong> — カンマ・タブ・セミコロン・縦線のうち、先頭 20 行で列数がそろうものを選びます。" で囲まれたセルの中のカンマは数えません。
        </li>
        <li>
          <strong>見出し</strong> — 1 行目を見出しにしてオブジェクトの配列にします（外すと配列の配列）。見出しが空なら「列3」、重複していれば「氏名_2」のように付け直して知らせます。
        </li>
        <li>
          <strong>値の型</strong> — 既定は「すべて文字列」。「数値・真偽・空を変換」は、<code>String(Number(s)) === s</code> が成り立つ（元の書き方に戻せる）セルだけを数値に、<code>true</code>・<code>false</code> を真偽に、空のセルを <code>null</code> にします。
        </li>
        <li>
          <strong>壊れた行</strong> — 列数が見出しと違う行、" が閉じていない行を行番号つきで最大 20 件まで並べます。
        </li>
      </ul>

      <h2>JSON → CSV の書き出し方</h2>
      <table>
        <thead>
          <tr>
            <th>文字コード</th>
            <th>向いている使い道</th>
            <th>数式対策の既定</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style={{ textAlign: 'left' }}>UTF-8（BOM付き）</td>
            <td style={{ textAlign: 'left' }}>Excel でダブルクリックして開く（既定）</td>
            <td>オン</td>
          </tr>
          <tr>
            <td style={{ textAlign: 'left' }}>UTF-8（BOMなし）</td>
            <td style={{ textAlign: 'left' }}>プログラム・データベースに読ませる</td>
            <td>オフ</td>
          </tr>
          <tr>
            <td style={{ textAlign: 'left' }}>Shift_JIS</td>
            <td style={{ textAlign: 'left' }}>古い業務システムに取り込む</td>
            <td>オン</td>
          </tr>
        </tbody>
      </table>
      <p>
        Shift_JIS で表せない文字（絵文字・一部の異体字）があると、何行目の何文字目かを示して止めます。黙って「?」に置き換えることはしません。改行は CRLF（Excel と RFC 4180 の既定）か LF を選べます。
      </p>
      <p>
        入力はオブジェクトの配列（ふつう）・配列の配列・JSON Lines（1 行に 1 つの JSON）を受け付けます。列はすべてのオブジェクトのキーを最初に現れた順に並べ、キーの無い行は空のセルにします。12345678901234567890 のような大きな整数や 1.50 は、丸めずに書いたとおりに出します。JSON の誤りの表示は <Link href="/json-seikei/">JSON 整形・チェック</Link>と同じです。
      </p>
      <p>
        大きなデータは画面とは別の処理（Web Worker）で変換するので、10MB・{MAX_ROWS.toLocaleString('ja-JP')} 行くらいまでは画面が固まりません。それを超える CSV は先頭 {MAX_ROWS.toLocaleString('ja-JP')} 行だけを変換できます。
      </p>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current="csv-json" />

      <ToolMeta slug="csv-json">
        CSV の書式は{' '}
        <a href="https://www.rfc-editor.org/rfc/rfc4180" target="_blank" rel="nofollow noopener noreferrer">
          RFC 4180「Common Format and MIME Type for Comma-Separated Values (CSV) Files」
        </a>
        、JSON は{' '}
        <a href="https://www.rfc-editor.org/rfc/rfc8259" target="_blank" rel="nofollow noopener noreferrer">
          RFC 8259
        </a>
        、文字コードは{' '}
        <a href="https://encoding.spec.whatwg.org/" target="_blank" rel="nofollow noopener noreferrer">
          WHATWG Encoding Standard
        </a>
        、Excel と BOM の関係は{' '}
        <a
          href="https://support.microsoft.com/en-us/office/opening-csv-utf-8-files-correctly-in-excel-8a935af5-3416-4edd-ba7e-3dfd2bc4a032"
          target="_blank"
          rel="nofollow noopener noreferrer"
        >
          Microsoft サポート「Opening CSV UTF-8 files correctly in Excel」
        </a>
        、数式インジェクションは{' '}
        <a href="https://owasp.org/www-community/attacks/CSV_Injection" target="_blank" rel="nofollow noopener noreferrer">
          OWASP「CSV Injection」
        </a>
        にもとづいて当サイトが実装しました（外部のサービスやライブラリは使っていません）。
      </ToolMeta>
    </>
  );
}
