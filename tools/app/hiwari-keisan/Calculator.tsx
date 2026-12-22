'use client';

import { useState } from 'react';
import { trackToolUse } from '@/lib/analytics';
import { formatDate, parseDate, WEEKDAY_LABELS, dayOfWeek, type DateParts } from '@/lib/date-parts';
import {
  calcMonthlyFee,
  calcRent,
  calcSalary,
  calcYearlyFee,
  canUse366,
  DEFAULT_ANNUAL_HOLIDAYS,
  HOLIDAY_PRESETS,
  type CalendarDay,
  type ClosingDay,
  type FeeEvent,
  type HolidayRule,
  type MethodRow,
  type RentEvent,
  type SalaryEvent,
} from '@/lib/hiwari-keisan';
import { HOLIDAY_LAST_YEAR } from '@/lib/nissu-keisan';
import { ROUNDINGS, type Rounding } from '@/lib/rounding';

/*
 * 日割り計算のUI。計算は lib/hiwari-keisan.ts の純関数を呼ぶだけ。
 * 仕様: docs/features/hiwari-keisan.md
 *
 * - 入力はどこにも送らず、URL のクエリにも載せない（家賃・月給は共有したくない人が多い）
 * - tool_use は「タブ名と方式の数」だけを送る。金額・日付は送らない
 * - カレンダーは表示専用（タップで日付を変えない。入力の入り口を1本にするため）
 */

const SLUG = 'hiwari-keisan';

type Tab = 'rent' | 'salary' | 'fee';

const TABS: [Tab, string][] = [
  ['rent', '家賃'],
  ['salary', '給与'],
  ['fee', '月額料金'],
];

const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;
const md = (p: DateParts) => `${p.month}/${p.day}`;
const toInt = (s: string) => {
  const n = Number(s.replace(/[,，\s]/g, ''));
  return Number.isFinite(n) ? Math.floor(n) : NaN;
};

const tabStyle = (active: boolean): React.CSSProperties => ({
  flex: '1 1 0',
  minHeight: 44,
  padding: '8px 10px',
  borderRadius: 8,
  border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
  background: active ? 'var(--accent-soft)' : 'var(--surface)',
  color: 'var(--text)',
  fontSize: 'var(--fs-sm)',
  fontWeight: 700,
  cursor: 'pointer',
});

const radioRow: React.CSSProperties = { display: 'flex', gap: 16, flexWrap: 'wrap' };
const inlineLabel: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6 };

function RoundingSelect({ value, onChange }: { value: Rounding; onChange: (r: Rounding) => void }) {
  return (
    <div className="field">
      <label>
        1円未満の端数
        <select value={value} onChange={(e) => onChange(e.target.value as Rounding)}>
          {ROUNDINGS.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
              {r.id === 'floor' ? '（既定）' : ''}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/** 方式ごとの表。一番安い・高い行に印を付けない（どれが正しいかは契約で決まる） */
function MethodTable({
  rows,
  base,
  caption,
  extra,
}: {
  rows: MethodRow[];
  /** 式に出す元の額 */
  base: number;
  caption: string;
  /** 式のあとに足す説明（「＋管理費 5,000円」など） */
  extra?: string;
}) {
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%' }}>
        <caption style={{ captionSide: 'top', textAlign: 'left', padding: '4px 0', fontWeight: 700 }}>
          {caption}
        </caption>
        <thead>
          <tr>
            <th scope="col">方式</th>
            <th scope="col" style={{ textAlign: 'right' }}>
              金額
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <th scope="row" style={{ fontWeight: 600 }}>
                {r.label}
                <div className="hint" style={{ fontWeight: 400 }}>
                  {yen(base)}{r.multiplier ? ` × ${r.multiplier}` : ''} × {r.numeratorDays}日 ÷ {r.denominatorLabel}
                  {extra}
                </div>
              </th>
              <td style={{ textAlign: 'right', fontWeight: 800, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                {yen(r.amount)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Spread({ value }: { value: number }) {
  if (value <= 0) return null;
  return (
    <p style={{ margin: '8px 0 0' }}>
      方式によって<strong>最大 {yen(value)} の差</strong>があります。どの方式かは契約・規程で決まります。
    </p>
  );
}

// ---------------------------------------------------------------- 家賃

function RentTab() {
  const [rentStr, setRentStr] = useState('80000');
  const [feeStr, setFeeStr] = useState('0');
  const [prorateFee, setProrateFee] = useState(true);
  const [event, setEvent] = useState<RentEvent>('move-in');
  const [dateStr, setDateStr] = useState('2026-12-10');
  const [rounding, setRounding] = useState<Rounding>('floor');
  const [use366, setUse366] = useState(false);
  const [prepay, setPrepay] = useState(false);

  const date = parseDate(dateStr);
  const rent = toInt(rentStr);
  const fee = feeStr.trim() === '' ? 0 : toInt(feeStr);
  const leap = date ? canUse366(date) : false;
  const r = date
    ? calcRent({
        rent,
        fee,
        prorateFee,
        event,
        date,
        rounding,
        yearDays: leap && use366 ? 366 : 365,
        prepayNextMonth: prepay,
      })
    : null;

  const track = () => {
    if (r) trackToolUse(SLUG, `rent-methods-${r.rows.length}`);
  };

  return (
    <div role="tabpanel">
      <div className="field-row">
        <div className="field">
          <label>
            家賃（月額・円）
            <input type="number" inputMode="numeric" min={0} step={1000} value={rentStr} onChange={(e) => setRentStr(e.target.value)} onBlur={track} />
          </label>
        </div>
        <div className="field">
          <label>
            管理費・共益費（月額・円）
            <input type="number" inputMode="numeric" min={0} step={500} value={feeStr} onChange={(e) => setFeeStr(e.target.value)} onBlur={track} />
          </label>
        </div>
      </div>
      <div className="field">
        <label style={inlineLabel}>
          <input type="checkbox" checked={prorateFee} onChange={(e) => setProrateFee(e.target.checked)} />
          管理費・共益費も日割りする（外すと1か月分をそのまま足します）
        </label>
      </div>
      <div className="field">
        <span className="field-label">日割りするのは</span>
        <div style={radioRow}>
          <label style={inlineLabel}>
            <input type="radio" name="rent-event" checked={event === 'move-in'} onChange={() => setEvent('move-in')} />
            入居した月
          </label>
          <label style={inlineLabel}>
            <input type="radio" name="rent-event" checked={event === 'move-out'} onChange={() => setEvent('move-out')} />
            退去する月
          </label>
        </div>
      </div>
      <div className="field">
        <label>
          {event === 'move-in' ? '入居日' : '退去日'}
          <input type="date" value={dateStr} onChange={(e) => setDateStr(e.target.value)} onBlur={track} />
        </label>
      </div>
      <RoundingSelect value={rounding} onChange={setRounding} />
      {leap && (
        <div className="field">
          <label style={inlineLabel}>
            <input type="checkbox" checked={use366} onChange={(e) => setUse366(e.target.checked)} />
            うるう年なので、365日割の分母を366日にする
          </label>
        </div>
      )}
      {event === 'move-in' && (
        <div className="field">
          <label style={inlineLabel}>
            <input type="checkbox" checked={prepay} onChange={(e) => setPrepay(e.target.checked)} />
            翌月分の家賃も一緒に払う（入居が月の後半のときによくある前払い）
          </label>
        </div>
      )}

      {!date && <p className="hint">日付を入れてください。</p>}
      {date && !r && <p className="hint">金額は0以上の整数（1億円まで）で入れてください。</p>}
      {r && (
        <div className="panel">
          <p style={{ margin: '0 0 8px' }}>
            <strong>
              {r.days}日分（{md(r.from)}〜{md(r.to)}）
            </strong>
            ・{r.from.month}月は{r.monthDays}日
          </p>
          <MethodTable
            rows={r.rows}
            base={prorateFee ? rent + fee : rent}
            caption={prorateFee && fee > 0 ? '家賃＋管理費の日割り' : '家賃の日割り'}
            extra={r.fixedFee > 0 ? ` ＋ 管理費 ${yen(r.fixedFee)}` : undefined}
          />
          <Spread value={r.spread} />
          {r.nextMonth > 0 && (
            <div style={{ marginTop: 12 }}>
              <strong>初回に払う家賃の合計</strong>（日割り＋翌月分 {yen(r.nextMonth)}）
              <dl className="kv">
                {r.rows.map((row) => (
                  <div key={row.id}>
                    <dt>{row.label}</dt>
                    <dd>{yen(row.amount + r.nextMonth)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
          <p className="hint" style={{ margin: '10px 0 0' }}>
            どの方式かは<strong>賃貸借契約書</strong>の「日割り」「賃料の支払」の条で確かめてください。日割りしない（1か月分）契約や、退去日が「解約通知から30日後」と決まっている契約もあります。
          </p>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 給与

const CLOSING_OPTIONS: { value: string; label: string }[] = [
  { value: 'end', label: '末日締め' },
  { value: '15', label: '15日締め' },
  { value: '20', label: '20日締め' },
  { value: '25', label: '25日締め' },
  { value: 'custom', label: '任意の日' },
];

function SalaryCalendar({ days, outOfRange }: { days: CalendarDay[]; outOfRange: boolean }) {
  if (days.length === 0) return null;
  const lead = dayOfWeek(days[0].date);
  const cells: (CalendarDay | null)[] = [...Array.from({ length: lead }, () => null), ...days];
  return (
    <figure style={{ margin: '12px 0 0' }}>
      <figcaption className="hint" style={{ marginBottom: 6 }}>
        計算期間のカレンダー（表示だけ。日付は上の入力欄で変えます）：
        <span style={{ ...legend, background: 'var(--accent-soft)', borderColor: 'var(--accent)' }}>出勤日</span>
        <span style={{ ...legend, background: 'var(--surface-2)' }}>休＝休日</span>
        <span style={{ ...legend, ...hatch }}>斜線＝在籍外</span>
      </figcaption>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 3 }} role="table" aria-label="計算期間のカレンダー">
        {WEEKDAY_LABELS.map((w) => (
          <div key={w} role="columnheader" style={{ textAlign: 'center', fontSize: 'var(--fs-xs)', color: 'var(--muted)' }}>
            {w}
          </div>
        ))}
        {cells.map((c, i) =>
          c ? (
            <div
              key={formatDate(c.date)}
              role="cell"
              aria-label={`${c.date.month}月${c.date.day}日 ${c.employed ? (c.work ? '出勤日' : '休日') : '在籍外'}`}
              style={{
                minHeight: 44,
                borderRadius: 6,
                border: `1px solid ${c.employed && c.work ? 'var(--accent)' : 'var(--border)'}`,
                background: c.employed && c.work ? 'var(--accent-soft)' : 'var(--surface-2)',
                ...(c.employed ? {} : hatch),
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 'var(--fs-sm)',
                fontVariantNumeric: 'tabular-nums',
                color: c.employed ? 'var(--text)' : 'var(--muted)',
                lineHeight: 1.2,
              }}
            >
              <span>{c.date.day === 1 || i === lead ? md(c.date) : c.date.day}</span>
              {!c.work && <span style={{ fontSize: 'var(--fs-xs)', fontWeight: 700 }}>休</span>}
            </div>
          ) : (
            <div key={`blank-${i}`} role="cell" />
          )
        )}
      </div>
      {outOfRange && (
        <p className="hint" style={{ margin: '6px 0 0' }}>
          祝日の表が無い年を含むので、カレンダーには祝日の「休」を付けていません（日付と曜日だけ）。
        </p>
      )}
    </figure>
  );
}

const legend: React.CSSProperties = {
  display: 'inline-block',
  marginLeft: 6,
  padding: '0 6px',
  border: '1px solid var(--border)',
  borderRadius: 4,
};
const hatch: React.CSSProperties = {
  backgroundImage:
    'repeating-linear-gradient(135deg, transparent 0 5px, var(--border) 5px 6px)',
};

function SalaryTab() {
  const [salaryStr, setSalaryStr] = useState('300000');
  const [closingSel, setClosingSel] = useState('end');
  const [customClosing, setCustomClosing] = useState('10');
  const [event, setEvent] = useState<SalaryEvent>('join');
  const [dateStr, setDateStr] = useState('2027-01-12');
  const [monthStr, setMonthStr] = useState('2027-01');
  const [absenceStr, setAbsenceStr] = useState('1');
  const [preset, setPreset] = useState('sat-sun-hol');
  const [customWeekdays, setCustomWeekdays] = useState<number[]>([0, 6]);
  const [customHolidays, setCustomHolidays] = useState(true);
  const [yearEnd, setYearEnd] = useState(false);
  const [annualStr, setAnnualStr] = useState(String(DEFAULT_ANNUAL_HOLIDAYS));
  const [rounding, setRounding] = useState<Rounding>('floor');

  const salary = toInt(salaryStr);
  const closing: ClosingDay = closingSel === 'end' ? 'end' : closingSel === 'custom' ? toInt(customClosing) : Number(closingSel);
  const p = HOLIDAY_PRESETS.find((x) => x.id === preset);
  const rule: HolidayRule = p
    ? { ...p.rule, yearEnd }
    : { weekdays: customWeekdays, holidays: customHolidays, yearEnd };
  const date = parseDate(dateStr);
  const monthMatch = /^(\d{4})-(\d{2})$/.exec(monthStr);
  const periodYear = monthMatch ? Number(monthMatch[1]) : undefined;
  const periodMonth = monthMatch ? Number(monthMatch[2]) : undefined;

  const r =
    event === 'absence'
      ? calcSalary({ salary, closing, event, periodYear, periodMonth, absenceDays: toInt(absenceStr), rule, annualHolidays: toInt(annualStr), rounding })
      : date
        ? calcSalary({ salary, closing, event, date, rule, annualHolidays: toInt(annualStr), rounding })
        : null;

  const track = () => {
    if (r) trackToolUse(SLUG, `salary-methods-${r.rows.length}`);
  };

  const label = event === 'join' ? '入社日' : '退職日';

  return (
    <div role="tabpanel">
      <div className="field">
        <label>
          月給（日割りの対象になる手当を含めた額・円）
          <input type="number" inputMode="numeric" min={0} step={1000} value={salaryStr} onChange={(e) => setSalaryStr(e.target.value)} onBlur={track} />
        </label>
      </div>
      <div className="field-row">
        <div className="field">
          <label>
            締め日
            <select value={closingSel} onChange={(e) => setClosingSel(e.target.value)}>
              {CLOSING_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {closingSel === 'custom' && (
          <div className="field">
            <label>
              締め日（1〜28日）
              <input type="number" inputMode="numeric" min={1} max={28} value={customClosing} onChange={(e) => setCustomClosing(e.target.value)} />
            </label>
          </div>
        )}
      </div>
      <div className="field">
        <span className="field-label">計算するのは</span>
        <div style={radioRow}>
          {(
            [
              ['join', '入社した月'],
              ['leave', '退職する月'],
              ['absence', '欠勤控除'],
            ] as const
          ).map(([v, t]) => (
            <label key={v} style={inlineLabel}>
              <input type="radio" name="salary-event" checked={event === v} onChange={() => setEvent(v)} />
              {t}
            </label>
          ))}
        </div>
      </div>
      {event === 'absence' ? (
        <div className="field-row">
          <div className="field">
            <label>
              締める月
              <input type="month" value={monthStr} onChange={(e) => setMonthStr(e.target.value)} onBlur={track} />
            </label>
          </div>
          <div className="field">
            <label>
              欠勤日数
              <input type="number" inputMode="numeric" min={0} max={31} value={absenceStr} onChange={(e) => setAbsenceStr(e.target.value)} onBlur={track} />
            </label>
          </div>
        </div>
      ) : (
        <div className="field">
          <label>
            {label}
            <input type="date" value={dateStr} onChange={(e) => setDateStr(e.target.value)} onBlur={track} />
          </label>
        </div>
      )}
      <div className="field">
        <label>
          休日
          <select value={preset} onChange={(e) => setPreset(e.target.value)}>
            {HOLIDAY_PRESETS.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
                {x.id === 'sat-sun-hol' ? '（既定）' : ''}
              </option>
            ))}
            <option value="custom">曜日を選ぶ</option>
          </select>
        </label>
        {preset === 'custom' && (
          <div style={{ ...radioRow, marginTop: 8 }}>
            {WEEKDAY_LABELS.map((w, i) => (
              <label key={w} style={inlineLabel}>
                <input
                  type="checkbox"
                  checked={customWeekdays.includes(i)}
                  onChange={(e) =>
                    setCustomWeekdays((cur) => (e.target.checked ? [...cur, i] : cur.filter((x) => x !== i)))
                  }
                />
                {w}
              </label>
            ))}
            <label style={inlineLabel}>
              <input type="checkbox" checked={customHolidays} onChange={(e) => setCustomHolidays(e.target.checked)} />
              祝日
            </label>
          </div>
        )}
      </div>
      <div className="field">
        <label style={inlineLabel}>
          <input type="checkbox" checked={yearEnd} onChange={(e) => setYearEnd(e.target.checked)} />
          年末年始（12/29〜1/3）も休み
        </label>
      </div>
      <div className="field">
        <label>
          年間休日数（平均の所定労働日割に使います）
          <input type="number" inputMode="numeric" min={0} max={364} value={annualStr} onChange={(e) => setAnnualStr(e.target.value)} />
        </label>
      </div>
      <RoundingSelect value={rounding} onChange={setRounding} />

      {!r && <p className="hint">月給は0以上の整数、日付・締め日・欠勤日数を正しく入れてください。</p>}
      {r && (
        <div className="panel">
          <p style={{ margin: '0 0 8px' }}>
            計算期間 <strong>{r.period.from.year}/{md(r.period.from)}〜{r.period.to.year}/{md(r.period.to)}</strong>（暦日 {r.periodDays}日
            {r.periodWorkDays !== null && <>・所定労働日 {r.periodWorkDays}日</>}）
            {event !== 'absence' && (
              <>
                <br />
                在籍 {r.employedDays}日{r.employedWorkDays !== null && <>（うち所定労働日 {r.employedWorkDays}日）</>}
              </>
            )}
          </p>
          {r.holidayOutOfRange && (
            <p className="note" style={{ margin: '0 0 8px' }}>
              祝日の表がまだ無い（または無い）年を含む期間です（祝日は内閣府が前年2月ごろに公表。いまは{HOLIDAY_LAST_YEAR}年まで）。祝日を数える方式は出していません。
            </p>
          )}
          {r.rows.length > 0 ? (
            <MethodTable
              rows={r.rows}
              base={salary}
              caption={event === 'absence' ? `${toInt(absenceStr)}日欠勤したときの支給額` : `${event === 'join' ? '入社' : '退職'}した月の支給額`}
            />
          ) : (
            <p className="hint">出せる方式がありません。年間休日数を確かめてください。</p>
          )}
          {r.deductions && r.deductions.length > 0 && (
            <dl className="kv">
              {r.deductions.map((x) => (
                <div key={x.id}>
                  <dt>欠勤控除の額（{x.id === 'work-days' ? '所定労働日割' : '平均の所定労働日割'}）</dt>
                  <dd>{yen(x.amount)}</dd>
                </div>
              ))}
            </dl>
          )}
          <Spread value={r.spread} />
          <SalaryCalendar days={r.calendar} outOfRange={r.holidayOutOfRange} />
          <p className="hint" style={{ margin: '10px 0 0' }}>
            日割りの方法は<strong>就業規則（賃金規程）</strong>の「中途入社・退職者の給与」の条で決まります。法律に一律の決まりはありません。
            社会保険料・住民税は日割りしません（下のよくある質問）。
          </p>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 月額料金

function FeeTab() {
  const [mode, setMode] = useState<'monthly' | 'yearly'>('monthly');
  const [amountStr, setAmountStr] = useState('1490');
  const [event, setEvent] = useState<FeeEvent>('start');
  const [dateStr, setDateStr] = useState('2027-01-20');
  const [annualStr, setAnnualStr] = useState('36500');
  const [fromStr, setFromStr] = useState('2027-04-01');
  const [toStr, setToStr] = useState('2027-06-30');
  const [rounding, setRounding] = useState<Rounding>('floor');

  const date = parseDate(dateStr);
  const r = mode === 'monthly' && date ? calcMonthlyFee({ amount: toInt(amountStr), event, date, rounding }) : null;
  const from = parseDate(fromStr);
  const to = parseDate(toStr);
  const y = mode === 'yearly' && from && to ? calcYearlyFee(toInt(annualStr), from, to, rounding) : null;

  const track = () => {
    if (mode === 'monthly' && r) trackToolUse(SLUG, `fee-methods-${r.rows.length}`);
    if (mode === 'yearly' && y) trackToolUse(SLUG, 'fee-methods-1');
  };

  return (
    <div role="tabpanel">
      <div className="field">
        <span className="field-label">料金の払い方</span>
        <div style={radioRow}>
          <label style={inlineLabel}>
            <input type="radio" name="fee-mode" checked={mode === 'monthly'} onChange={() => setMode('monthly')} />
            月払い（月額）
          </label>
          <label style={inlineLabel}>
            <input type="radio" name="fee-mode" checked={mode === 'yearly'} onChange={() => setMode('yearly')} />
            年払い（解約返金の目安）
          </label>
        </div>
      </div>

      {mode === 'monthly' ? (
        <>
          <div className="field">
            <label>
              月額（円）
              <input type="number" inputMode="numeric" min={0} value={amountStr} onChange={(e) => setAmountStr(e.target.value)} onBlur={track} />
            </label>
          </div>
          <div className="field">
            <div style={radioRow}>
              <label style={inlineLabel}>
                <input type="radio" name="fee-event" checked={event === 'start'} onChange={() => setEvent('start')} />
                月の途中で始めた
              </label>
              <label style={inlineLabel}>
                <input type="radio" name="fee-event" checked={event === 'end'} onChange={() => setEvent('end')} />
                月の途中でやめた
              </label>
            </div>
          </div>
          <div className="field">
            <label>
              {event === 'start' ? '開始日' : '終了日'}
              <input type="date" value={dateStr} onChange={(e) => setDateStr(e.target.value)} onBlur={track} />
            </label>
          </div>
        </>
      ) : (
        <>
          <div className="field">
            <label>
              年額（円）
              <input type="number" inputMode="numeric" min={0} value={annualStr} onChange={(e) => setAnnualStr(e.target.value)} onBlur={track} />
            </label>
          </div>
          <div className="field-row">
            <div className="field">
              <label>
                期間の初日
                <input type="date" value={fromStr} onChange={(e) => setFromStr(e.target.value)} onBlur={track} />
              </label>
            </div>
            <div className="field">
              <label>
                期間の末日
                <input type="date" value={toStr} onChange={(e) => setToStr(e.target.value)} onBlur={track} />
              </label>
            </div>
          </div>
        </>
      )}
      <RoundingSelect value={rounding} onChange={setRounding} />

      {mode === 'monthly' && r && (
        <div className="panel">
          <p style={{ margin: '0 0 8px' }}>
            <strong>
              {r.days}日分（{md(r.from)}〜{md(r.to)}）
            </strong>
            ・{r.from.month}月は{r.monthDays}日
          </p>
          <MethodTable rows={r.rows} base={toInt(amountStr)} caption="月額料金の日割り" />
          <Spread value={r.spread} />
        </div>
      )}
      {mode === 'yearly' && y && (
        <div className="panel">
          <div className="metric">
            <span className="label">
              {y.days}日分（年額 × {y.days}日 ÷ 365日）
            </span>
            <span className="value">{y.amount.toLocaleString('ja-JP')}</span>
            <span className="unit">円</span>
          </div>
        </div>
      )}
      {((mode === 'monthly' && !r) || (mode === 'yearly' && !y)) && (
        <p className="hint">金額は0以上の整数、日付は正しい順で入れてください。</p>
      )}
      <p className="hint" style={{ margin: '10px 0 0' }}>
        月の途中でも日割りしない（1か月分かかる）サービスも多くあります。利用規約の「料金の日割り」「解約」の条で確かめてください。
      </p>
    </div>
  );
}

export default function Calculator() {
  const [tab, setTab] = useState<Tab>('rent');
  return (
    <div className="card">
      <div role="tablist" aria-label="何を日割りするか" style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
        {TABS.map(([t, text]) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            style={tabStyle(tab === t)}
            onClick={() => {
              setTab(t);
              trackToolUse(SLUG, `tab-${t}`);
            }}
          >
            {text}
          </button>
        ))}
      </div>
      {tab === 'rent' && <RentTab />}
      {tab === 'salary' && <SalaryTab />}
      {tab === 'fee' && <FeeTab />}
    </div>
  );
}
