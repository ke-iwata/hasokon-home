'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { trackToolUse } from '@/lib/analytics';
import { parseDate, type DateParts } from '@/lib/date-parts';
import { isPublicTool } from '@/lib/registry';
import {
  brokerageMessage,
  calcShokiHiyo,
  GUARANTEE_RATE_MAX,
  MONTHS_MAX,
  MONTHS_STEP,
  shiftedTotals,
  TAX_CLASS_LABEL,
  type BrokerageCheck,
  type MonthsOrYen,
  type PrepayMode,
  type RateOrYen,
  type ShokiInput,
} from '@/lib/shoki-hiyo';

/*
 * 賃貸の初期費用 計算機のUI。計算は lib/shoki-hiyo.ts の純関数を呼ぶだけ。
 * 仕様: docs/features/hikkoshi-shoki-hiyo.md
 *
 * - 入力はどこにも送らず、URL のクエリにも載せない
 * - tool_use は action 名だけ（calc・fee-over-055・fee-over-11）。金額・日付は送らない
 * - 幅 360px で横にはみ出さないよう、内訳は表ではなく「項目　金額」＋小さな字の2段で並べる
 */

const SLUG = 'shoki-hiyo';

const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;
const md = (p: DateParts) => `${p.month}/${p.day}`;

/** 空欄は null、数でなければ NaN */
function parseNum(s: string): number | null {
  const t = s.replace(/[,，\s]/g, '');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

const radioRow: React.CSSProperties = { display: 'flex', gap: 16, flexWrap: 'wrap' };
const inlineLabel: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6 };

const MONTH_OPTIONS = Array.from({ length: MONTHS_MAX / MONTHS_STEP + 1 }, (_, i) => i * MONTHS_STEP);

/** 敷金・礼金：月数か金額を選ぶ欄 */
function MonthsOrYenField({
  label,
  name,
  mode,
  onMode,
  months,
  onMonths,
  amount,
  onAmount,
}: {
  label: string;
  name: string;
  mode: 'months' | 'yen';
  onMode: (m: 'months' | 'yen') => void;
  months: number;
  onMonths: (m: number) => void;
  amount: string;
  onAmount: (s: string) => void;
}) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div style={radioRow}>
        <label style={inlineLabel}>
          <input type="radio" name={`${name}-mode`} checked={mode === 'months'} onChange={() => onMode('months')} />
          月数
        </label>
        <label style={inlineLabel}>
          <input type="radio" name={`${name}-mode`} checked={mode === 'yen'} onChange={() => onMode('yen')} />
          金額
        </label>
      </div>
      {mode === 'months' ? (
        <select aria-label={`${label}の月数`} value={months} onChange={(e) => onMonths(Number(e.target.value))} style={{ marginTop: 6 }}>
          {MONTH_OPTIONS.map((m) => (
            <option key={m} value={m}>
              家賃の{m}か月分
            </option>
          ))}
        </select>
      ) : (
        <input
          aria-label={`${label}の金額（円）`}
          type="number"
          inputMode="numeric"
          min={0}
          step={1000}
          value={amount}
          onChange={(e) => onAmount(e.target.value)}
          placeholder="円"
          style={{ marginTop: 6 }}
        />
      )}
    </div>
  );
}

/** 仲介手数料の比べの帯。線と見積もりの印の下に、数字の文字でも同じことを書く（色だけに頼らない） */
function BrokerageBand({ b }: { b: BrokerageCheck }) {
  if (b.quote === null) return null;
  const max = Math.max(b.capTotal, b.quote) * 1.15 || 1;
  const pct = (n: number) => `${Math.min(100, (n / max) * 100)}%`;
  const message = brokerageMessage(b.status);
  return (
    <div style={{ margin: '14px 0 0' }} data-brokerage-band>
      <p style={{ margin: '0 0 6px', fontWeight: 700 }}>仲介手数料：見積もりと告示の上限</p>
      <div
        aria-hidden="true"
        style={{ position: 'relative', height: 28, borderRadius: 6, background: 'var(--accent-soft)', border: '1px solid var(--border)' }}
      >
        <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: pct(b.quote), background: 'var(--accent)', opacity: 0.35, borderRadius: 6 }} />
        {[b.capOneSide, b.capTotal].map((cap, i) => (
          <div
            key={cap + '-' + i}
            style={{ position: 'absolute', left: pct(cap), top: -4, bottom: -4, borderLeft: `2px ${i === 0 ? 'dashed' : 'solid'} var(--text)` }}
          />
        ))}
      </div>
      <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0 0', display: 'grid', gap: 2, fontSize: 'var(--fs-sm)' }}>
        <li>
          上限（承諾なし・借主から）：<strong>{yen(b.capOneSide)}</strong>（家賃の0.55か月分。破線）
        </li>
        <li>
          上限（承諾あり・貸主と借主の合計）：<strong>{yen(b.capTotal)}</strong>（家賃の1.1か月分。実線）
        </li>
        <li>
          見積もり：<strong>{yen(b.quote)}</strong>（塗りの部分）
        </li>
      </ul>
      {message && (
        <p style={{ margin: '8px 0 0' }}>
          <strong>{message}</strong>
        </p>
      )}
      <p className="hint" style={{ margin: '6px 0 0' }}>
        上限は家賃（賃料）だけを基準にしています。共益費・管理費も含めて数えると、承諾なし {yen(b.capOneSideWithFee)}／合計 {yen(b.capTotalWithFee)} です。
      </p>
    </div>
  );
}

export default function Calculator() {
  const [rentStr, setRentStr] = useState('');
  const [feeStr, setFeeStr] = useState('0');
  const [dateStr, setDateStr] = useState('');
  const [depositMode, setDepositMode] = useState<'months' | 'yen'>('months');
  const [depositMonths, setDepositMonths] = useState(1);
  const [depositYen, setDepositYen] = useState('');
  const [keyMode, setKeyMode] = useState<'months' | 'yen'>('months');
  const [keyMonths, setKeyMonths] = useState(1);
  const [keyYen, setKeyYen] = useState('');
  const [quoteStr, setQuoteStr] = useState('');
  const [prepay, setPrepay] = useState<PrepayMode>('next-month');
  const [guaranteeMode, setGuaranteeMode] = useState<'rate' | 'yen'>('yen');
  const [guaranteeStr, setGuaranteeStr] = useState('');
  const [insuranceStr, setInsuranceStr] = useState('');
  const [keyChangeStr, setKeyChangeStr] = useState('');
  const [keyChangeTaxable, setKeyChangeTaxable] = useState(true);
  const [otherStr, setOtherStr] = useState('');
  const [otherTaxable, setOtherTaxable] = useState(true);

  const rent = parseNum(rentStr);
  const fee = parseNum(feeStr) ?? 0;
  const moveIn = parseDate(dateStr);
  const quote = parseNum(quoteStr);
  const guaranteeNum = parseNum(guaranteeStr);
  const insurance = parseNum(insuranceStr);
  const keyChange = parseNum(keyChangeStr);
  const other = parseNum(otherStr);

  const deposit: MonthsOrYen =
    depositMode === 'months' ? { kind: 'months', months: depositMonths } : { kind: 'yen', yen: parseNum(depositYen) ?? 0 };
  const keyMoney: MonthsOrYen =
    keyMode === 'months' ? { kind: 'months', months: keyMonths } : { kind: 'yen', yen: parseNum(keyYen) ?? 0 };
  const guarantee: RateOrYen | null =
    guaranteeNum === null ? null : guaranteeMode === 'rate' ? { kind: 'rate', percent: guaranteeNum } : { kind: 'yen', yen: guaranteeNum };

  const input: ShokiInput | null =
    rent !== null && moveIn
      ? {
          rent,
          fee,
          moveIn,
          deposit,
          keyMoney,
          brokerageQuote: quote,
          prepay,
          guarantee,
          insurance,
          keyChange: keyChange === null ? null : { yen: keyChange, taxable: keyChangeTaxable },
          other: other === null ? null : { yen: other, taxable: otherTaxable },
        }
      : null;
  const r = input ? calcShokiHiyo(input) : null;
  const shifted = input && r ? shiftedTotals(input) : null;

  // 計測：計算1回目と、見積もりが上限を超えたとき（それぞれ状態が変わったときだけ）。値は送らない
  const calcSent = useRef(false);
  const lastStatus = useRef<string>('none');
  const status = r?.brokerage.status ?? 'none';
  useEffect(() => {
    if (r && !calcSent.current) {
      calcSent.current = true;
      trackToolUse(SLUG, 'calc');
    }
  }, [r]);
  useEffect(() => {
    if (status === lastStatus.current) return;
    lastStatus.current = status;
    if (status === 'over-055') trackToolUse(SLUG, 'fee-over-055');
    if (status === 'over-11') trackToolUse(SLUG, 'fee-over-11');
  }, [status]);

  const showHiwari = isPublicTool('hiwari-keisan');
  const showJusho = isPublicTool('jusho-henko-toki');

  return (
    <>
      <div className="card">
        <div className="field-row">
          <div className="field">
            <label>
              家賃（月額・円）
              <input type="number" inputMode="numeric" min={1} step={1000} value={rentStr} onChange={(e) => setRentStr(e.target.value)} placeholder="例：80000" />
            </label>
          </div>
          <div className="field">
            <label>
              共益費・管理費（月額・円）
              <input type="number" inputMode="numeric" min={0} step={500} value={feeStr} onChange={(e) => setFeeStr(e.target.value)} />
            </label>
          </div>
        </div>
        <div className="field">
          <label>
            入居日（家賃が発生する日）
            <input type="date" value={dateStr} onChange={(e) => setDateStr(e.target.value)} />
          </label>
        </div>
        <div className="field-row">
          <MonthsOrYenField
            label="敷金"
            name="deposit"
            mode={depositMode}
            onMode={setDepositMode}
            months={depositMonths}
            onMonths={setDepositMonths}
            amount={depositYen}
            onAmount={setDepositYen}
          />
          <MonthsOrYenField
            label="礼金"
            name="key-money"
            mode={keyMode}
            onMode={setKeyMode}
            months={keyMonths}
            onMonths={setKeyMonths}
            amount={keyYen}
            onAmount={setKeyYen}
          />
        </div>
        <div className="field">
          <span className="field-label">前家賃の扱い（契約書・見積書の書き方に合わせる）</span>
          <div style={radioRow}>
            <label style={inlineLabel}>
              <input type="radio" name="prepay" checked={prepay === 'next-month'} onChange={() => setPrepay('next-month')} />
              翌月分まで
            </label>
            <label style={inlineLabel}>
              <input type="radio" name="prepay" checked={prepay === 'prorate-only'} onChange={() => setPrepay('prorate-only')} />
              入居月の日割りだけ
            </label>
          </div>
        </div>
        <div className="field">
          <label>
            仲介手数料（見積もりの額・税込み。任意）
            <input type="number" inputMode="numeric" min={0} step={1000} value={quoteStr} onChange={(e) => setQuoteStr(e.target.value)} placeholder="入れると告示の上限と比べます" />
          </label>
        </div>
        <div className="field">
          <span className="field-label">保証会社の初回保証料（任意）</span>
          <div style={radioRow}>
            <label style={inlineLabel}>
              <input type="radio" name="guarantee-mode" checked={guaranteeMode === 'yen'} onChange={() => setGuaranteeMode('yen')} />
              金額
            </label>
            <label style={inlineLabel}>
              <input type="radio" name="guarantee-mode" checked={guaranteeMode === 'rate'} onChange={() => setGuaranteeMode('rate')} />
              率（家賃＋共益費の%）
            </label>
          </div>
          <input
            aria-label={guaranteeMode === 'rate' ? '保証料の率（%）' : '保証料の金額（円）'}
            type="number"
            inputMode="decimal"
            min={0}
            max={guaranteeMode === 'rate' ? GUARANTEE_RATE_MAX : undefined}
            value={guaranteeStr}
            onChange={(e) => setGuaranteeStr(e.target.value)}
            placeholder="見積書の額を入れる"
            style={{ marginTop: 6 }}
          />
          <p className="hint" style={{ margin: '4px 0 0' }}>
            入れたときだけ合計に足します。
          </p>
        </div>
        <div className="field">
          <label>
            火災保険（家財）（円・任意）
            <input type="number" inputMode="numeric" min={0} step={1000} value={insuranceStr} onChange={(e) => setInsuranceStr(e.target.value)} />
          </label>
        </div>
        <div className="field-row">
          <div className="field">
            <label>
              鍵交換（円・税込み・任意）
              <input type="number" inputMode="numeric" min={0} step={1000} value={keyChangeStr} onChange={(e) => setKeyChangeStr(e.target.value)} />
            </label>
            <label style={{ ...inlineLabel, marginTop: 4 }}>
              <input type="checkbox" checked={keyChangeTaxable} onChange={(e) => setKeyChangeTaxable(e.target.checked)} />
              消費税がかかる（既定）
            </label>
          </div>
          <div className="field">
            <label>
              その他（クリーニング・消毒など。円・税込み・任意）
              <input type="number" inputMode="numeric" min={0} step={1000} value={otherStr} onChange={(e) => setOtherStr(e.target.value)} />
            </label>
            <label style={{ ...inlineLabel, marginTop: 4 }}>
              <input type="checkbox" checked={otherTaxable} onChange={(e) => setOtherTaxable(e.target.checked)} />
              消費税がかかる（既定）
            </label>
          </div>
        </div>

        {!r && (
          <p className="hint">
            家賃（1〜1,000万円の整数）と入居日を入れると計算します。金額は0以上の整数、保証料の率は0〜{GUARANTEE_RATE_MAX}%で入れてください。
          </p>
        )}
        {r && input && (
          <div className="panel" aria-live="polite">
            <div className="metric">
              <span className="label">契約時に払う額の目安</span>
              <span className="value">{r.total.toLocaleString('ja-JP')}</span>
              <span className="unit">円</span>
            </div>
            <p style={{ margin: '4px 0 0' }}>
              うち<strong>戻る見込みのあるお金（敷金） {yen(r.refundable)}</strong>・戻らないお金 {yen(r.nonRefundable)}／家賃の
              <strong>{r.monthsOfRent.toFixed(1)}か月分</strong>
              {r.taxTotal > 0 && <>／うち消費税 {yen(r.taxTotal)}</>}
            </p>

            <ul style={{ listStyle: 'none', padding: 0, margin: '14px 0 0' }} data-cost-rows>
              {r.rows.map((x) => (
                <li key={x.id} style={{ padding: '8px 0', borderTop: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 600 }}>{x.label}</span>
                    <span style={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{yen(x.amount)}</span>
                  </div>
                  <div className="hint" style={{ margin: '2px 0 0', overflowWrap: 'anywhere' }}>
                    {x.formula}・{TAX_CLASS_LABEL[x.tax]}
                    {x.taxAmount > 0 && <>（うち消費税 {yen(x.taxAmount)}）</>}
                    {x.refundable && <>・戻る見込みあり</>}
                  </div>
                </li>
              ))}
            </ul>
            {input.brokerageQuote === null && (
              <p className="hint" style={{ margin: '8px 0 0' }}>
                仲介手数料は入れていないので合計に入っていません。告示の上限は、承諾がなければ借主から {yen(r.brokerage.capOneSide)}（家賃の0.55か月分）です。
              </p>
            )}
            <p className="hint" style={{ margin: '8px 0 0' }}>
              敷金は戻る前提のお金ですが、<strong>契約に敷引き・償却の定めがあれば、その分は戻りません</strong>。未払い賃料や原状回復の費用も差し引かれます。
            </p>

            <BrokerageBand b={r.brokerage} />

            {shifted && (
              <div style={{ margin: '16px 0 0' }}>
                <p style={{ margin: '0 0 6px', fontWeight: 700 }}>入居日を月末にずらすと</p>
                <div style={{ display: 'grid', gap: 8 }}>
                  {shifted.map((s) => (
                    <div key={s.id} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '8px 12px' }}>
                      <div style={{ fontSize: 'var(--fs-sm)' }}>
                        {s.label}（{s.date.year}/{md(s.date)}）
                      </div>
                      <div style={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{yen(s.total)}</div>
                    </div>
                  ))}
                </div>
                <p className="hint" style={{ margin: '6px 0 0' }}>
                  前家賃（{prepay === 'next-month' ? '翌月分まで' : '入居月の日割りだけ'}）の扱いはそのままで、入居日だけを変えた合計です。実際に払う家賃の総額は住む期間で決まります。
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {r && (showHiwari || showJusho) && (
        <section data-next-step style={{ margin: '20px 0 32px' }} aria-labelledby="next-step-heading-shoki-hiyo">
          <h2 id="next-step-heading-shoki-hiyo" style={{ fontSize: '1.05rem', margin: '0 0 10px' }}>
            次を計算する
          </h2>
          <ul
            style={{
              listStyle: 'none',
              margin: 0,
              padding: 0,
              display: 'grid',
              gap: 8,
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))',
            }}
          >
            {showHiwari && (
              <li>
                <Link className="tool-card" href="/hiwari-keisan/" style={{ minHeight: 44 }}>
                  <span className="name">日割り計算で、30日割・365日割と比べる</span>
                </Link>
              </li>
            )}
            {showJusho && (
              <li>
                <Link className="tool-card" href="/jusho-henko-toki/" style={{ minHeight: 44 }}>
                  <span className="name">住所変更（登記）の期限を見る</span>
                </Link>
              </li>
            )}
          </ul>
        </section>
      )}
    </>
  );
}
