import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, webApplication } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import { toOctal, toSymbolic, umaskDefaults } from '@/lib/chmod';
import Calculator from './Calculator';

// 仕様: docs/features/chmod-permission.md

const title = 'chmod パーミッション計算｜755・644 の意味を数字・記号・チェックボックスで相互変換';
const description =
  'chmod の 755・644 などの数字と rwxr-xr-x の記号をチェックボックスで相互に変換します。ls -l の表示（-rwsr-xr-x・drwxrwxrwt）を貼れば数字に、u+x,go-w を適用した結果も。setuid・setgid・スティッキービット、umask から新規ファイル・ディレクトリの既定値、777 や SSH の秘密鍵の権限の警告まで。入力はブラウザの外に送りません。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/chmod/` },
  robots: robotsFor('chmod'),
};

// 本文の例は lib から作る（手で書いた記号が計算とずれないように）
const S755 = toSymbolic(0o755);
const S644 = toSymbolic(0o644);
const U022 = umaskDefaults('022');
const U002 = umaskDefaults('002');
const um = (r: typeof U022) => (r.ok ? { file: toOctal(r.value.file), dir: toOctal(r.value.dir) } : { file: '', dir: '' });
const UM022 = um(U022);
const UM002 = um(U002);

const faq = [
  {
    q: '755 と 644 の違いは？',
    a: `755（${S755}）は所有者が読み・書き・実行、グループとその他が読みと実行。ディレクトリや、実行するプログラム・スクリプトに使います。644（${S644}）は所有者が読み・書き、グループとその他が読みだけで、実行権がありません。HTML・画像・設定ファイルなど、実行しない普通のファイルに使います。ディレクトリを 644 にすると中に入れなくなる（cd できない）ので、ディレクトリはふつう 755 です。`,
  },
  {
    q: '777 はなぜ危ないのですか？',
    a: '777 はそのサーバーにログインできる誰でも、Web サーバーなどのプログラムも含めて、書き換えや削除ができる設定です。ほかの利用者や、乗っ取られたプログラムにファイルを差し替えられるおそれがあります。「書き込めない」エラーを 777 で消すより、書き込む側のユーザーに所有者（chown）やグループを合わせ、755・644（グループで書くなら 775・664）にするのが一般的です。',
  },
  {
    q: 'ls -l の s と S の違いは？',
    a: 'どちらも setuid（所有者の位置）か setgid（グループの位置）が付いている印です。小文字の s は実行権もある、大文字の S は実行権が無いことを表します。実行権の無いファイルの setuid は意味がないので、S が見えたら設定の誤りを疑ってください。その他の位置の t と T（スティッキービット）も同じ読み方です。',
  },
  {
    q: '.ssh の権限はどうすればいいですか？',
    a: 'よく使われるのは ~/.ssh ディレクトリが 700、秘密鍵（id_ed25519・id_rsa）が 600、公開鍵（.pub）と known_hosts が 644、authorized_keys が 600 です。OpenSSH は、グループかその他に何かの権限がある秘密鍵を「UNPROTECTED PRIVATE KEY FILE!」と言って読み込みません。所有者だけの 600 か 400 にしてください。',
  },
  {
    q: 'umask 022 と 002 の違いは？',
    a: `umask は新しく作るファイル・ディレクトリから外す権限です。022 ならグループとその他の書き込みを外し、新規ファイルは ${UM022.file}・ディレクトリは ${UM022.dir}。002 はその他の書き込みだけを外すので、ファイル ${UM002.file}・ディレクトリ ${UM002.dir} になり、同じグループの人も書き込めます。共同作業用のグループを使うときに 002 にします。`,
  },
  {
    q: 'chmod 755 をしてもディレクトリの setgid が消えないのはなぜ？',
    a: 'GNU coreutils の chmod は、数字で指定したとき、ディレクトリに付いている setuid・setgid をわざと残します（中に作るファイルのグループの引き継ぎを、うっかり切らないため）。2775 のディレクトリに chmod 755 をしても 2755 のままです。外すには chmod g-s ディレクトリ名、または先頭に 0 を2つ付けた5桁の chmod 00755 ディレクトリ名を使います。',
  },
  {
    q: 'Windows にもパーミッションはありますか？',
    a: 'Windows（NTFS）はこの rwx の仕組みではなく、ユーザーやグループごとに細かく許可を並べる ACL（アクセス制御リスト）で権限を管理します。WSL から Windows 側のドライブ（/mnt/c など）を触るときは、マウントの設定（metadata オプションなど）によって chmod が効いたり効かなかったりします。',
  },
];

const trail = breadcrumbFor('chmod');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    webApplication({ name: 'chmod パーミッション計算（755・644 の意味）', slug: 'chmod', description }),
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
  fontSize: '0.85rem',
};

const th: React.CSSProperties = { textAlign: 'left', padding: '4px 6px' };
const td: React.CSSProperties = { padding: '4px 6px', borderTop: '1px solid var(--border)', verticalAlign: 'top' };

const ext = { target: '_blank', rel: 'nofollow noopener noreferrer' } as const;

const RWX_ROWS = [
  { p: 'r（読み・4）', file: '中身を読む', dir: '中のファイル名の一覧を見る（ls）' },
  { p: 'w（書き・2）', file: '中身を書き換える', dir: '中にファイルを作る・消す・名前を変える' },
  { p: 'x（実行・1）', file: 'プログラムとして実行する', dir: '中に入る（cd）・中のファイルを開く' },
];

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>chmod パーミッション計算（755・644 の意味）</h1>
      {/* 日本語の文中で改行すると半角スペースが入ってしまうため、1文を1行に収めている */}
      <p className="lead">
        755・644 の意味を、<strong>数字・記号（rwxr-xr-x）・チェックボックス</strong>で相互に変換します。<code style={codeStyle}>ls -l</code> の表示を貼れば数字に、<code style={codeStyle}>u+x,go-w</code> を適用した結果や、umask から新規ファイルの既定値も出します。777 や SSH の秘密鍵の危ない権限には警告を出します。入力はどこにも送りません。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>r・w・x の意味（ファイルとディレクトリで違う）</h2>
      <p>
        パーミッションは「所有者（u）」「グループ（g）」「その他（o）」の3組それぞれに、読み（r）・書き（w）・実行（x）を許すかどうかで決まります。同じ r・w・x でも、ファイルとディレクトリでは意味が違います。
      </p>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 'var(--fs-sm)' }}>
          <thead>
            <tr>
              <th style={th}>権限</th>
              <th style={th}>ファイル</th>
              <th style={th}>ディレクトリ</th>
            </tr>
          </thead>
          <tbody>
            {RWX_ROWS.map((r) => (
              <tr key={r.p}>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{r.p}</td>
                <td style={td}>{r.file}</td>
                <td style={td}>{r.dir}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        ディレクトリの中のファイルを消せるかどうかは、<strong>ファイルの権限ではなくディレクトリの w</strong> で決まります。読み取り専用のファイルでも、置いてあるディレクトリに書き込めれば消せます。
      </p>

      <h2>数字の作り方（4＋2＋1）</h2>
      <p>
        r＝4・w＝2・x＝1 として、組ごとに足した数を所有者・グループ・その他の順に並べます。所有者が rwx（4＋2＋1＝7）、グループとその他が r-x（4＋1＝5）なら <code style={codeStyle}>755</code>、記号では <code style={codeStyle}>{S755}</code> です。所有者が rw-（4＋2＝6）、ほかが r--（4）なら <code style={codeStyle}>644</code>（<code style={codeStyle}>{S644}</code>）。各桁は 0〜7 の8通りなので、パーミッションは8進数で書きます。
      </p>

      <h2>特殊ビット（setuid・setgid・スティッキー）</h2>
      <p>
        4桁の数字の先頭は特殊ビットで、setuid＝4・setgid＝2・スティッキー＝1 を足します。<code style={codeStyle}>ls -l</code> では実行の位置に s・t で表れ、実行権が無いときは大文字の S・T になります。
      </p>
      <ul>
        <li><strong>setuid（4000）</strong>：実行すると、実行した人ではなくファイルの所有者の権限で動きます。パスワードを変える <code style={codeStyle}>passwd</code> が {toOctal(0o4755)}（<code style={codeStyle}>{toSymbolic(0o4755)}</code>）の例です。Linux ではシェルスクリプトの setuid は無視されます。</li>
        <li><strong>setgid（2000）</strong>：ディレクトリに付けると、中に作ったファイルがそのディレクトリのグループを引き継ぎます。チームの共有ディレクトリを {toOctal(0o2775)}（<code style={codeStyle}>{toSymbolic(0o2775)}</code>）にするのはこのためです。</li>
        <li><strong>スティッキー（1000）</strong>：ディレクトリに付けると、誰でもファイルを置けても、消したり名前を変えたりできるのは持ち主（とディレクトリの所有者・root）だけになります。<code style={codeStyle}>/tmp</code> の {toOctal(0o1777)}（<code style={codeStyle}>{toSymbolic(0o1777)}</code>）がこれです。</li>
      </ul>

      <h2>umask と新規ファイルの権限</h2>
      <p>
        新しく作るファイルは 666（rw-rw-rw-）、ディレクトリは 777 を出発点に、umask で指定したビットを外した権限になります。よく使われる umask {U022.ok ? toOctal(U022.value.umask) : ''} ならファイル {UM022.file}・ディレクトリ {UM022.dir} です。ファイルの出発点に x が無いので、umask をどう設定しても新規ファイルに実行権は付きません。実行したいときは作ったあとで <code style={codeStyle}>chmod +x</code> します。
      </p>
      <p>
        umask は「引き算」ではなく「ビットを外す」計算です。umask 033 のとき、666 から 033 を引くと 633 ですが、実際には 644 になります（ファイルにもともと x が無いので、外す x も無いため）。
      </p>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <h3>入力した権限は送信されますか？</h3>
      <p>
        送信されません。計算はすべてお使いのブラウザの中で行い、入力を URL にも入れません。人に伝えたいときは、結果のコマンド例をコピーしてください。
      </p>

      <AdUnit position="below-faq" />

      <RelatedTools current="chmod" />

      <ToolMeta slug="chmod">
        記号モードの文法は{' '}
        <a href="https://pubs.opengroup.org/onlinepubs/9799919799/utilities/chmod.html" {...ext}>POSIX（The Open Group Base Specifications）の chmod</a>
        、表示と特殊ビットの扱いは{' '}
        <a href="https://www.gnu.org/software/coreutils/manual/html_node/File-permissions.html" {...ext}>GNU coreutils のマニュアル（File permissions）</a>
        、秘密鍵の権限は{' '}
        <a href="https://man.openbsd.org/ssh.1" {...ext}>OpenSSH の ssh(1)</a>
        にもとづいて当サイトが実装しました（外部のライブラリは使っていません）。
      </ToolMeta>
    </>
  );
}
