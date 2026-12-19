'use client';

import Link from 'next/link';
import { useState } from 'react';
import { trackToolUse } from '@/lib/analytics';
import {
  BASES,
  BASIS_LABEL,
  DEFAULT_DAY_HOURS,
  DEFAULT_ROW_LABELS,
  GENKA_SHOKYAKU_LINK,
  calcRow,
  copyText,
  emptyRow,
  formatYen,
  halfLineNote,
  summarize,
  type AreaUnit,
  type Basis,
  type RowInput,
} from '@/lib/kaji-anbun';

/**
 * 入力欄は文字列で持ち、計算のときに数値にする（空欄と 0 を区別するため）。
 * 行の並べ替え・削除で React の key がずれないよう、行ごとに id を持たせる
 */
interface RowState {
  id: number;
  label: string;
  basis: Basis;
  amountMode: 'year' | 'month';
  amount: string;
  workArea: string;
  workAreaUnit: AreaUnit;
  totalArea: string;
  totalAreaUnit: AreaUnit;
  workHours: string;
  dayHoursMode: 'default' | 'custom';
  dayHours: string;
  weekWorkHours: string;
  weekTotalHours: string;
  workDays: string;
  monthDays: string;
  usageWork: string;
  usageTotal: string;
  usageUnit: string;
  percent: string;
}

function newRow(id: number, label = ''): RowState {
  const base = emptyRow(label);
  return {
    id,
    label,
    basis: base.basis,
    amountMode: base.amountMode,
    amount: '',
    workArea: '',
    workAreaUnit: base.workAreaUnit,
    totalArea: '',
    totalAreaUnit: base.totalAreaUnit,
    workHours: '',
    dayHoursMode: base.dayHoursMode,
    dayHours: '',
    weekWorkHours: '',
    weekTotalHours: '',
    workDays: '',
    monthDays: '',
    usageWork: '',
    usageTotal: '',
    usageUnit: base.usageUnit,
    percent: '',
  };
}

const n = (s: string): number | undefined => {
  if (s.trim() === '') return undefined;
  const v = Number(s);
  return Number.isFinite(v) ? v : undefined;
};

function toInput(r: RowState): RowInput {
  return {
    label: r.label,
    basis: r.basis,
    amountMode: r.amountMode,
    amount: n(r.amount),
    workArea: n(r.workArea),
    workAreaUnit: r.workAreaUnit,
    totalArea: n(r.totalArea),
    totalAreaUnit: r.totalAreaUnit,
    workHours: n(r.workHours),
    dayHoursMode: r.dayHoursMode,
    dayHours: n(r.dayHours),
    weekWorkHours: n(r.weekWorkHours),
    weekTotalHours: n(r.weekTotalHours),
    workDays: n(r.workDays),
    monthDays: n(r.monthDays),
    usageWork: n(r.usageWork),
    usageTotal: n(r.usageTotal),
    usageUnit: r.usageUnit,
    percent: n(r.percent),
  };
}

/** 行の操作ボタン。押せる面を 44px 以上にする */
const smallBtn: React.CSSProperties = {
  minHeight: 44,
  minWidth: 44,
  padding: '8px 12px',
  borderRadius: 10,
  border: '1px solid var(--border)',
  background: 'var(--surface)',
  color: 'var(--text)',
  fontSize: 'var(--fs-sm)',
  cursor: 'pointer',
};

function NumField({
  label,
  value,
  onChange,
  onBlur,
  step = 'any',
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  step?: string;
  placeholder?: string;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        inputMode="decimal"
        min={0}
        step={step}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
      />
    </label>
  );
}

function UnitSelect({ value, onChange, label }: { value: AreaUnit; onChange: (v: AreaUnit) => void; label: string }) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value as AreaUnit)}>
        <option value="jo">畳（1畳＝1.62㎡）</option>
        <option value="sqm">㎡</option>
      </select>
    </label>
  );
}

export default function Calculator() {
  const [rows, setRows] = useState<RowState[]>(() => DEFAULT_ROW_LABELS.map((label, i) => newRow(i + 1, label)));
  const [nextId, setNextId] = useState(DEFAULT_ROW_LABELS.length + 1);
  const [copied, setCopied] = useState(false);

  const track = (action: string) => trackToolUse('kaji-anbun', action);

  const update = (id: number, patch: Partial<RowState>) =>
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const move = (index: number, delta: -1 | 1) => {
    setRows((rs) => {
      const to = index + delta;
      if (to < 0 || to >= rs.length) return rs;
      const copy = rs.slice();
      [copy[index], copy[to]] = [copy[to], copy[index]];
      return copy;
    });
    track(delta < 0 ? 'move-up' : 'move-down');
  };

  const remove = (id: number) => {
    setRows((rs) => rs.filter((r) => r.id !== id));
    track('remove-row');
  };

  const add = () => {
    setRows((rs) => [...rs, newRow(nextId)]);
    setNextId((v) => v + 1);
    track('add-row');
  };

  const inputs = rows.map(toInput);
  const summary = summarize(inputs);

  async function copy() {
    try {
      await navigator.clipboard.writeText(copyText(summary));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
      track('copy');
    } catch {
      /* クリップボード非対応環境では何もしない */
    }
  }

  const onBlur = () => track('calculate');

  return (
    <div className="card">
      {rows.map((r, i) => {
        const result = calcRow(inputs[i]);
        return (
          <section
            key={r.id}
            aria-label={`費目 ${i + 1}`}
            style={{
              border: '1px solid var(--border)',
              borderRadius: 10,
              padding: 12,
              marginBottom: 12,
              background: 'var(--surface)',
            }}
          >
            <div className="field-row">
              <label>
                費目
                <input type="text" value={r.label} onChange={(e) => update(r.id, { label: e.target.value })} />
              </label>
              <label>
                按分の基準
                <select
                  value={r.basis}
                  onChange={(e) => {
                    update(r.id, { basis: e.target.value as Basis });
                    track('select-basis');
                  }}
                >
                  {BASES.map((b) => (
                    <option key={b} value={b}>
                      {BASIS_LABEL[b]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="field-row" style={{ marginTop: 10 }}>
              <label>
                金額の入れ方
                <select
                  value={r.amountMode}
                  onChange={(e) => update(r.id, { amountMode: e.target.value as 'year' | 'month' })}
                >
                  <option value="month">月額（× 12）</option>
                  <option value="year">年額</option>
                </select>
              </label>
              <NumField
                label={r.amountMode === 'month' ? '月額（円）' : '年額（円）'}
                value={r.amount}
                step="1"
                onChange={(v) => update(r.id, { amount: v })}
                onBlur={onBlur}
              />
            </div>

            {(r.basis === 'menseki' || r.basis === 'menseki-jikan') && (
              <div className="field-row" style={{ marginTop: 10 }}>
                <NumField
                  label="仕事に使う部屋の広さ"
                  value={r.workArea}
                  onChange={(v) => update(r.id, { workArea: v })}
                  onBlur={onBlur}
                />
                <UnitSelect
                  label="単位"
                  value={r.workAreaUnit}
                  onChange={(v) => update(r.id, { workAreaUnit: v })}
                />
                <NumField
                  label="住まい全体の広さ"
                  value={r.totalArea}
                  onChange={(v) => update(r.id, { totalArea: v })}
                  onBlur={onBlur}
                />
                <UnitSelect
                  label="単位"
                  value={r.totalAreaUnit}
                  onChange={(v) => update(r.id, { totalAreaUnit: v })}
                />
              </div>
            )}

            {r.basis === 'menseki-jikan' && (
              <div className="field-row" style={{ marginTop: 10 }}>
                <NumField
                  label="1日に仕事で使う時間（h）"
                  value={r.workHours}
                  onChange={(v) => update(r.id, { workHours: v })}
                  onBlur={onBlur}
                />
                <label>
                  分母（1日の時間）
                  <select
                    value={r.dayHoursMode}
                    onChange={(e) => update(r.id, { dayHoursMode: e.target.value as 'default' | 'custom' })}
                  >
                    <option value="default">{DEFAULT_DAY_HOURS} 時間（既定）</option>
                    <option value="custom">自分で入力</option>
                  </select>
                </label>
                {r.dayHoursMode === 'custom' && (
                  <NumField
                    label="分母の時間（h）"
                    value={r.dayHours}
                    onChange={(v) => update(r.id, { dayHours: v })}
                    onBlur={onBlur}
                  />
                )}
              </div>
            )}
            {r.basis === 'menseki-jikan' && r.dayHoursMode === 'custom' && (
              <p className="hint" style={{ margin: '6px 0 0' }}>
                分母を {DEFAULT_DAY_HOURS} 時間より短くすると割合が膨らみます。変えた分母は根拠のメモに書かれます。理由も残しておいてください。
              </p>
            )}

            {r.basis === 'jikan' && (
              <div className="field-row" style={{ marginTop: 10 }}>
                <NumField
                  label="週の仕事の時間（h）"
                  value={r.weekWorkHours}
                  onChange={(v) => update(r.id, { weekWorkHours: v })}
                  onBlur={onBlur}
                />
                <NumField
                  label="週の使用時間（h）"
                  value={r.weekTotalHours}
                  onChange={(v) => update(r.id, { weekTotalHours: v })}
                  onBlur={onBlur}
                />
              </div>
            )}

            {r.basis === 'nissu' && (
              <div className="field-row" style={{ marginTop: 10 }}>
                <NumField
                  label="月の稼働日（日）"
                  value={r.workDays}
                  step="1"
                  onChange={(v) => update(r.id, { workDays: v })}
                  onBlur={onBlur}
                />
                <NumField
                  label="月の日数（日）"
                  value={r.monthDays}
                  step="1"
                  placeholder="30"
                  onChange={(v) => update(r.id, { monthDays: v })}
                  onBlur={onBlur}
                />
              </div>
            )}

            {r.basis === 'shiyoryo' && (
              <div className="field-row" style={{ marginTop: 10 }}>
                <NumField
                  label="仕事の分"
                  value={r.usageWork}
                  onChange={(v) => update(r.id, { usageWork: v })}
                  onBlur={onBlur}
                />
                <NumField
                  label="全体"
                  value={r.usageTotal}
                  onChange={(v) => update(r.id, { usageTotal: v })}
                  onBlur={onBlur}
                />
                <label>
                  単位
                  <input
                    type="text"
                    value={r.usageUnit}
                    maxLength={8}
                    onChange={(e) => update(r.id, { usageUnit: e.target.value })}
                  />
                </label>
              </div>
            )}

            {r.basis === 'chokusetsu' && (
              <div className="field-row" style={{ marginTop: 10 }}>
                <NumField
                  label="事業割合（%）"
                  value={r.percent}
                  onChange={(v) => update(r.id, { percent: v })}
                  onBlur={onBlur}
                />
              </div>
            )}

            {result.kind === 'error' && (
              <p role="alert" style={{ margin: '10px 0 0', color: 'var(--danger-fg)', fontWeight: 600 }}>
                {result.message}
              </p>
            )}
            {result.kind === 'ok' && (
              <div className="panel quiet" style={{ marginTop: 10 }}>
                <dl className="kv">
                  <div>
                    <dt>事業割合</dt>
                    <dd style={{ margin: 0, fontWeight: 700 }}>{result.percentText}%</dd>
                  </div>
                  <div>
                    <dt>経費にする額（年）</dt>
                    <dd style={{ margin: 0, fontWeight: 700 }}>{formatYen(result.expense)}</dd>
                  </div>
                  <div>
                    <dt>事業主貸（年）</dt>
                    <dd style={{ margin: 0 }}>{formatYen(result.kashi)}</dd>
                  </div>
                </dl>
                <p className="hint" style={{ margin: '6px 0 0' }}>
                  根拠：{result.memo}
                </p>
                {result.belowHalf && (
                  <p className="hint" style={{ margin: '6px 0 0' }}>
                    {halfLineNote()}
                  </p>
                )}
              </div>
            )}

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
              <button type="button" style={smallBtn} onClick={() => move(i, -1)} disabled={i === 0}>
                上へ
              </button>
              <button type="button" style={smallBtn} onClick={() => move(i, 1)} disabled={i === rows.length - 1}>
                下へ
              </button>
              <button type="button" style={smallBtn} onClick={() => remove(r.id)}>
                削除
              </button>
            </div>
          </section>
        );
      })}

      <button type="button" style={{ ...smallBtn, width: '100%' }} onClick={add}>
        ＋ 費目を足す
      </button>

      {summary.lines.length > 0 && (
        <div className="panel">
          <h3 style={{ marginTop: 0 }}>合計</h3>
          {/* スマホ幅で横スクロールさせないため、表にせず1費目を1枚のカードにする */}
          {summary.lines.map((l, i) => (
            <dl
              key={i}
              className="kv"
              style={{
                border: '1px solid var(--border)',
                borderRadius: 10,
                padding: '4px 12px',
                marginBottom: 8,
                background: 'var(--surface)',
              }}
            >
              <div>
                <dt>費目</dt>
                <dd style={{ margin: 0, fontWeight: 700 }}>{l.label}</dd>
              </div>
              <div>
                <dt>基準</dt>
                <dd style={{ margin: 0 }}>{l.basisLabel}</dd>
              </div>
              <div>
                <dt>事業割合</dt>
                <dd style={{ margin: 0 }}>{l.percentText}%</dd>
              </div>
              <div>
                <dt>年額</dt>
                <dd style={{ margin: 0 }}>{formatYen(l.annual)}</dd>
              </div>
              <div>
                <dt>経費額</dt>
                <dd style={{ margin: 0, fontWeight: 700 }}>{formatYen(l.expense)}</dd>
              </div>
            </dl>
          ))}
          <dl className="kv">
            <div>
              <dt>年額の合計</dt>
              <dd style={{ margin: 0 }}>{formatYen(summary.totalAnnual)}</dd>
            </div>
            <div>
              <dt>経費にする額の合計</dt>
              <dd style={{ margin: 0, fontWeight: 800 }}>{formatYen(summary.totalExpense)}</dd>
            </div>
            <div>
              <dt>事業主貸の合計</dt>
              <dd style={{ margin: 0 }}>{formatYen(summary.totalKashi)}</dd>
            </div>
          </dl>

          <h3>根拠のメモ</h3>
          <ul style={{ margin: 0, paddingLeft: '1.2em' }}>
            {summary.lines.map((l, i) => (
              <li key={i}>
                {l.label}：{l.memo}
              </li>
            ))}
          </ul>

          <button type="button" style={{ ...smallBtn, marginTop: 12 }} onClick={copy}>
            {copied ? 'コピーしました' : '合計表と根拠のメモをコピー'}
          </button>
        </div>
      )}

      <p style={{ margin: '14px 0 0' }}>
        {GENKA_SHOKYAKU_LINK.before}
        <Link href={`/${GENKA_SHOKYAKU_LINK.slug}/`}>{GENKA_SHOKYAKU_LINK.text}</Link>
        {GENKA_SHOKYAKU_LINK.after}
      </p>
    </div>
  );
}
