'use client';

import { useEffect, useState } from 'react';
import {
  CUSTOM_ID,
  DEFAULT_UNIT_PRICE,
  LEVEL_LABELS,
  MAX_ROWS,
  PRESETS,
  STANDBY_ID,
  type ApplianceRow,
  type Level,
  type RowSpec,
  applyShien,
  calcRow,
  calcTotals,
  decodeRows,
  defaultRows,
  encodeRows,
  findPreset,
  formatKwh,
  formatSmallYen,
  formatYen,
  levelsOf,
  presetWatt,
  rowFromPreset,
} from '@/lib/kaden-denkidai';
import {
  OTHER_MONTH,
  type ShienPhase,
  billingMonthFor,
  defaultUsageMonth,
  discountFor,
  formatYearMonth,
  shienEndedNotice,
  shienPhase,
  usageMonthOptions,
} from '@/lib/denki-gas-shien';
import { trackToolUse } from '@/lib/analytics';

const STORAGE_KEY = 'kaden-denkidai:rows';

/** 画面の行（入力欄は文字列のまま持つ） */
type RowState = {
  id: number;
  presetId: string;
  level?: Level;
  mode: 'watt' | 'kwhYear';
  watt: string;
  timeUnit: 'hour' | 'use';
  time: string;
  uses: string;
  days: string;
  kwhYear: string;
  count: string;
};

const toState = (s: RowSpec, id: number): RowState => ({
  id,
  presetId: s.presetId,
  level: s.level,
  mode: s.row.mode,
  watt: s.row.mode === 'watt' ? String(s.row.watt) : '',
  timeUnit: s.row.mode === 'watt' ? s.row.timeUnit : 'hour',
  time: s.row.mode === 'watt' ? String(s.row.time) : '1',
  uses: s.row.mode === 'watt' ? String(s.row.usesPerDay) : '1',
  days: s.row.mode === 'watt' ? String(s.row.daysPerMonth) : '30',
  kwhYear: s.row.mode === 'kwhYear' ? String(s.row.kwhPerYear) : '',
  count: String(s.row.count),
});

const n = (t: string) => {
  const v = Number(t);
  return Number.isFinite(v) && v > 0 ? v : 0;
};

const toRow = (r: RowState): ApplianceRow =>
  r.mode === 'kwhYear'
    ? { mode: 'kwhYear', kwhPerYear: n(r.kwhYear), count: n(r.count) }
    : { mode: 'watt', watt: n(r.watt), timeUnit: r.timeUnit, time: n(r.time), usesPerDay: n(r.uses), daysPerMonth: Math.min(31, n(r.days)), count: n(r.count) };

const toSpec = (r: RowState): RowSpec => ({ presetId: r.presetId, level: r.level, row: toRow(r) });

const labelOf = (r: RowState) => {
  const p = findPreset(r.presetId);
  const name = p ? p.label : 'その他';
  return r.level ? `${name}（${LEVEL_LABELS[r.level]}）` : name;
};

const small = { fontSize: 'var(--fs-sm)' } as const;
const btn = (on: boolean) => ({
  padding: '6px 10px',
  fontWeight: on ? 700 : 400,
  background: on ? 'var(--accent-soft)' : undefined,
});

export default function Calculator() {
  const [rows, setRows] = useState<RowState[]>(() => defaultRows().map((s, i) => toState(s, i + 1)));
  const [nextId, setNextId] = useState(100);
  const [price, setPrice] = useState(String(DEFAULT_UNIT_PRICE));
  // 補助の段階と使用月は「開いた日」で決まる。最初の描画は日付に依らない値で出し、マウント後に差し替える
  const [phase, setPhase] = useState<ShienPhase>('archived');
  const [usageMonth, setUsageMonth] = useState<string>(OTHER_MONTH);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const today = new Date();
    setPhase(shienPhase(today));
    setUsageMonth(defaultUsageMonth(today));
    // URL のクエリはマウント後に読む（フックで読むと静的書き出しでページが CSR 化するため）
    const q = new URLSearchParams(window.location.search);
    let restored: RowSpec[] = [];
    const r = q.get('r');
    if (r) restored = decodeRows(r);
    if (restored.length === 0) {
      try {
        const saved = window.localStorage.getItem(STORAGE_KEY);
        if (saved) restored = decodeRows(saved);
      } catch {
        // 保存が使えない環境では既定の行のまま
      }
    }
    if (restored.length > 0) setRows(restored.map((s, i) => toState(s, i + 1)));
    const p = q.get('p');
    if (p && Number(p) > 0) setPrice(p);
    if (r) setShown(true);
  }, []);

  const unitPrice = n(price);
  const costs = rows.map((r) => calcRow(toRow(r), unitPrice));
  const totals = calcTotals(costs);
  const discount = phase === 'active' ? discountFor(usageMonth) : null;
  const shien = discount ? applyShien(costs, usageMonth) : null;
  const hasStandby = rows.some((r) => r.presetId === STANDBY_ID);

  const update = (id: number, patch: Partial<RowState>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const changePreset = (id: number, presetId: string) => {
    const p = findPreset(presetId);
    setRows((rs) =>
      rs.map((r) => {
        if (r.id !== id) return r;
        if (!p) return { ...r, presetId: CUSTOM_ID, level: undefined, mode: 'watt' };
        return toState(rowFromPreset(p), id);
      }),
    );
  };

  const changeLevel = (id: number, level: Level) => {
    setRows((rs) =>
      rs.map((r) => {
        if (r.id !== id) return r;
        const p = findPreset(r.presetId);
        return p && p.mode === 'watt' ? { ...r, level, watt: String(presetWatt(p, level)) } : r;
      }),
    );
  };

  const addRow = (presetId = 'microwave') => {
    if (rows.length >= MAX_ROWS) return;
    setRows((rs) => [...rs, toState(rowFromPreset(findPreset(presetId)!), nextId)]);
    setNextId((x) => x + 1);
  };

  const toggleStandby = () => {
    if (hasStandby) setRows((rs) => rs.filter((r) => r.presetId !== STANDBY_ID));
    else addRow(STANDBY_ID);
  };

  const calculate = () => {
    setShown(true);
    const specs = rows.map(toSpec);
    const encoded = encodeRows(specs);
    try {
      window.localStorage.setItem(STORAGE_KEY, encoded);
    } catch {
      // 保存できなくても計算は続ける
    }
    const q = new URLSearchParams({ r: encoded, p: String(unitPrice) });
    window.history.replaceState(null, '', `${window.location.pathname}?${q.toString()}`);
    // 入力値は送らない。プリセットか手入力かの区別だけ
    const custom = rows.some((r) => r.presetId === CUSTOM_ID);
    const preset = rows.some((r) => r.presetId !== CUSTOM_ID);
    if (custom && preset) trackToolUse('kaden-denkidai', 'calculate-mixed');
    else if (custom) trackToolUse('kaden-denkidai', 'calculate-custom');
    else trackToolUse('kaden-denkidai', 'calculate-preset');
  };

  return (
    <div className="card">
      <div style={{ display: 'grid', gap: 12 }}>
        {rows.map((r, i) => {
          const p = findPreset(r.presetId);
          const levels = p ? levelsOf(p) : [];
          return (
            <fieldset key={r.id} className="panel" style={{ margin: 0, display: 'grid', gap: 8 }}>
              <legend style={{ ...small, fontWeight: 700 }}>家電 {i + 1}</legend>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
                <label style={{ flex: '1 1 200px' }}>
                  家電
                  <select value={p ? r.presetId : CUSTOM_ID} onChange={(e) => changePreset(r.id, e.target.value)}>
                    {PRESETS.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.label}
                      </option>
                    ))}
                    <option value={CUSTOM_ID}>その他（W を入れる）</option>
                  </select>
                </label>
                <label style={{ flex: '0 1 90px' }}>
                  台数
                  <input type="number" inputMode="numeric" min={1} step={1} value={r.count} onChange={(e) => update(r.id, { count: e.target.value })} />
                </label>
                <button type="button" onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))} disabled={rows.length <= 1} style={{ padding: '6px 10px' }}>
                  削除
                </button>
              </div>

              {levels.length > 0 && (
                <div role="group" aria-label="強弱" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {levels.map((l) => (
                    <button key={l} type="button" aria-pressed={r.level === l} onClick={() => changeLevel(r.id, l)} style={btn(r.level === l)}>
                      {LEVEL_LABELS[l]}
                    </button>
                  ))}
                </div>
              )}

              <div role="group" aria-label="消費電力の入れ方" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button type="button" aria-pressed={r.mode === 'watt'} onClick={() => update(r.id, { mode: 'watt', watt: r.watt || '100' })} style={btn(r.mode === 'watt')}>
                  消費電力（W）× 時間
                </button>
                <button type="button" aria-pressed={r.mode === 'kwhYear'} onClick={() => update(r.id, { mode: 'kwhYear', kwhYear: r.kwhYear || '100' })} style={btn(r.mode === 'kwhYear')}>
                  年間消費電力量（kWh/年）
                </button>
              </div>

              {r.mode === 'kwhYear' ? (
                <label>
                  年間消費電力量（kWh/年・省エネラベルやカタログの数字）
                  <input type="number" inputMode="decimal" min={0} step="any" value={r.kwhYear} onChange={(e) => update(r.id, { kwhYear: e.target.value })} />
                </label>
              ) : (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <label style={{ flex: '1 1 110px' }}>
                    消費電力（W）
                    <input type="number" inputMode="decimal" min={0} step="any" value={r.watt} onChange={(e) => update(r.id, { watt: e.target.value })} />
                  </label>
                  <label style={{ flex: '1 1 110px' }}>
                    時間の単位
                    <select value={r.timeUnit} onChange={(e) => update(r.id, { timeUnit: e.target.value as 'hour' | 'use' })}>
                      <option value="hour">1日に◯時間</option>
                      <option value="use">1回に◯分</option>
                    </select>
                  </label>
                  <label style={{ flex: '1 1 90px' }}>
                    {r.timeUnit === 'use' ? '分/回' : '時間/日'}
                    <input type="number" inputMode="decimal" min={0} step="any" value={r.time} onChange={(e) => update(r.id, { time: e.target.value })} />
                  </label>
                  {r.timeUnit === 'use' && (
                    <label style={{ flex: '1 1 90px' }}>
                      回/日
                      <input type="number" inputMode="decimal" min={0} step="any" value={r.uses} onChange={(e) => update(r.id, { uses: e.target.value })} />
                    </label>
                  )}
                  <label style={{ flex: '1 1 90px' }}>
                    日/月
                    <input type="number" inputMode="numeric" min={0} max={31} step={1} value={r.days} onChange={(e) => update(r.id, { days: e.target.value })} />
                  </label>
                </div>
              )}
            </fieldset>
          );
        })}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button type="button" onClick={() => addRow()} disabled={rows.length >= MAX_ROWS}>
            ＋ 家電を足す
          </button>
          <button type="button" aria-pressed={hasStandby} onClick={toggleStandby} style={btn(hasStandby)}>
            {hasStandby ? '待機電力の行を外す' : '＋ 待機電力（家全体）を足す'}
          </button>
        </div>

        <label>
          電気料金単価（円/kWh）
          <input type="number" inputMode="decimal" min={0} step="any" value={price} onChange={(e) => setPrice(e.target.value)} />
        </label>
        <details>
          <summary style={{ ...small, cursor: 'pointer' }}>自分の単価の調べ方</summary>
          <p className="hint">
            既定の{DEFAULT_UNIT_PRICE}円/kWhは、全国家庭電気製品公正取引協議会の「電力料金目安単価」です。
            検針票（電気ご使用量のお知らせ）の<strong>補助の値引き前の「電力量料金単価」</strong>を入れてください。
            値引きは検針票の別の行に載っています。請求額 ÷ 使用量で割った単価は値引き後なので入れないでください（補助を二重に引くことになります）。
            燃料費調整単価と再エネ発電促進賦課金の単価を足すと、実際に近い単価になります（どちらも値引き前の単価に足します）。
          </p>
        </details>

        {phase === 'active' && (
          <label>
            使用月（電気・ガス料金支援の値引き）
            <select value={usageMonth} onChange={(e) => setUsageMonth(e.target.value)}>
              {usageMonthOptions().map((m) => (
                <option key={m} value={m}>
                  {formatYearMonth(m)}使用分{discountFor(m) ? '' : '（値引きなし）'}
                </option>
              ))}
              <option value={OTHER_MONTH}>上記以外の月</option>
            </select>
          </label>
        )}

        <button type="button" onClick={calculate} style={{ padding: '10px 0', fontWeight: 700 }}>
          計算する
        </button>
      </div>

      {shown && (
        <div aria-live="polite">
          <div className="panel" style={{ textAlign: 'center' }}>
            <div style={{ ...small, color: 'var(--muted)' }}>1か月の電気代の合計</div>
            <div style={{ fontSize: 'var(--fs-xl)', fontWeight: 800, color: 'var(--accent)' }}>{formatYen(totals.perMonth)}円</div>
            <div style={small}>
              1年で {formatYen(totals.perYear)}円 ／ 月 {formatKwh(totals.kwhMonth)}kWh
            </div>
          </div>

          {shien && discount && (
            <div className="panel">
              <div style={{ fontWeight: 700 }}>{formatYearMonth(usageMonth)}使用分の補助（{discount.lowVoltage.toFixed(1)}円/kWh）</div>
              <dl className="kv">
                <div>
                  <dt>値引き前</dt>
                  <dd>月 {formatYen(shien.before)}円</dd>
                </div>
                <div>
                  <dt>値引き後</dt>
                  <dd>
                    <strong>月 {formatYen(shien.after)}円</strong>（−{formatYen(shien.discount)}円）
                  </dd>
                </div>
              </dl>
              <p className="hint">
                {formatKwh(totals.kwhMonth)}kWh × {discount.lowVoltage.toFixed(1)}円 ＝ {formatYen(shien.discount)}円を引いた額です。
                この値引きが載る請求書は、原則 {formatYearMonth(billingMonthFor(usageMonth))}分です（検針日によって1か月ずれることがあります）。申請は不要です。
              </p>
            </div>
          )}
          {phase === 'ended' && (
            <p className="hint">{shienEndedNotice()}</p>
          )}

          <div className="panel">
            <div style={{ fontWeight: 700, marginBottom: 6 }}>内訳（1か月・大きい順）</div>
            <div style={{ display: 'grid', gap: 6 }}>
              {totals.breakdown.map((b) => (
                <div key={rows[b.index].id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, ...small }}>
                    <span>{labelOf(rows[b.index])}</span>
                    <span>
                      {formatYen(b.perMonth)}円（{Math.round(b.share * 100)}%）
                    </span>
                  </div>
                  <div style={{ background: 'var(--border)', borderRadius: 4, height: 10 }} aria-hidden="true">
                    <div style={{ width: `${Math.max(1, b.share * 100)}%`, background: 'var(--accent)', borderRadius: 4, height: 10 }} />
                  </div>
                </div>
              ))}
            </div>
            {totals.rowsRoundedSum !== totals.perMonth && (
              <p className="hint">行ごとの額は1円未満を四捨五入しているため、合計と1円ほどずれることがあります（合計は丸める前の値を足してから四捨五入）。</p>
            )}
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>家電</th>
                  <th>1回／1時間</th>
                  <th>1日</th>
                  <th>1か月</th>
                  <th>1年</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const c = costs[i];
                  return (
                    <tr key={r.id}>
                      <td style={{ textAlign: 'left' }}>
                        {labelOf(r)}
                        {n(r.count) > 1 ? ` ×${n(r.count)}` : ''}
                      </td>
                      <td>{c.perUnit === null ? '—' : `${r.timeUnit === 'use' ? '1回' : '1時間'} ${formatSmallYen(c.perUnit)}円`}</td>
                      <td>{formatSmallYen(c.perDay)}円</td>
                      <td>
                        {formatYen(c.perMonth)}円<br />
                        <span style={small}>{formatKwh(c.kwhMonth)}kWh</span>
                      </td>
                      <td>{formatYen(c.perYear)}円</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="hint">
            電気代 = W ÷ 1000 × 時間 × 単価（{formatSmallYen(unitPrice)}円/kWh）。年間消費電力量の家電は kWh/年 × 単価 ÷ 12 か月。
            この画面のURLをコピーすると、家電の行と単価をそのまま共有できます。
          </p>
        </div>
      )}
    </div>
  );
}
