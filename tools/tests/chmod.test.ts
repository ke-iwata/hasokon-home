import { describe, expect, it } from 'vitest';
import {
  CHEATSHEET,
  applySymbolic,
  commandExamples,
  describe as describeMode,
  parseOctal,
  parseSymbolic,
  symbolicAssignment,
  toOctal,
  toOctal4,
  toSymbolic,
  umaskDefaults,
  warnings,
  type FileKind,
} from '@/lib/chmod';
import { tools } from '@/lib/registry';

/**
 * chmod パーミッション計算のテスト。
 * 期待値は仕様書（docs/features/chmod-permission.md）の「確かめること」の表で固定する。
 * 実際の fs.chmodSync との往復は、実行環境の umask と FS に依存するのでしない
 */

function octal(s: string): number {
  const r = parseOctal(s);
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

function sym(s: string) {
  const r = parseSymbolic(s);
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

function apply(mode: number, expr: string, kind: FileKind = 'file'): number {
  const r = applySymbolic(mode, expr, kind);
  if (!r.ok) throw new Error(r.error);
  return r.value.mode;
}

const ids = (mode: number, kind: FileKind, purpose: 'none' | 'private-key' = 'none') =>
  warnings(mode, kind, purpose).map((w) => w.id);

describe('数字 → 記号', () => {
  it.each([
    ['755', 'rwxr-xr-x'],
    ['0644', 'rw-r--r--'],
    ['4755', 'rwsr-xr-x'],
    ['1777', 'rwxrwxrwt'],
    ['2775', 'rwxrwsr-x'],
    ['000', '---------'],
    ['7777', 'rwsrwsrwt'],
    ['7000', '--S--S--T'],
  ])('%s → %s', (n, s) => {
    expect(toSymbolic(octal(n))).toBe(s);
  });

  it('5桁は先頭が0のときだけ（chmod 00755）', () => {
    expect(octal('00755')).toBe(0o755);
    expect(parseOctal('77777').ok).toBe(false);
  });

  it.each(['8', '9', '75a', '77777', '', '7', '75', '-755', '7.5'])('「%s」はエラーの文面を返す（例外を投げない）', (s) => {
    const r = parseOctal(s);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.length).toBeGreaterThan(0);
  });

  it('0〜7以外の文字は「0〜7の数字で入れてください」', () => {
    const r = parseOctal('8');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe('0〜7の数字で入れてください');
  });

  it('表示は特殊ビットが無ければ3桁・あれば4桁', () => {
    expect(toOctal(0o644)).toBe('644');
    expect(toOctal(0o4644)).toBe('4644');
    expect(toOctal(0o7)).toBe('007');
    expect(toOctal4(0o644)).toBe('0644');
  });
});

describe('記号・ls -l → 数字', () => {
  it('9文字', () => {
    expect(sym('rwxr-xr-x')).toMatchObject({ mode: 0o755, kind: null, type: null });
    expect(sym('rw-r--r--').mode).toBe(0o644);
  });

  it('-rwSr--r-- は 4644（実行権なしの setuid）', () => {
    expect(sym('-rwSr--r--')).toMatchObject({ mode: 0o4644, kind: 'file', type: 'file' });
  });

  it('drwxrwxrwT は 1776', () => {
    expect(sym('drwxrwxrwT')).toMatchObject({ mode: 0o1776, kind: 'dir' });
  });

  it('drwxrwxrwt は 1777、-rwsr-xr-x は 4755、drwxrwsr-x は 2775', () => {
    expect(sym('drwxrwxrwt').mode).toBe(0o1777);
    expect(sym('-rwsr-xr-x').mode).toBe(0o4755);
    expect(sym('drwxrwsr-x').mode).toBe(0o2775);
    expect(sym('----rwS---').mode).toBe(0o2060);
  });

  it('lrwxrwxrwx は 777（シンボリックリンク）', () => {
    expect(sym('lrwxrwxrwx')).toMatchObject({ mode: 0o777, type: 'symlink', kind: 'file' });
  });

  it('crw-rw-rw- は 666（特殊ファイル。ファイルとして扱う）', () => {
    expect(sym('crw-rw-rw-')).toMatchObject({ mode: 0o666, type: 'special', kind: 'file' });
    for (const c of ['b', 'p', 's']) expect(sym(`${c}rw-------`).type).toBe('special');
  });

  it('末尾の . + @ は外して読む', () => {
    expect(sym('-rw-r--r--.')).toMatchObject({ mode: 0o644, strippedAcl: true });
    expect(sym('drwxr-xr-x+')).toMatchObject({ mode: 0o755, strippedAcl: true, kind: 'dir' });
    expect(sym('-rw-r--r--@').strippedAcl).toBe(true);
    expect(sym('-rw-r--r--').strippedAcl).toBe(false);
  });

  it('ls -l の行をまるごと貼っても先頭の欄を読む', () => {
    expect(sym('drwxr-xr-x  2 user staff 4096 Nov 28 10:00 docs').mode).toBe(0o755);
  });

  it.each(['rwxr-xr', 'xwxr-xr-x', 'rwxr-xr-s', 'qrwxr-xr-x', 'rwtr-xr-x', ''])('「%s」はエラー', (s) => {
    expect(parseSymbolic(s).ok).toBe(false);
  });

  it('全モードで 数字 → 記号 → 数字 が往復する', () => {
    for (let m = 0; m <= 0o7777; m++) {
      expect(sym(toSymbolic(m)).mode).toBe(m);
    }
  });
});

describe('記号モードの適用', () => {
  it('644 に u+x,go-r → 700', () => {
    expect(apply(0o644, 'u+x,go-r')).toBe(0o700);
  });

  it('644（ファイル）に a+X → 644、ディレクトリなら 755', () => {
    expect(apply(0o644, 'a+X', 'file')).toBe(0o644);
    expect(apply(0o644, 'a+X', 'dir')).toBe(0o755);
  });

  it('誰かに実行権があるファイルなら X で全員に x', () => {
    expect(apply(0o744, 'a+X', 'file')).toBe(0o755);
  });

  it('750 に o=g → 755', () => {
    expect(apply(0o750, 'o=g')).toBe(0o755);
  });

  it('755 に o= → 750', () => {
    expect(apply(0o755, 'o=')).toBe(0o750);
  });

  it('644 に u+s → 4644（記号は rwSr--r--）', () => {
    const m = apply(0o644, 'u+s');
    expect(m).toBe(0o4644);
    expect(toSymbolic(m)).toBe('rwSr--r--');
  });

  it('o+s は何も変えない・+t はスティッキー', () => {
    expect(apply(0o755, 'o+s')).toBe(0o755);
    expect(apply(0o777, '+t', 'dir')).toBe(0o1777);
    expect(apply(0o775, 'g+s', 'dir')).toBe(0o2775);
  });

  it('対象を省いた +x は umask を掛けずに a+x（そう印を返す）', () => {
    const r = applySymbolic(0o644, '+x', 'file');
    expect(r).toEqual({ ok: true, value: { mode: 0o755, implicitWho: true } });
    const r2 = applySymbolic(0o644, 'a+x', 'file');
    expect(r2.ok && r2.value.implicitWho).toBe(false);
  });

  it('1つの句に複数の操作（u+r-w）・u=rwx,go=rx', () => {
    expect(apply(0o200, 'u+r-w')).toBe(0o400);
    expect(apply(0o000, 'u=rwx,go=rx')).toBe(0o755);
    expect(apply(0o777, 'a=r')).toBe(0o444);
  });

  it('= は特殊ビットも置き換える。ただしディレクトリの setgid は s を書かなければ残す', () => {
    expect(apply(0o4755, 'u=rwx', 'file')).toBe(0o755);
    expect(apply(0o2775, 'g=rx', 'dir')).toBe(0o2755);
    expect(apply(0o2775, 'g=rxs', 'dir')).toBe(0o2755);
    expect(apply(0o2775, 'g-s', 'dir')).toBe(0o775);
  });

  it('前の句の変更を次の句が見る（u=g の写し）', () => {
    expect(apply(0o640, 'g+w,u=g')).toBe(0o660);
  });

  it.each(['', 'u', 'u+q', 'z+x', 'u+x,', 'u+ug', 'u+xg'])('「%s」はエラー', (e) => {
    expect(applySymbolic(0o644, e, 'file').ok).toBe(false);
  });
});

describe('umask', () => {
  it.each([
    ['022', 0o644, 0o755],
    ['002', 0o664, 0o775],
    ['077', 0o600, 0o700],
    ['0022', 0o644, 0o755],
  ])('umask %s → ファイル %o・ディレクトリ %o', (u, f, d) => {
    expect(umaskDefaults(u)).toMatchObject({ ok: true, value: { file: f, dir: d } });
  });

  it.each(['8', '22', '0a2', ''])('「%s」はエラー', (u) => {
    expect(umaskDefaults(u).ok).toBe(false);
  });
});

describe('警告', () => {
  it('秘密鍵の用途で 600 / 400 / 700 は警告なし', () => {
    for (const m of [0o600, 0o400, 0o700]) expect(ids(m, 'file', 'private-key')).not.toContain('private-key');
  });

  it('秘密鍵の用途で 640 / 604 / 610 は警告あり', () => {
    for (const m of [0o640, 0o604, 0o610]) expect(ids(m, 'file', 'private-key')).toContain('private-key');
  });

  it('用途を選んでいなければ 640 でも秘密鍵の警告は出さない', () => {
    expect(ids(0o640, 'file')).not.toContain('private-key');
  });

  it('777 / 666 は警告', () => {
    expect(ids(0o777, 'file')).toContain('too-open');
    expect(ids(0o666, 'file')).toContain('too-open');
    expect(ids(0o755, 'file')).not.toContain('too-open');
  });

  it('他人が書けるディレクトリでスティッキーが無いと警告・1777 は出さない', () => {
    expect(ids(0o777, 'dir')).toContain('world-writable-dir');
    expect(ids(0o1777, 'dir')).not.toContain('world-writable-dir');
    expect(ids(0o777, 'file')).not.toContain('world-writable-dir');
  });

  it('ファイルの setuid・setgid は警告（ディレクトリは出さない）', () => {
    expect(ids(0o4755, 'file')).toContain('setuid-file');
    expect(ids(0o2755, 'file')).toContain('setuid-file');
    expect(ids(0o2775, 'dir')).not.toContain('setuid-file');
    const w = warnings(0o4755, 'file').find((x) => x.id === 'setuid-file')!;
    expect(w.text).toContain('シェルスクリプトの setuid は無視');
  });

  it('ディレクトリ 2775 を数字 755 にすると、結果は 755 で setgid の注記が出る', () => {
    const m = octal('755');
    expect(toOctal(m)).toBe('755');
    const w = warnings(m, 'dir').find((x) => x.id === 'dir-numeric-keeps-sgid');
    expect(w?.level).toBe('note');
    expect(w?.text).toContain('chmod g-s');
    // setgid が付いたままのディレクトリには出さない
    expect(ids(0o2775, 'dir')).not.toContain('dir-numeric-keeps-sgid');
    expect(ids(0o755, 'file')).not.toContain('dir-numeric-keeps-sgid');
  });
});

describe('説明とコマンド例', () => {
  it('755 は「所有者は読み・書き・実行ができ、グループとその他は読みと実行だけ」', () => {
    expect(describeMode(0o755, 'file')[0]).toBe('所有者は読み・書き・実行ができ、グループとその他は読みと実行だけ。');
  });

  it('644・600・777・000 の説明', () => {
    expect(describeMode(0o644, 'file')[0]).toBe('所有者は読みと書きができ、グループとその他は読みだけ。');
    expect(describeMode(0o600, 'file')[0]).toBe('所有者は読みと書きができ、グループとその他は何もできない。');
    expect(describeMode(0o777, 'file')[0]).toBe('所有者・グループ・その他の全員が、読み・書き・実行ができます。');
    expect(describeMode(0o000, 'file')[0]).toBe('所有者・グループ・その他の全員が、何もできません。');
    expect(describeMode(0o751, 'file')[0]).toBe('所有者は読み・書き・実行ができ、グループは読みと実行だけ、その他は実行だけ。');
  });

  it('特殊ビットの説明はファイルとディレクトリで違う', () => {
    expect(describeMode(0o2775, 'dir').join('')).toContain('グループを引き継');
    expect(describeMode(0o1777, 'dir').join('')).toContain('持ち主');
    expect(describeMode(0o4755, 'file').join('')).toContain('所有者の権限で動');
  });

  it('記号での指定は同じ組をまとめる', () => {
    expect(symbolicAssignment(0o755)).toBe('u=rwx,go=rx');
    expect(symbolicAssignment(0o644)).toBe('u=rw,go=r');
    expect(symbolicAssignment(0o777)).toBe('a=rwx');
    expect(symbolicAssignment(0o750)).toBe('u=rwx,g=rx,o=');
    expect(symbolicAssignment(0o4755)).toBe('u=rwxs,go=rx');
    expect(symbolicAssignment(0o1777)).toBe('ug=rwx,o=rwxt');
  });

  it('記号での指定を 000 に適用すると元に戻る（全モード）', () => {
    for (let m = 0; m <= 0o7777; m++) {
      expect(apply(0, symbolicAssignment(m), 'file')).toBe(m);
    }
  });

  it('コマンド例', () => {
    expect(commandExamples(0o755, 'file')).toEqual({ numeric: 'chmod 755 ファイル名', symbolic: 'chmod u=rwx,go=rx ファイル名' });
    expect(commandExamples(0o2775, 'dir').numeric).toBe('chmod 2775 ディレクトリ名');
  });
});

describe('早見表とレジストリ', () => {
  it('仕様書の8つが並ぶ', () => {
    expect(CHEATSHEET.map((r) => toOctal(r.mode))).toEqual(['755', '644', '600', '700', '640', '1777', '2775', '4755']);
  });

  it('registry に chmod がある（公開前）', () => {
    const t = tools.find((x) => x.slug === 'chmod');
    expect(t?.category).toBe('計算・変換');
    expect(t?.stage).not.toBe('public');
  });
});
