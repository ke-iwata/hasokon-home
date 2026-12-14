'use client';

import { Fragment, useEffect, useRef, useState, type CSSProperties } from 'react';
import { trackToolUse } from '@/lib/analytics';
import { formatDate } from '@/lib/date-parts';
import {
  AMOUNT_MIN,
  DUE_PRESETS,
  PRINCIPAL_RULE,
  TAX_KIND_LABEL,
  calcEntai,
  periodLabel,
  shiftDays,
  shiftMonths,
  type TaxKind,
} from '@/lib/entaizei';

/**
 * 延滞税・延滞金 計算機の UI。ロジックは lib/entaizei.ts。
 * 仕様: docs/features/entaizei-entaikin-keisan.md
 */

const fmtYen = (yen: number) => `${yen.toLocaleString('ja-JP')}円`;
const fmtRate = (pct: number) => `${pct.toFixed(1)}%`;
const fmtDateJa = (iso: string) => `${Number(iso.slice(0, 4))}年${Number(iso.slice(5, 7))}月${Number(iso.slice(8, 10))}日`;

const chipButton = (active: boolean): CSSProperties => ({
  cursor: 'pointer',
  padding: '6px 12px',
  minHeight: 36,
  borderColor: active ? 'var(--accent)' : undefined,
  background: active ? 'var(--accent-soft)' : undefined,
  color: active ? 'var(--text)' : undefined,
});

/** 静的書き出しの描画で使う納付日。マウント後に「今日」へ差し替える */
const DEFAULT_PAY = '2027-01-15';

const KIND_OPTIONS: { value: TaxKind; label: string }[] = [
  { value: 'kokuzei', label: '国税（所得税・消費税・相続税など）' },
  { value: 'chihozei', label: '地方税（住民税・自動車税・固定資産税・軽自動車税・国保税など）' },
];

export default function Calculator() {
  const [kind, setKind] = useState<TaxKind>('chihozei');
  const [principal, setPrincipal] = useState('43500');
  const [due, setDue] = useState('2026-06-01');
  const [pay, setPay] = useState(DEFAULT_PAY);
  const calcSent = useRef(false);

  /** 計算した、は1回の訪問で1回だけ数える */
  const trackCalc = () => {
    if (calcSent.current) return;
    calcSent.current = true;
    trackToolUse('entaizei', 'calc');
  };

  useEffect(() => {
    const now = new Date();
    const today = formatDate({ year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() });
    setPay((cur) => (cur === DEFAULT_PAY ? today : cur));
  }, []);

  const p = Number(principal);
  const r = calcEntai(kind, principal === '' ? Number.NaN : p, due, pay);
  const label = TAX_KIND_LABEL[kind];
  const rule = PRINCIPAL_RULE[kind];

  const later = [
    { label: '1週間後に払うと', date: shiftDays(pay, 7) },
    { label: '1か月後に払うと', date: shiftMonths(pay, 1) },
  ].map((x) => ({ ...x, r: x.date ? calcEntai(kind, p, due, x.date) : null }));

  return (
    <div className="card">
      <div style={{ display: 'grid', gap: 14 }}>
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend style={{ fontWeight: 700, marginBottom: 6 }}>税の種類</legend>
          {KIND_OPTIONS.map((o) => (
            <label
              key={o.value}
              style={{ fontWeight: 400, display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 4 }}
            >
              <input
                type="radio"
                name="entaizei-kind"
                value={o.value}
                checked={kind === o.value}
                onChange={() => {
                  setKind(o.value);
                  trackToolUse('entaizei', 'select-kind');
                }}
                style={{ width: 'auto', marginTop: 4 }}
              />
              <span>{o.label}</span>
            </label>
          ))}
          <p className="hint" style={{ margin: '4px 0 0' }}>
            国保料（「料」）は市区町村の条例によるため対象外です
          </p>
          {kind === 'kokuzei' && (
            <p className="hint" style={{ margin: '4px 0 0', color: '#b45309' }}>
              期限後申告・修正申告の場合は対象外です（延滞税は法定納期限の翌日から、低い割合の2か月は申告した日の翌日から数えるため、ここでは正しく出せません）
            </p>
          )}
        </fieldset>

        <label>
          本税の額（円）
          <input
            type="number"
            inputMode="numeric"
            min={0}
            step={100}
            value={principal}
            onChange={(e) => setPrincipal(e.target.value)}
            onBlur={trackCalc}
          />
          <span className="hint" style={{ display: 'block', fontWeight: 400, marginTop: 4 }}>
            延滞税・延滞金そのものや加算税は含めません
          </span>
        </label>

        <div>
          <label htmlFor="entaizei-due">納期限</label>
          <input
            id="entaizei-due"
            type="date"
            value={due}
            max="2100-12-31"
            onChange={(e) => setDue(e.target.value)}
            onBlur={trackCalc}
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
            {DUE_PRESETS.map((d) => (
              <button
                key={d.date + d.label}
                type="button"
                className="chip"
                style={chipButton(due === d.date && kind === d.kind)}
                aria-pressed={due === d.date && kind === d.kind}
                onClick={() => {
                  setDue(d.date);
                  setKind(d.kind);
                  trackToolUse('entaizei', 'preset-due');
                }}
              >
                {d.label}
              </button>
            ))}
          </div>
          {DUE_PRESETS.some((d) => d.note && d.date === due && d.kind === kind) && (
            <p className="hint" style={{ margin: '4px 0 0' }}>
              {DUE_PRESETS.find((d) => d.note && d.date === due && d.kind === kind)!.note}
            </p>
          )}
          <p className="hint" style={{ margin: '4px 0 0' }}>
            納税通知書の各期の納期限を入れてください。分割（期別）で払う税は<strong>期ごとに1回ずつ</strong>計算します
          </p>
        </div>

        <div>
          <label htmlFor="entaizei-pay">納付する日</label>
          <input
            id="entaizei-pay"
            type="date"
            value={pay}
            max="2100-12-31"
            onChange={(e) => setPay(e.target.value)}
            onBlur={trackCalc}
          />
        </div>
      </div>

      <div className="panel" style={{ marginTop: 18, textAlign: 'center' }} aria-live="polite">
        {r.status === 'invalid' && <div>本税の額・納期限・納付する日を入れてください</div>}
        {r.status === 'notDue' && (
          <div style={{ fontSize: 'var(--fs-lg)', fontWeight: 800, color: 'var(--accent)' }}>
            {label}はかかりません
          </div>
        )}
        {r.status === 'unregistered' && (
          <div>
            {r.year}年の割合はまだ登録されていません（毎年12月に財務大臣が告示）。登録されている年だけで計算すると少なく見えるため、計算していません
          </div>
        )}
        {r.status === 'ok' && (
          <>
            <div style={{ fontSize: 'var(--fs-sm)', color: 'var(--muted)' }}>{label}の見込み額</div>
            <div style={{ fontSize: 'var(--fs-xl)', fontWeight: 800, color: 'var(--accent)' }}>{fmtYen(r.total)}</div>
            {r.daysUntilHigh !== null && r.nextHighRate !== null && (
              <div style={{ fontSize: 'var(--fs-sm)' }}>
                この納付日なら、あと{r.daysUntilHigh}日で高い割合（{fmtRate(r.nextHighRate)}）の期間に入ります（
                {fmtDateJa(r.lowEnd)}まで低い割合）
              </div>
            )}
          </>
        )}
      </div>

      {r.status === 'ok' && (
        <>
          <table style={{ width: '100%', fontSize: 'var(--fs-sm)' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left' }}>期間</th>
                <th>日数</th>
                <th>割合</th>
                <th>額</th>
              </tr>
            </thead>
            <tbody>
              {r.rows.map((row, i) => (
                <Fragment key={row.from}>
                  {(i === 0 || r.rows[i - 1].year !== row.year) && (
                    <tr>
                      <th colSpan={4} style={{ textAlign: 'left' }}>
                        {row.year}年
                      </th>
                    </tr>
                  )}
                  <tr>
                    <td style={{ textAlign: 'left' }}>{periodLabel(row.from, row.to)}</td>
                    <td>{row.days}日</td>
                    <td>{fmtRate(row.rate)}</td>
                    <td>{fmtYen(row.amount)}</td>
                  </tr>
                </Fragment>
              ))}
              <tr>
                <td style={{ textAlign: 'left' }}>合計</td>
                <td>{r.rows.reduce((a, x) => a + x.days, 0)}日</td>
                <td />
                <td>{fmtYen(r.rawTotal)}</td>
              </tr>
            </tbody>
          </table>

          <ul style={{ fontSize: 'var(--fs-sm)', margin: '8px 0', paddingLeft: '1.2em' }}>
            <li>
              本税 {fmtYen(r.principal)} → 計算の基 {fmtYen(r.basePrincipal)}（{fmtYen(rule.unit)}未満切捨て
              {r.belowPrincipalMin && `。${fmtYen(rule.min)}未満なので${label}はかかりません`}）
            </li>
            <li>
              合計 {fmtYen(r.rawTotal)} → {fmtYen(r.total)}（100円未満切捨て
              {r.belowAmountMin && `。${fmtYen(AMOUNT_MIN)}未満なので全額切捨て`}）
            </li>
          </ul>

          <table style={{ width: '100%', fontSize: 'var(--fs-sm)' }}>
            <tbody>
              {later.map((x) => (
                <tr key={x.label}>
                  <td style={{ textAlign: 'left' }}>
                    {x.label}
                    {x.date && <span style={{ color: 'var(--muted)' }}>（{fmtDateJa(x.date)}）</span>}
                  </td>
                  <td>
                    {x.r?.status === 'ok'
                      ? fmtYen(x.r.total)
                      : x.r?.status === 'unregistered'
                        ? `${x.r.year}年の割合は未登録`
                        : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <div className="note">
        一般的な計算の見込みです。自治体によっては期間ごとの端数の扱いが違い、数円〜100円ずれることがあります。正確な額は納付書・窓口で確かめてください。納税の猶予・減免・一部を先に納めた場合・期限後申告などの個別の事情で額は変わります。該当しそうなときは税務署・市区町村の窓口へ相談してください。
      </div>
    </div>
  );
}
