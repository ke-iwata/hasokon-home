'use client';

import { useEffect, useState } from 'react';
import { trackToolUse } from '@/lib/analytics';
import { parseDate } from '@/lib/date-parts';
import {
  MAX_CHILDREN,
  REFORM_START,
  STATUS_LABELS,
  type Child,
  type Period,
  addMonths,
  annualTotal,
  childLabels,
  clampBaseMonth,
  decodeChildren,
  describeChange,
  encodeChildren,
  formatYm,
  formatYmValue,
  isAcceptableBirth,
  isCounted,
  monthBreakdown,
  nextPayment,
  parseYm,
  payments,
  thirdChildDrops,
  timeline,
} from '@/lib/jido-teate';

// 生年月日は端末の外に出さない（URL 共有は作らない。仕様の「案 a」）。この端末の localStorage にだけ残す
const STORAGE_KEY = 'jido-teate:children';

interface Row {
  id: number;
  birth: string;
  supported: boolean;
}

const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;
const man = (n: number) => (n % 10_000 === 0 ? `${n / 10_000}万` : yen(n));

/** 静的書き出しのビルド時の月。マウント後に開いた日の月へ差し替える */
const INITIAL_BASE = formatYmValue(REFORM_START);

export default function Calculator() {
  const [rows, setRows] = useState<Row[]>([{ id: 1, birth: '', supported: true }]);
  const [nextId, setNextId] = useState(2);
  const [base, setBase] = useState(INITIAL_BASE);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const now = new Date();
    setBase(formatYmValue(clampBaseMonth({ year: now.getFullYear(), month: now.getMonth() + 1 })));
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      const restored = saved ? decodeChildren(saved) : [];
      if (restored.length > 0) {
        setRows(restored.map((r, i) => ({ id: i + 1, ...r })));
        setNextId(restored.length + 1);
      }
    } catch {
      // 保存が使えない環境では空の行のまま
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      const filled = rows.filter((r) => r.birth !== '');
      if (filled.length > 0) window.localStorage.setItem(STORAGE_KEY, encodeChildren(filled));
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // 保存できなくても計算は続ける
    }
  }, [rows, loaded]);

  const baseYm = clampBaseMonth(parseYm(base) ?? REFORM_START);

  // 生年月日の入った行だけを計算に使う（行の並びは入力の順。呼び名は年上から）
  const valid = rows
    .map((r) => ({ row: r, birth: parseDate(r.birth) }))
    .filter((x): x is { row: Row; birth: NonNullable<ReturnType<typeof parseDate>> } => isAcceptableBirth(x.birth));
  const children: Child[] = valid.map((x) => ({ birth: x.birth, supported: x.row.supported }));
  const labels = childLabels(children);
  const labelByRowId = new Map(valid.map((x, i) => [x.row.id, labels[i]]));

  const result = (() => {
    if (children.length === 0) return null;
    const now = monthBreakdown(children, baseYm);
    const periods = timeline(children, baseYm);
    return {
      now,
      next: nextPayment(children, baseYm),
      annual: annualTotal(children, baseYm),
      pays: payments(children, baseYm),
      periods,
      drops: thirdChildDrops(periods),
    };
  })();

  const update = (id: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const addRow = () => {
    if (rows.length >= MAX_CHILDREN) return;
    setRows((rs) => [...rs, { id: nextId, birth: '', supported: true }]);
    setNextId((n) => n + 1);
    trackToolUse('jido-teate', 'add-child');
  };

  const removeRow = (id: number) => setRows((rs) => (rs.length > 1 ? rs.filter((r) => r.id !== id) : rs));

  const clearAll = () => {
    setRows([{ id: nextId, birth: '', supported: true }]);
    setNextId((n) => n + 1);
    trackToolUse('jido-teate', 'clear');
  };

  const onBirthBlur = () => {
    // 生年月日そのものは送らない。第3子が外れる月が年表にあるかだけ
    if (result && result.drops.length > 0) trackToolUse('jido-teate', 'input-birth-third-drop');
    else trackToolUse('jido-teate', 'input-birth');
  };

  // 年上からの順に並べた添字（数え方の図・月額の一覧用）
  const byAge = children
    .map((_, i) => i)
    .sort((a, b) => Number(labels[a].replace('人目', '')) - Number(labels[b].replace('人目', '')));

  const periodText = (p: Period) =>
    `${formatYm(p.from)}分〜${formatYm(p.to)}分`;

  return (
    <div className="card">
      <p style={{ margin: '0 0 8px', fontSize: 'var(--fs-sm)', color: 'var(--muted)' }}>
        子どもを1人ずつ入れてください（最大{MAX_CHILDREN}人・並びは順不同）。22歳の年度末までの大学生などの兄姉も入れると、第3子の数え方に反映します。
      </p>

      {rows.map((r) => {
        const label = labelByRowId.get(r.id);
        return (
          <div
            key={r.id}
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'flex-end',
              gap: 8,
              padding: '8px 0',
              borderBottom: '1px solid var(--border)',
            }}
          >
            <label style={{ flex: '1 1 160px', margin: 0 }}>
              {label ?? '子ども'}の生年月日
              <input
                type="date"
                min="1990-01-01"
                value={r.birth}
                onChange={(e) => update(r.id, { birth: e.target.value })}
                onBlur={onBirthBlur}
              />
            </label>
            <label style={{ flex: '2 1 220px', margin: 0, display: 'flex', gap: 6, alignItems: 'center', fontSize: 'var(--fs-sm)' }}>
              <input
                type="checkbox"
                checked={r.supported}
                onChange={(e) => {
                  update(r.id, { supported: e.target.checked });
                  trackToolUse('jido-teate', 'toggle-supported');
                }}
                style={{ width: 'auto' }}
              />
              18歳の年度末を過ぎても22歳の年度末まで生計費を負担する（確認書を出す）
            </label>
            {rows.length > 1 && (
              <button type="button" onClick={() => removeRow(r.id)} aria-label={`${label ?? '子ども'}の行を消す`}>
                消す
              </button>
            )}
          </div>
        );
      })}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '12px 0' }}>
        <button type="button" onClick={addRow} disabled={rows.length >= MAX_CHILDREN}>
          ＋ 子どもを足す
        </button>
        <button type="button" onClick={clearAll}>
          入力を消す
        </button>
      </div>

      <label style={{ maxWidth: 240 }}>
        基準の月（2024年10月以降）
        <input
          type="month"
          min={formatYmValue(REFORM_START)}
          value={base}
          onChange={(e) => {
            const v = parseYm(e.target.value);
            if (v) setBase(formatYmValue(clampBaseMonth(v)));
          }}
          onBlur={() => trackToolUse('jido-teate', 'input-base-month')}
        />
      </label>
      <p style={{ margin: '4px 0 0', fontSize: 'var(--fs-xs)', color: 'var(--muted)' }}>
        生年月日はこのブラウザの中にだけ保存し、どこにも送信しません。
      </p>

      {result && (
        <>
          <h3>{formatYm(baseYm)}分の月額</h3>
          <ul style={{ paddingLeft: 0, listStyle: 'none', margin: 0 }}>
            {byAge.map((i) => {
              const c = result.now.children[i];
              return (
                <li key={i} style={{ padding: '4px 0' }}>
                  <strong>{labels[i]}</strong>（{children[i].birth.year}年{children[i].birth.month}月生まれ）：
                  {c.amount > 0 ? (
                    <>
                      第{c.order}子・月<strong>{yen(c.amount)}</strong>
                    </>
                  ) : c.order !== null ? (
                    <>第{c.order}子として数える（手当は無し：{STATUS_LABELS[c.status]}）</>
                  ) : (
                    <>数えない（{STATUS_LABELS[c.status]}）</>
                  )}
                </li>
              );
            })}
          </ul>
          <p style={{ fontSize: 'var(--fs-lg)', margin: '8px 0' }}>
            合計 月<strong style={{ color: 'var(--accent)' }}>{yen(result.now.total)}</strong>
          </p>

          <div className="note" style={{ marginTop: 8 }}>
            受給者は子の生計を維持する程度の高い方（主に所得の高い方）です。別居・離婚・施設入所・海外在住の子や、受給者と生計が別の兄姉はこの計算の対象外です。お住まいの市区町村で確認してください。
          </div>

          <h3>次の支給：{formatYm(result.next.payMonth)}</h3>
          <p style={{ margin: '4px 0' }}>
            {formatYm(result.next.months[0]).replace(/^\d+年/, '')}・{formatYm(result.next.months[1]).replace(/^\d+年/, '')}分の
            <strong style={{ fontSize: 'var(--fs-lg)', color: 'var(--accent)' }}> {yen(result.next.amount)}</strong>
          </p>
          <p style={{ margin: 0, fontSize: 'var(--fs-sm)', color: 'var(--muted)' }}>
            支給日は市区町村ごとに決まります（多くは10日前後。休日なら前の営業日）。公務員は勤務先から支給されます。
          </p>

          <h3>年間の合計（{formatYm(baseYm)}分から12か月）</h3>
          <p style={{ margin: '4px 0' }}>
            <strong style={{ fontSize: 'var(--fs-lg)' }}>{yen(result.annual)}</strong>
          </p>
          <ul style={{ margin: 0, fontSize: 'var(--fs-sm)' }}>
            {result.pays.map((p) => (
              <li key={`${p.payMonth.year}-${p.payMonth.month}`}>
                {formatYm(p.payMonth)}の支給分
                {p.months.length === 1 && (
                  <span style={{ color: 'var(--muted)' }}>
                    （{p.months[0].month}月分のみ。
                    {p.months[0].month % 2 === 1
                      ? `${addMonths(p.months[0], -1).month}月分は基準の月より前`
                      : `${addMonths(p.months[0], 1).month}月分は12か月の外`}
                    ）
                  </span>
                )}
                ：{yen(p.amount)}
              </li>
            ))}
          </ul>

          <h3>第3子の数え方（{formatYm(baseYm)}分）</h3>
          <p style={{ margin: '0 0 6px', fontSize: 'var(--fs-sm)', color: 'var(--muted)' }}>
            年上から数えます。18歳の年度末を過ぎた兄姉は、22歳の年度末まで・生計費を負担している（確認書を出した）場合だけ数えます。
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {byAge.map((i) => {
              const c = result.now.children[i];
              const counted = isCounted(c.status);
              return (
                <div
                  key={i}
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '6px 10px',
                    background: counted ? 'var(--accent-soft)' : 'var(--surface-2)',
                    fontSize: 'var(--fs-sm)',
                  }}
                >
                  <strong>{counted ? `第${c.order}子` : '×'}</strong> {labels[i]}
                  <br />
                  <span style={{ color: 'var(--muted)' }}>{STATUS_LABELS[c.status]}</span>
                </div>
              );
            })}
          </div>

          <h3>年表（末子の18歳の年度末まで）</h3>
          {result.periods.length === 0 ? (
            <p>支給の対象になる子がいません（全員が18歳の年度末を過ぎています）。</p>
          ) : (
            <>
              {result.drops.length > 0 && (
                <div className="note" style={{ background: 'var(--danger-soft)', color: 'var(--danger-fg)' }}>
                  <strong>第3子が外れて下がる月があります。</strong>
                  {result.drops.map(({ period, change }) => (
                    <div key={`${period.from.year}-${period.from.month}-${change.index}`}>
                      {describeChange(change, period, labels)}
                    </div>
                  ))}
                </div>
              )}
              <div style={{ display: 'grid', gap: 8 }}>
                {result.periods.map((p) => {
                  const down = p.diff < 0;
                  const parts = byAge
                    .filter((i) => p.breakdown.children[i].amount > 0)
                    .map((i) => `${labels[i]} ${man(p.breakdown.children[i].amount)}`);
                  return (
                    <div
                      key={`${p.from.year}-${p.from.month}`}
                      style={{
                        border: `1px solid ${down ? 'var(--danger)' : 'var(--border)'}`,
                        borderRadius: 'var(--radius-sm)',
                        padding: '8px 12px',
                        background: down ? 'var(--danger-soft)' : 'var(--surface)',
                      }}
                    >
                      <div style={{ fontSize: 'var(--fs-sm)', color: 'var(--muted)' }}>{periodText(p)}</div>
                      <div>
                        月<strong>{yen(p.breakdown.total)}</strong>
                        {p.diff !== 0 && (
                          <span style={{ color: down ? 'var(--danger-fg)' : 'var(--ok-fg)', marginLeft: 6 }}>
                            （{down ? `月${yen(-p.diff)}の減` : `月${yen(p.diff)}の増`}）
                          </span>
                        )}
                        {parts.length > 0 && (
                          <div style={{ fontSize: 'var(--fs-sm)' }}>{parts.join('・')}</div>
                        )}
                      </div>
                      {p.changes.length > 0 && (
                        <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontSize: 'var(--fs-sm)' }}>
                          {p.changes.map((ch) => (
                            <li key={ch.index}>{describeChange(ch, p, labels)}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
