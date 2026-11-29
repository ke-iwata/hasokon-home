'use client';

import { useRef, useState } from 'react';
import {
  CHEATSHEET,
  CLASSES,
  DIR_MEANING,
  PERMS,
  applySymbolic,
  commandExamples,
  describe,
  parseOctal,
  parseSymbolic,
  toOctal,
  toOctal4,
  toSymbolic,
  umaskDefaults,
  warnings,
  type EntryAction,
  type FileKind,
  type Purpose,
  type SymbolicParse,
} from '@/lib/chmod';
import { trackToolUse } from '@/lib/analytics';

/**
 * chmod パーミッション計算の画面。ロジックは lib/chmod.ts。
 *
 * 仕様: docs/features/chmod-permission.md
 *
 * - 数字・記号・チェックボックスのどれを触っても、ほかの2つが同期する
 * - **入力は URL に一切入れない**（クエリにもハッシュにも）。共有したい人はコマンド例をコピーする
 * - tool_use は初回の操作で1回だけ。action は入口の種類（input-octal など）だけで、権限の数字は送らない
 */

const SLUG = 'chmod';

const mono: React.CSSProperties = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  overflowWrap: 'anywhere',
};

const buttonStyle = (active = false): React.CSSProperties => ({
  minHeight: 44,
  padding: '8px 12px',
  borderRadius: 8,
  border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
  background: active ? 'var(--accent-soft)' : 'var(--surface)',
  color: 'var(--text)',
  fontSize: 'var(--fs-sm)',
  fontWeight: 600,
  cursor: 'pointer',
});

const summaryStyle: React.CSSProperties = { cursor: 'pointer', fontWeight: 600, padding: '8px 0', minHeight: 44 };
const cell: React.CSSProperties = { padding: 0, textAlign: 'center', borderTop: '1px solid var(--border)' };
const checkLabel: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 4,
  minHeight: 44,
  minWidth: 44,
  cursor: 'pointer',
};
const textInput = {
  type: 'text',
  autoComplete: 'off',
  autoCapitalize: 'off',
  spellCheck: false,
} as const;

const KINDS: { id: FileKind; label: string }[] = [
  { id: 'file', label: 'ファイル' },
  { id: 'dir', label: 'ディレクトリ' },
];
const PURPOSES: { id: Purpose; label: string }[] = [
  { id: 'none', label: '指定しない' },
  { id: 'private-key', label: 'SSH の秘密鍵' },
];

function lsNote(p: SymbolicParse): string[] {
  const out: string[] = [];
  if (p.type === 'symlink') out.push('シンボリックリンクの権限（lrwxrwxrwx）は使われません。実際に効くのはリンク先の権限です。');
  if (p.type === 'special') out.push('特殊ファイルです。権限の読み方は普通のファイルと同じです。');
  if (p.strippedAcl) out.push('末尾の . + @（SELinux・ACL・拡張属性の印）は外して読みました。ACL などの印は計算に含めていません。');
  return out;
}

export default function Calculator() {
  const [mode, setModeState] = useState(0o755);
  const [kind, setKind] = useState<FileKind>('file');
  const [purpose, setPurpose] = useState<Purpose>('none');
  const [octalText, setOctalText] = useState('755');
  const [octalError, setOctalError] = useState<string | null>(null);
  const [symText, setSymText] = useState('rwxr-xr-x');
  const [symError, setSymError] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [applyText, setApplyText] = useState('u+x,go-w');
  const [umaskText, setUmaskText] = useState('022');
  const [copied, setCopied] = useState<string | null>(null);

  const tracked = useRef(false);
  const track = (action: EntryAction) => {
    if (tracked.current) return;
    tracked.current = true;
    trackToolUse(SLUG, action);
  };

  /** 数字・記号・チェックボックスの3つを1つの値に揃える */
  const setMode = (m: number, from: 'octal' | 'symbolic' | 'other') => {
    setModeState(m);
    if (from !== 'octal') {
      setOctalText(toOctal(m));
      setOctalError(null);
    }
    if (from !== 'symbolic') {
      setSymText(toSymbolic(m));
      setSymError(null);
      setNotes([]);
    }
  };

  const onOctal = (v: string) => {
    track('input-octal');
    setOctalText(v);
    const r = parseOctal(v);
    if (!r.ok) {
      setOctalError(r.error);
      return;
    }
    setOctalError(null);
    setMode(r.value, 'octal');
  };

  const onSymbolic = (v: string) => {
    setSymText(v);
    const r = parseSymbolic(v);
    if (!r.ok) {
      track('input-symbolic');
      setSymError(r.error);
      return;
    }
    track(r.value.kind === null ? 'input-symbolic' : 'input-ls');
    setSymError(null);
    if (r.value.kind !== null) setKind(r.value.kind);
    setNotes(lsNote(r.value));
    setMode(r.value.mode, 'symbolic');
  };

  const toggle = (bit: number) => {
    track('input-check');
    setMode(mode ^ bit, 'other');
  };

  const onCopy = async (value: string, id: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(id);
      window.setTimeout(() => setCopied((c) => (c === id ? null : c)), 1500);
    } catch {
      // クリップボードが使えない環境では何もしない（値は画面に出ている）
    }
  };

  const cmds = commandExamples(mode, kind);
  const lines = describe(mode, kind);
  const ws = warnings(mode, kind, purpose);
  const warns = ws.filter((w) => w.level === 'warn');
  const dirNotes = ws.filter((w) => w.level === 'note');
  const applied = applySymbolic(mode, applyText, kind);
  const um = umaskDefaults(umaskText);

  const results: { id: string; label: string; value: string }[] = [
    { id: 'octal', label: '数字', value: toOctal(mode) },
    { id: 'octal4', label: '数字（4桁）', value: toOctal4(mode) },
    { id: 'symbolic', label: '記号', value: toSymbolic(mode) },
    { id: 'cmd-num', label: 'コマンド例（数字）', value: cmds.numeric },
    { id: 'cmd-sym', label: 'コマンド例（記号）', value: cmds.symbolic },
  ];

  return (
    <div className="card">
      <div className="field-row" style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <div className="field" style={{ flex: '1 1 140px', minWidth: 0 }}>
          <label htmlFor="chmod-octal">数字</label>
          <input
            id="chmod-octal"
            {...textInput}
            inputMode="numeric"
            value={octalText}
            onChange={(e) => onOctal(e.target.value)}
            placeholder="755"
            style={{ ...mono, fontSize: 16, width: '100%' }}
            aria-invalid={octalError !== null}
          />
        </div>
        <div className="field" style={{ flex: '2 1 200px', minWidth: 0 }}>
          <label htmlFor="chmod-symbolic">記号・ls -l の表示</label>
          <input
            id="chmod-symbolic"
            {...textInput}
            inputMode="text"
            value={symText}
            onChange={(e) => onSymbolic(e.target.value)}
            placeholder="rwxr-xr-x / -rw-r--r--"
            style={{ ...mono, fontSize: 16, width: '100%' }}
            aria-invalid={symError !== null}
          />
        </div>
      </div>
      <p className="hint" style={{ marginTop: 0 }}>
        数字は 755・0644・4755、記号は rwxr-xr-x か ls -l の10文字（drwxrwxrwt）で。どこを触ってもほかが揃います。入力はどこにも送りません。
      </p>
      {octalError && <div className="note" role="alert">{octalError}</div>}
      {symError && <div className="note" role="alert">{symError}</div>}

      <div style={{ overflowX: 'auto', marginTop: 8 }}>
        <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 'var(--fs-sm)' }}>
          <thead>
            <tr>
              <th style={{ textAlign: 'left', padding: '4px' }} scope="col"><span className="hint" style={{ margin: 0 }}>チェック</span></th>
              {PERMS.map((p) => (
                <th key={p.id} scope="col" style={{ padding: '4px' }}>{p.label}（{p.id}）</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {CLASSES.map((c) => (
              <tr key={c.id}>
                <th scope="row" style={{ textAlign: 'left', padding: '4px', borderTop: '1px solid var(--border)', whiteSpace: 'nowrap' }}>{c.label}</th>
                {PERMS.map((p) => {
                  const bit = p.bit << c.shift;
                  return (
                    <td key={p.id} style={cell}>
                      <label style={checkLabel}>
                        <input
                          type="checkbox"
                          checked={(mode & bit) !== 0}
                          onChange={() => toggle(bit)}
                          aria-label={`${c.label}の${p.label}`}
                          style={{ width: 20, height: 20 }}
                        />
                      </label>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 12px', marginTop: 4 }} role="group" aria-label="特殊ビット">
        {CLASSES.map((c) => (
          <label key={c.id} style={{ ...checkLabel, justifyContent: 'flex-start' }}>
            <input type="checkbox" checked={(mode & c.special) !== 0} onChange={() => toggle(c.special)} style={{ width: 20, height: 20 }} />
            {c.specialLabel}
          </label>
        ))}
      </div>

      <div className="field" style={{ marginTop: 8 }}>
        <span className="hint" style={{ display: 'block', margin: '0 0 4px' }}>種類（ls -l を貼ると先頭の文字から自動で選びます）</span>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }} role="group" aria-label="種類">
          {KINDS.map((k) => (
            <button key={k.id} type="button" style={buttonStyle(kind === k.id)} aria-pressed={kind === k.id} onClick={() => setKind(k.id)}>
              {k.label}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span className="hint" style={{ display: 'block', margin: '0 0 4px' }}>用途（秘密鍵なら OpenSSH に弾かれる権限を警告します）</span>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }} role="group" aria-label="用途">
          {PURPOSES.map((p) => (
            <button key={p.id} type="button" style={buttonStyle(purpose === p.id)} aria-pressed={purpose === p.id} onClick={() => setPurpose(p.id)}>
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {notes.map((n) => (
        <p key={n} className="hint">{n}</p>
      ))}

      <div style={{ marginTop: 12, fontSize: 'var(--fs-sm)' }} aria-live="polite">
        {results.map((r) => (
          <div key={r.id} style={{ borderTop: '1px solid var(--border)', padding: '6px 0' }}>
            <div className="hint" style={{ margin: 0, fontWeight: 600 }}>{r.label}</div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ ...mono, fontWeight: 700, fontSize: r.id === 'octal' || r.id === 'symbolic' ? '1.2em' : undefined }}>{r.value}</span>
              <button type="button" onClick={() => onCopy(r.value, r.id)} style={{ ...buttonStyle(), minHeight: 36, padding: '4px 10px', flexShrink: 0 }} aria-label={`${r.label}をコピー`}>
                {copied === r.id ? 'コピーしました' : 'コピー'}
              </button>
            </div>
          </div>
        ))}
        {dirNotes.map((w) => (
          <p key={w.id} className="hint" style={{ margin: '4px 0 0' }}>{w.text}</p>
        ))}
      </div>

      <div style={{ marginTop: 12 }}>
        {lines.map((l) => (
          <p key={l} style={{ margin: '4px 0' }}>{l}</p>
        ))}
        {kind === 'dir' && <p className="hint">{DIR_MEANING}</p>}
      </div>

      {warns.map((w) => (
        <div key={w.id} className="note" role="alert" style={{ marginTop: 8 }}>{w.text}</div>
      ))}

      <details style={{ marginTop: 16 }}>
        <summary style={summaryStyle}>記号モード（u+x,go-w）を適用する</summary>
        <div className="field">
          <label htmlFor="chmod-apply">いまの権限（{toOctal(mode)}）に適用する式</label>
          <input
            id="chmod-apply"
            {...textInput}
            inputMode="text"
            value={applyText}
            onChange={(e) => {
              track('apply-symbolic');
              setApplyText(e.target.value);
            }}
            placeholder="u+x,go-w"
            style={{ ...mono, fontSize: 16, width: '100%' }}
          />
          <p className="hint">u（所有者）g（グループ）o（その他）a（全員）＋ + - = ＋ r w x X s t。o=g のように他の組の権限を写す形も使えます。X はディレクトリか、誰かに実行権があるときだけ x を付けます。</p>
        </div>
        {applied.ok ? (
          <div>
            <p style={{ margin: '4px 0' }}>
              結果：<strong style={mono}>{toOctal(applied.value.mode)}</strong>（<span style={mono}>{toSymbolic(applied.value.mode)}</span>）
            </p>
            {applied.value.implicitWho && (
              <p className="hint">対象（u g o a）を省いた形は、本来は umask の影響を受けます。ここでは umask を掛けずに a（全員）として計算しました。</p>
            )}
            <button type="button" style={buttonStyle()} onClick={() => setMode(applied.value.mode, 'other')}>
              この結果をいまの権限にする
            </button>
          </div>
        ) : (
          <div className="note" role="alert">{applied.error}</div>
        )}
      </details>

      <details style={{ marginTop: 8 }}>
        <summary style={summaryStyle}>umask から新規作成の既定値を出す</summary>
        <div className="field">
          <label htmlFor="chmod-umask">umask</label>
          <input
            id="chmod-umask"
            {...textInput}
            inputMode="numeric"
            value={umaskText}
            onChange={(e) => {
              track('input-umask');
              setUmaskText(e.target.value);
            }}
            placeholder="022"
            style={{ ...mono, fontSize: 16, width: '100%', maxWidth: 160 }}
          />
        </div>
        {um.ok ? (
          <ul style={{ margin: '4px 0', paddingLeft: '1.2em' }}>
            <li>
              新規ファイル：<strong style={mono}>{toOctal(um.value.file)}</strong>（<span style={mono}>{toSymbolic(um.value.file)}</span>）＝ 666 から umask を外したもの
            </li>
            <li>
              新規ディレクトリ：<strong style={mono}>{toOctal(um.value.dir)}</strong>（<span style={mono}>{toSymbolic(um.value.dir)}</span>）＝ 777 から umask を外したもの
            </li>
          </ul>
        ) : (
          <div className="note" role="alert">{um.error}</div>
        )}
      </details>

      <h2 style={{ marginTop: 24 }}>よくある用途の早見表</h2>
      <p className="hint">押すと上の入力に入ります。</p>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 'var(--fs-sm)' }}>
          <thead>
            <tr>
              <th style={{ textAlign: 'left', padding: '4px 6px' }}>数字</th>
              <th style={{ textAlign: 'left', padding: '4px 6px' }}>記号</th>
              <th style={{ textAlign: 'left', padding: '4px 6px' }}>よくある用途</th>
            </tr>
          </thead>
          <tbody>
            {CHEATSHEET.map((r) => (
              <tr key={r.mode}>
                <td style={{ padding: '2px 6px', borderTop: '1px solid var(--border)' }}>
                  <button
                    type="button"
                    style={{ ...buttonStyle(mode === r.mode && kind === r.kind), ...mono, minWidth: 64 }}
                    onClick={() => {
                      track('cheatsheet');
                      setKind(r.kind);
                      setMode(r.mode, 'other');
                    }}
                  >
                    {toOctal(r.mode)}
                  </button>
                </td>
                <td style={{ ...mono, whiteSpace: 'nowrap', padding: '4px 6px', borderTop: '1px solid var(--border)' }}>{r.kind === 'dir' ? 'd' : '-'}{toSymbolic(r.mode)}</td>
                <td style={{ padding: '4px 6px', borderTop: '1px solid var(--border)' }}>{r.use}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
