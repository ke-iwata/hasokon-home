import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, webApplication } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import { EAW_UNICODE_VERSION, MAX_ROWS } from '@/lib/markdown-table';
import Calculator from './Calculator';

// 仕様: docs/features/markdown-table.md

const title = 'Markdown 表 作成・変換 — Excel・CSV から Markdown の表に（逆変換も）';
const description =
  'Excel やスプレッドシートから貼り付けた表・CSV を Markdown のテーブルに。列の寄せ、| のエスケープ、全角文字の幅そろえつき。Markdown の表を CSV／TSV に戻すことも。ブラウザ内で完結。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/markdown-table/` },
  robots: robotsFor('markdown-table'),
};

// Notion に貼ったときの挙動は確かめていないので FAQ に入れない（仕様「出し方」）
const faq = [
  {
    q: 'GitHub・Qiita・Zenn でそのまま表示できますか？',
    a: 'できます。このツールが書き出すのは GitHub Flavored Markdown（GFM）の表の書き方で、GitHub の README・issue・プルリクエスト、Qiita、Zenn はどれもこの書き方の表に対応しています。見出し行のすぐ下に「| --- | --- |」の区切り行を置き、セルの中の | は \\| にしてあるので、貼るだけで表になります。結合セルや複数行の見出しは GFM に無いので作れません。',
  },
  {
    q: '日本語の表で縦線がずれるのはなぜ？',
    a: '等幅フォントでも、漢字・ひらがな・全角カナは半角 2 文字ぶんの幅で表示されるからです。文字数で空白を足すと、日本語の多い列ほど右にはみ出します。このツールの「見た目をそろえる」は、Unicode の East Asian Width で全角を 2、半角を 1 と数えて空白を足すので、VS Code などの等幅のエディタで縦線がそろいます。①・※・× のような「どちらにもなる」文字は 1 と数えます（エディタが全角で描くなら、切り替えで 2 にできます）。',
  },
  {
    q: '見た目をそろえないと表示が変わりますか？',
    a: '変わりません。GitHub などで表示される表は、空白の数に関係なく同じです。そろえるのは Markdown のまま読む人（README をエディタで開く人・差分を見る人）のためです。差分を小さくしたいとき、表が大きいときは「見た目をそろえる」を外すと最小の「| a | b |」の形になります。',
  },
  {
    q: "CSV の先頭に ' が付くのはなぜ？",
    a: "数式インジェクション（CSV Injection）の対策です。= や + や - や @ で始まるセルは、Excel に貼ったり開いたりすると数式として動くことがあります。先頭に ' を付けると Excel は文字として扱います。-5 や 3.14 のような数には付けません。コピー（Excel に貼る前提）では既定でオン、CSV の保存は文字コードごとに CSV ⇔ JSON 変換と同じ既定で、どちらも外せます。",
  },
  {
    q: 'データはどこかに送られますか？',
    a: '送られません。変換はお使いのブラウザの中（JavaScript）だけで行い、貼った表をサーバーに送る処理はこのページにありません。URL にも載せず、保存もしないので、タブを閉じると消えます。',
  },
];

const trail = breadcrumbFor('markdown-table');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    webApplication({ name: 'Markdown の表 作成・変換', slug: 'markdown-table', description }),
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

      <h1>Markdown の表 作成・変換</h1>
      {/* 日本語の文中で改行すると半角スペースが入ってしまうため、1文を1行に収めている */}
      <p className="lead">
        Excel・スプレッドシートからコピーした表や CSV を貼ると、GitHub・Qiita・Zenn でそのまま使える Markdown の表にします。数値の列は右寄せ、セルの中の | や改行もそのまま貼れる形にし、日本語の表は全角＝2 文字ぶんで縦線をそろえます。Markdown の表を CSV・TSV に戻すこともできます。<strong>データはブラウザの外に送りません。</strong>
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>Excel からの貼り付け方</h2>
      <ol>
        <li>Excel・Google スプレッドシート・Numbers で表の範囲を選び、コピーします（Ctrl+C／⌘+C）。</li>
        <li>上の入力欄に貼り付けます。コピーした表はタブ区切りで届くので、区切りは自動で「タブ」になります。CSV ファイルの中身を貼ってもかまいません。</li>
        <li>Markdown の欄の「コピー」を押し、README や issue に貼ります。</li>
      </ol>
      <p>
        Excel のコピーは最後に改行が 1 つ付きますが、空の行にはしません。Alt+Enter で入れたセル内の改行は「&quot;」で囲まれて届くので、行がずれずに 1 つのセルとして読みます。貼れるのは {MAX_ROWS.toLocaleString('ja-JP')} 行・10MB までです。
      </p>

      <h2>列の寄せ（:--- と ---:）</h2>
      <p>Markdown の表は、見出しの下の区切り行に「:」を付けて列の寄せを決めます。</p>
      <table>
        <thead>
          <tr>
            <th>区切り行</th>
            <th>寄せ</th>
            <th>このツールで使う場面</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style={{ textAlign: 'left' }}>
              <code>---</code>
            </td>
            <td style={{ textAlign: 'left' }}>指定なし（ふつうは左）</td>
            <td style={{ textAlign: 'left' }}>文字の列（自動のとき）</td>
          </tr>
          <tr>
            <td style={{ textAlign: 'left' }}>
              <code>:---</code>
            </td>
            <td style={{ textAlign: 'left' }}>左寄せ</td>
            <td style={{ textAlign: 'left' }}>はっきり左にしたいとき</td>
          </tr>
          <tr>
            <td style={{ textAlign: 'left' }}>
              <code>:---:</code>
            </td>
            <td style={{ textAlign: 'left' }}>中央寄せ</td>
            <td style={{ textAlign: 'left' }}>○×・記号の列など</td>
          </tr>
          <tr>
            <td style={{ textAlign: 'left' }}>
              <code>---:</code>
            </td>
            <td style={{ textAlign: 'left' }}>右寄せ</td>
            <td style={{ textAlign: 'left' }}>数値だけの列（自動のとき）</td>
          </tr>
        </tbody>
      </table>
      <p>
        「1,234」「-5」「3.14」「12%」のように半角の数字だけでできた列は、自動で右寄せにします（空のセルは見ません）。全角の数字（１２３）は文字として扱います。列ごとに手で選び直すこともできます。
      </p>

      <h2>セルに | や改行があるとき</h2>
      <ul>
        <li>
          <strong>縦線 |</strong> — そのままだと列の区切りになって表が壊れるので、<code>\|</code> に書き換えます。GitHub などでは | と表示されます。
        </li>
        <li>
          <strong>セル内の改行</strong> — Markdown の表は 1 行が 1 行なので、改行は <code>&lt;br&gt;</code>（表示では改行になる）か半角空白に置き換えます。
        </li>
        <li>
          <strong>&lt; や * など</strong> — 書き換えません。GitHub の上では HTML のタグや強調として表示されることがありますが、書いた人の意図として残します。
        </li>
      </ul>

      <h2>Markdown の表を Excel に戻す</h2>
      <p>
        「Markdown → CSV・TSV」を選んで表を貼ると、区切り行から列の寄せを読み取り、<code>\|</code> を | に、<code>&lt;br&gt;</code> をセル内の改行に戻します。前後に文章があっても、最初の表だけを読みます。
      </p>
      <ul>
        <li>
          <strong>TSV のコピー</strong> — Excel・スプレッドシートのセルを選んで貼り付けると、そのまま列に分かれます。
        </li>
        <li>
          <strong>CSV の保存</strong> — 既定は Excel で文字化けしない UTF-8（BOM付き）。Shift_JIS・BOM なしの UTF-8 も選べます。
        </li>
      </ul>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current="markdown-table" />

      <ToolMeta slug="markdown-table">
        表の書式は{' '}
        <a href="https://github.github.com/gfm/#tables-extension-" target="_blank" rel="nofollow noopener noreferrer">
          GitHub Flavored Markdown Spec「Tables (extension)」
        </a>
        、文字の幅は{' '}
        <a href="https://www.unicode.org/reports/tr11/" target="_blank" rel="nofollow noopener noreferrer">
          Unicode Standard Annex #11「East Asian Width」
        </a>
        （Unicode {EAW_UNICODE_VERSION} の EastAsianWidth.txt）、CSV は{' '}
        <a href="https://www.rfc-editor.org/rfc/rfc4180" target="_blank" rel="nofollow noopener noreferrer">
          RFC 4180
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
