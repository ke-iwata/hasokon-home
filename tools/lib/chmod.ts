/**
 * chmod パーミッション計算のロジック（純関数のみ）。
 *
 * 仕様: docs/features/chmod-permission.md
 *
 * 権限は 12 ビットの整数（0o0000〜0o7777）で持つ。
 * r=4・w=2・x=1 を所有者（u）・グループ（g）・その他（o）の3組、
 * その上に setuid=0o4000・setgid=0o2000・スティッキー=0o1000。
 *
 * 決まりは POSIX の chmod（記号モードの文法）と GNU coreutils の ls / chmod の表示・挙動に合わせた。
 * 料率や法令のような「年ごとに変わる値」は無いので、【データ更新箇所】は無い。
 *
 * **入力値は外に出さない。** この関数群は URL にも GA4 にも何も載せない（画面側の約束）。
 */

export type FileKind = 'file' | 'dir';
/** 警告の出し分けに使う用途。秘密鍵だけ特別に見る */
export type Purpose = 'none' | 'private-key';

export const SETUID = 0o4000;
export const SETGID = 0o2000;
export const STICKY = 0o1000;
export const MAX_MODE = 0o7777;

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/** 3つの組。並びは表示順 */
export const CLASSES = [
  { id: 'u', label: '所有者', shift: 6, special: SETUID, specialLabel: 'setuid' },
  { id: 'g', label: 'グループ', shift: 3, special: SETGID, specialLabel: 'setgid' },
  { id: 'o', label: 'その他', shift: 0, special: STICKY, specialLabel: 'スティッキー' },
] as const;

export const PERMS = [
  { id: 'r', label: '読み', bit: 4 },
  { id: 'w', label: '書き', bit: 2 },
  { id: 'x', label: '実行', bit: 1 },
] as const;

// ---------------------------------------------------------------- 数字

const OCTAL_ERROR = '0〜7の数字で入れてください';
const LENGTH_ERROR = '3桁（755）か4桁（4755）で入れてください';

/**
 * 8進数の文字列を読む。3桁（755）か4桁（4755・0644）。
 * 5桁は先頭が 0 のとき（GNU の `chmod 00755`）だけ受ける。例外は投げない
 */
export function parseOctal(input: string): Result<number> {
  const s = input.trim();
  if (s === '') return { ok: false, error: '数字を入れてください' };
  if (!/^[0-7]+$/.test(s)) return { ok: false, error: OCTAL_ERROR };
  if (s.length < 3 || s.length > 5 || (s.length === 5 && s[0] !== '0')) {
    return { ok: false, error: LENGTH_ERROR };
  }
  return { ok: true, value: parseInt(s, 8) };
}

/** 3桁（特殊ビットが無いとき）か4桁の8進数 */
export function toOctal(mode: number): string {
  const m = mode & MAX_MODE;
  return m > 0o777 ? m.toString(8).padStart(4, '0') : m.toString(8).padStart(3, '0');
}

/** 常に4桁の8進数（0755 など） */
export function toOctal4(mode: number): string {
  return (mode & MAX_MODE).toString(8).padStart(4, '0');
}

// ---------------------------------------------------------------- 記号

/**
 * 9文字の記号（rwxr-xr-x）。特殊ビットは実行の位置に、
 * 実行権ありで s / t、**実行権なしで S / T**（GNU coreutils の ls と同じ）
 */
export function toSymbolic(mode: number): string {
  let out = '';
  for (const c of CLASSES) {
    const bits = (mode >> c.shift) & 7;
    out += bits & 4 ? 'r' : '-';
    out += bits & 2 ? 'w' : '-';
    const x = (bits & 1) !== 0;
    if (mode & c.special) {
      const ch = c.id === 'o' ? 't' : 's';
      out += x ? ch : ch.toUpperCase();
    } else {
      out += x ? 'x' : '-';
    }
  }
  return out;
}

/** `ls -l` の先頭1文字 → 種類 */
const TYPE_CHARS: Record<string, { kind: FileKind; type: SymbolicParse['type'] }> = {
  '-': { kind: 'file', type: 'file' },
  d: { kind: 'dir', type: 'dir' },
  l: { kind: 'file', type: 'symlink' },
  c: { kind: 'file', type: 'special' },
  b: { kind: 'file', type: 'special' },
  p: { kind: 'file', type: 'special' },
  s: { kind: 'file', type: 'special' },
};

export interface SymbolicParse {
  mode: number;
  /** 10文字で入れたときだけ。9文字なら null（種類は変えない） */
  kind: FileKind | null;
  /** 先頭の文字の種類。9文字なら null */
  type: 'file' | 'dir' | 'symlink' | 'special' | null;
  /** 末尾の . + @（SELinux・ACL・拡張属性）を外したか */
  strippedAcl: boolean;
}

/**
 * 記号を読む。9文字（rwxr-xr-x）か `ls -l` の10文字（-rw-r--r--・drwxrwxrwt）。
 * 末尾の `.` `+` `@` は外して読む。例外は投げない
 */
export function parseSymbolic(input: string): Result<SymbolicParse> {
  let s = input.trim();
  // `ls -l` の行をまるごと貼られたときは、先頭の欄だけを見る
  s = s.split(/\s+/)[0] ?? '';
  let strippedAcl = false;
  if (/[.+@]$/.test(s) && (s.length === 10 || s.length === 11)) {
    s = s.slice(0, -1);
    strippedAcl = true;
  }
  if (s === '') return { ok: false, error: 'rwxr-xr-x の形で入れてください' };

  let kind: FileKind | null = null;
  let type: SymbolicParse['type'] = null;
  if (s.length === 10) {
    const t = TYPE_CHARS[s[0]];
    if (!t) return { ok: false, error: `先頭の「${s[0]}」は ls -l の種類の文字ではありません（- d l c b p s のどれか）` };
    kind = t.kind;
    type = t.type;
    s = s.slice(1);
  } else if (s.length !== 9) {
    return { ok: false, error: '9文字（rwxr-xr-x）か、ls -l の10文字（-rwxr-xr-x）で入れてください' };
  }

  let mode = 0;
  for (let i = 0; i < 3; i++) {
    const c = CLASSES[i];
    const [r, w, x] = s.slice(i * 3, i * 3 + 3);
    if (r !== 'r' && r !== '-') return { ok: false, error: `${i * 3 + 1}文字目は r か - です` };
    if (w !== 'w' && w !== '-') return { ok: false, error: `${i * 3 + 2}文字目は w か - です` };
    const sp = c.id === 'o' ? 't' : 's';
    if (x !== 'x' && x !== '-' && x !== sp && x !== sp.toUpperCase()) {
      return { ok: false, error: `${i * 3 + 3}文字目は x・-・${sp}・${sp.toUpperCase()} のどれかです` };
    }
    let bits = 0;
    if (r === 'r') bits |= 4;
    if (w === 'w') bits |= 2;
    if (x === 'x' || x === sp) bits |= 1;
    mode |= bits << c.shift;
    if (x === sp || x === sp.toUpperCase()) mode |= c.special;
  }
  return { ok: true, value: { mode, kind, type, strippedAcl } };
}

// ---------------------------------------------------------------- 記号モード（u+x,go-w）

/** 各組が触るビット（rwx と、その組の特殊ビット） */
const WHO_MASK: Record<'u' | 'g' | 'o', number> = {
  u: 0o700 | SETUID,
  g: 0o070 | SETGID,
  o: 0o007 | STICKY,
};
const ALL_WHO = WHO_MASK.u | WHO_MASK.g | WHO_MASK.o;

export interface ApplyResult {
  mode: number;
  /** 対象を省いた形（+x など）があった。umask を掛けずに a として扱った */
  implicitWho: boolean;
}

/**
 * 記号モード（`u+x,go-w`・`a+X`・`o=g`・`u+r-w`）を、いまの権限に適用する。
 *
 * - 文法は POSIX の chmod：`[ugoa]*([-+=]([rwxXst]*|[ugo]))+` をカンマでつなぐ
 * - 対象を省いた `+x` は POSIX では umask の影響を受けるが、**本ツールは umask を掛けず `a+x` として扱う**
 * - `X` はディレクトリ、またはその時点で誰かの実行権があるファイルのときだけ x を付ける
 *   （GNU coreutils と同じく、同じ式の前の句での変更も含めて見る）
 * - `=` は指定した組の rwx と特殊ビットを置き換える。ただしディレクトリの setuid・setgid は、
 *   その句で `s` を書いていなければ残す（GNU coreutils の挙動）
 */
export function applySymbolic(mode: number, expr: string, kind: FileKind): Result<ApplyResult> {
  const src = expr.replace(/\s+/g, '');
  if (src === '') return { ok: false, error: 'u+x,go-w のように入れてください' };
  let cur = mode & MAX_MODE;
  let implicitWho = false;

  for (const clause of src.split(',')) {
    const m = clause.match(/^([ugoa]*)(.*)$/)!;
    const whoStr = m[1];
    let rest = m[2];
    if (rest === '') return { ok: false, error: `「${clause || '（空）'}」に + - = がありません` };
    let who = 0;
    if (whoStr === '') {
      who = ALL_WHO;
      implicitWho = true;
    } else {
      for (const ch of whoStr) who |= ch === 'a' ? ALL_WHO : WHO_MASK[ch as 'u' | 'g' | 'o'];
    }

    while (rest !== '') {
      const am = rest.match(/^([-+=])([rwxXst]*|[ugo])(?=[-+=]|$)/);
      if (!am) return { ok: false, error: `「${clause}」が読めません（使えるのは r w x X s t、または u g o の写し）` };
      const op = am[1];
      const perms = am[2];
      rest = rest.slice(am[0].length);

      let value = 0;
      let mentionsS = false;
      if (perms === 'u' || perms === 'g' || perms === 'o') {
        const shift = perms === 'u' ? 6 : perms === 'g' ? 3 : 0;
        const bits = (cur >> shift) & 7;
        value = bits * 0o111;
      } else {
        for (const ch of perms) {
          if (ch === 'r') value |= 0o444;
          else if (ch === 'w') value |= 0o222;
          else if (ch === 'x') value |= 0o111;
          else if (ch === 'X') {
            if (kind === 'dir' || (cur & 0o111) !== 0) value |= 0o111;
          } else if (ch === 's') {
            value |= SETUID | SETGID;
            mentionsS = true;
          } else if (ch === 't') value |= STICKY;
        }
      }
      value &= who;

      if (op === '+') cur |= value;
      else if (op === '-') cur &= ~value;
      else {
        let clear = who;
        if (kind === 'dir' && !mentionsS) clear &= ~(SETUID | SETGID);
        cur = (cur & ~clear) | value;
      }
    }
  }
  return { ok: true, value: { mode: cur & MAX_MODE, implicitWho } };
}

// ---------------------------------------------------------------- umask

export interface UmaskResult {
  umask: number;
  file: number;
  dir: number;
}

/** umask から新規ファイル（0o666 & ~umask）・ディレクトリ（0o777 & ~umask）の既定値 */
export function umaskDefaults(input: string): Result<UmaskResult> {
  const s = input.trim();
  if (s === '') return { ok: false, error: '022 のように入れてください' };
  if (!/^[0-7]+$/.test(s)) return { ok: false, error: OCTAL_ERROR };
  if (s.length < 3 || s.length > 4) return { ok: false, error: '3桁（022）か4桁（0022）で入れてください' };
  const umask = parseInt(s, 8) & 0o777;
  return { ok: true, value: { umask, file: 0o666 & ~umask, dir: 0o777 & ~umask } };
}

// ---------------------------------------------------------------- 説明

function joinPerms(labels: string[]): string {
  if (labels.length === 1) return labels[0];
  if (labels.length === 2) return `${labels[0]}と${labels[1]}`;
  return labels.join('・');
}

function permLabels(bits: number): string[] {
  return PERMS.filter((p) => bits & p.bit).map((p) => p.label);
}

/**
 * 日本語の説明。「所有者は読み・書き・実行ができ、グループとその他は読みと実行だけ。」
 * 同じ権限の組はまとめる
 */
export function describe(mode: number, kind: FileKind): string[] {
  const groups: { names: string[]; bits: number }[] = [];
  for (const c of CLASSES) {
    const bits = (mode >> c.shift) & 7;
    const g = groups.find((x) => x.bits === bits);
    if (g) g.names.push(c.label);
    else groups.push({ names: [c.label], bits });
  }

  const lines: string[] = [];
  if (groups.length === 1) {
    const b = groups[0].bits;
    lines.push(b === 0 ? '所有者・グループ・その他の全員が、何もできません。' : `所有者・グループ・その他の全員が、${joinPerms(permLabels(b))}ができます。`);
  } else {
    const first = groups[0].bits;
    const parts = groups.map((g, i) => {
      const who = g.names.join('と');
      if (g.bits === 0) return `${who}は何もできない`;
      const p = joinPerms(permLabels(g.bits));
      if (i > 0 && (g.bits & first) === g.bits) return `${who}は${p}だけ`;
      return `${who}は${p}ができ`;
    });
    let text = parts.join('、');
    if (text.endsWith('ができ')) text += 'る';
    lines.push(`${text}。`);
  }

  if (mode & SETUID) {
    lines.push(kind === 'dir' ? 'ディレクトリの setuid は、Linux では使われません。' : 'setuid：実行すると、実行した人ではなく所有者の権限で動きます。');
  }
  if (mode & SETGID) {
    lines.push(kind === 'dir' ? 'setgid：中に作ったファイル・ディレクトリは、このディレクトリのグループを引き継ぎます。' : 'setgid：実行すると、このファイルのグループの権限で動きます。');
  }
  if (mode & STICKY) {
    lines.push(kind === 'dir' ? 'スティッキー：中のファイルは、その持ち主（とディレクトリの所有者・root）しか消したり名前を変えたりできません。' : 'ファイルのスティッキービットは、いまの Linux では意味を持ちません。');
  }
  return lines;
}

/** ディレクトリのときに出す、r・w・x の意味の違い */
export const DIR_MEANING = '読み＝一覧を見る（ls）、書き＝中にファイルを作る・消す・名前を変える、実行＝中に入る（cd）・中のファイルを開く。ファイルの r・w・x とは意味が違います。';

// ---------------------------------------------------------------- コマンド例

/**
 * 記号での指定（u=rwx,go=rx）。同じ権限の組は go のようにまとめ、全員同じなら a
 */
export function symbolicAssignment(mode: number): string {
  const parts = CLASSES.map((c) => {
    const bits = (mode >> c.shift) & 7;
    let p = '';
    if (bits & 4) p += 'r';
    if (bits & 2) p += 'w';
    if (bits & 1) p += 'x';
    if (mode & c.special) p += c.id === 'o' ? 't' : 's';
    return { id: c.id as string, p };
  });
  const groups: { ids: string; p: string }[] = [];
  for (const x of parts) {
    const g = groups.find((y) => y.p === x.p);
    if (g) g.ids += x.id;
    else groups.push({ ids: x.id, p: x.p });
  }
  if (groups.length === 1) return `a=${groups[0].p}`;
  return groups.map((g) => `${g.ids}=${g.p}`).join(',');
}

export function commandExamples(mode: number, kind: FileKind): { numeric: string; symbolic: string } {
  const target = kind === 'dir' ? 'ディレクトリ名' : 'ファイル名';
  return {
    numeric: `chmod ${toOctal(mode)} ${target}`,
    symbolic: `chmod ${symbolicAssignment(mode)} ${target}`,
  };
}

// ---------------------------------------------------------------- 警告

export type WarningId = 'world-writable-dir' | 'too-open' | 'setuid-file' | 'private-key' | 'dir-numeric-keeps-sgid';

export interface Warning {
  id: WarningId;
  /** 'warn' は警告、'note' はコマンド例の下に出す注記 */
  level: 'warn' | 'note';
  text: string;
}

/** 危ない設定の警告。断定しすぎない文面で */
export function warnings(mode: number, kind: FileKind, purpose: Purpose = 'none'): Warning[] {
  const out: Warning[] = [];
  const perm = mode & 0o777;
  if (kind === 'dir' && (mode & 0o002) && !(mode & STICKY)) {
    out.push({
      id: 'world-writable-dir',
      level: 'warn',
      text: '誰でもこのディレクトリの中のファイルを消したり置き換えたりできます。共有の置き場にするなら、スティッキービットを付けた 1777（/tmp と同じ）を検討してください。',
    });
  }
  if (perm === 0o777 || perm === 0o666) {
    out.push({
      id: 'too-open',
      level: 'warn',
      text: `${toOctal(perm)} は誰でも書き換えられる設定です。「とりあえず 777」はおすすめしません。Web サーバーから書き込みが要るときは、所有者（chown）を合わせたうえで 755・644 から試すのが一般的です。`,
    });
  }
  if (kind === 'file' && (mode & (SETUID | SETGID))) {
    out.push({
      id: 'setuid-file',
      level: 'warn',
      text: 'setuid・setgid の付いたプログラムは、実行した人ではなく所有者（グループ）の権限で動きます。必要なとき以外は付けないでください。なお Linux ではシェルスクリプトの setuid は無視されます。',
    });
  }
  if (purpose === 'private-key' && (mode & 0o077) !== 0) {
    out.push({
      id: 'private-key',
      level: 'warn',
      text: 'グループかその他に権限がある秘密鍵は、OpenSSH が「UNPROTECTED PRIVATE KEY FILE!」で読み込みを拒みます。chmod 600 ~/.ssh/id_ed25519 のように所有者だけにしてください（700・400 なら通ります）。',
    });
  }
  if (kind === 'dir' && !(mode & (SETUID | SETGID))) {
    out.push({
      id: 'dir-numeric-keeps-sgid',
      level: 'note',
      text: 'GNU coreutils の chmod は、数字の指定（chmod 755 dir）ではディレクトリに付いている setuid・setgid を外しません。外すには chmod g-s dir（または5桁の chmod 00755 dir）を使います。',
    });
  }
  return out;
}

// ---------------------------------------------------------------- 早見表

export interface CheatRow {
  mode: number;
  kind: FileKind;
  use: string;
}

/** よくある用途。特定のホスティング会社の推奨値は書かない（会社ごとに違い、古びる） */
export const CHEATSHEET: CheatRow[] = [
  { mode: 0o755, kind: 'dir', use: 'ディレクトリ・実行ファイル・スクリプト' },
  { mode: 0o644, kind: 'file', use: '普通のファイル・HTML・画像' },
  { mode: 0o600, kind: 'file', use: '秘密鍵・.env・パスワードを書いた設定' },
  { mode: 0o700, kind: 'dir', use: '~/.ssh・自分だけのディレクトリ' },
  { mode: 0o640, kind: 'file', use: 'グループだけが読む設定ファイル' },
  { mode: 0o1777, kind: 'dir', use: '/tmp（誰でも置けるが、他人のは消せない）' },
  { mode: 0o2775, kind: 'dir', use: '共有ディレクトリ（中のファイルがグループを引き継ぐ）' },
  { mode: 0o4755, kind: 'file', use: 'passwd のような setuid のプログラム' },
];

// ---------------------------------------------------------------- 計測

/** tool_use の action。入口の種類だけで、入力値は送らない */
export type EntryAction = 'input-octal' | 'input-symbolic' | 'input-ls' | 'input-check' | 'apply-symbolic' | 'input-umask' | 'cheatsheet';
