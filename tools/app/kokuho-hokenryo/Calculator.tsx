'use client';

import { useState, type CSSProperties } from 'react';
import { trackToolUse } from '@/lib/analytics';
import {
  AGE_BANDS,
  customTable,
  KOKUHO_TABLES,
  kokuhoHousehold,
  kokuhoTableFor,
  MAX_MEMBERS,
  PART_LABELS,
  UNIFIED_WARDS_NOTE,
  type AgeBand,
  type HouseholdResult,
  type KokuhoTable,
  type PartInput,
  type PartKey,
} from '@/lib/kokuho';

const SLUG = 'kokuho-hokenryo';

const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;
const man = (n: number) => `${(Math.round(n / 1_000) / 10).toLocaleString('ja-JP')}万円`;

/** 数値の欄。空欄・数でないもの・負数は0円、1e9 を超えるものは 1e9 に丸める */
const num = (s: string) => {
  const v = Number(s);
  return s.trim() !== '' && Number.isFinite(v) && v > 0 ? Math.min(v, 1e9) : 0;
};

const radioRow: CSSProperties = { display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 'var(--fs-sm)' };
const radioLabel: CSSProperties = { fontWeight: 400, display: 'flex', gap: 6, alignItems: 'center', minHeight: 44 };
const grid2: CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 12 };
const memberCard: CSSProperties = {
  border: '1px solid var(--border)',
  borderRadius: 'var(--radius)',
  padding: '12px 14px',
  marginBottom: 12,
};
const button: CSSProperties = { minHeight: 44, padding: '8px 14px', cursor: 'pointer' };

const PART_KEYS: readonly PartKey[] = ['iryo', 'shien', 'kaigo', 'kodomo'];
const TENTHS_LABEL = { 7: '7割', 5: '5割', 2: '2割' } as const;

interface MemberState {
  id: number;
  ageBand: AgeBand;
  salary: string;
  pension: string;
  other: string;
  involuntary: boolean;
}

const BASE_TABLE = KOKUHO_TABLES[KOKUHO_TABLES.length - 1];

function defaultCustom(t: KokuhoTable): Record<PartKey, PartInput> {
  const row = (key: PartKey): PartInput => ({
    ratePercent: (t[key].rate / 100).toFixed(2),
    perCapita: String(t[key].perCapita),
    perHousehold: String(t[key].perHousehold ?? 0),
    cap: String(t[key].cap),
  });
  return { iryo: row('iryo'), shien: row('shien'), kaigo: row('kaigo'), kodomo: row('kodomo') };
}

const FISCAL_YEARS = [
  { fy: 2026, label: '令和8年度（2026年4月〜2027年3月）', incomeYear: '令和7年（2025年）' },
  { fy: 2027, label: '令和9年度（2027年4月〜2028年3月）', incomeYear: '令和8年（2026年）' },
] as const;

/**
 * 国民健康保険料 計算機の入力と表示。計算は lib/kokuho.ts の純関数だけ。
 */
export default function Calculator() {
  const [fy, setFy] = useState<number>(2026);
  const [rateMode, setRateMode] = useState<'tokubetsu' | 'custom'>('tokubetsu');
  const [custom, setCustom] = useState(() => defaultCustom(BASE_TABLE));
  const [members, setMembers] = useState<MemberState[]>([
    { id: 1, ageBand: 'adult', salary: '4000000', pension: '0', other: '0', involuntary: false },
  ]);
  const [nextId, setNextId] = useState(2);
  const [headOutside, setHeadOutside] = useState(false);
  const [head, setHead] = useState({ salary: '0', pension: '0', other: '0', age65: false });
  const [months, setMonths] = useState('12');
  const [matOn, setMatOn] = useState(false);
  const [matIdx, setMatIdx] = useState(0);
  const [matDue, setMatDue] = useState('2026-08');
  const [matMultiple, setMatMultiple] = useState(false);

  const fyInfo = FISCAL_YEARS.find((y) => y.fy === fy) ?? FISCAL_YEARS[0];

  // 料率の表
  let table: KokuhoTable | null;
  let proxy = false;
  let invalid: string[] = [];
  if (rateMode === 'custom') {
    const c = customTable(custom, fy, BASE_TABLE);
    table = c.table;
    invalid = c.invalid;
  } else {
    const picked = kokuhoTableFor(fy);
    table = picked.table;
    proxy = picked.proxy;
  }

  const memberInputs = members.map((m) => ({
    ageBand: m.ageBand,
    salary: num(m.salary),
    pension: num(m.pension),
    other: num(m.other),
    involuntary: m.involuntary && num(m.salary) > 0,
  }));
  const householdOf = (t: KokuhoTable, year: number) =>
    kokuhoHousehold({
      fiscalYear: year,
      table: t,
      members: memberInputs,
      outsideHead: headOutside
        ? { salary: num(head.salary), pension: num(head.pension), other: num(head.other), age65: head.age65 }
        : null,
      months: Math.floor(num(months)) || 12,
      maternity: matOn ? { memberIndex: Math.min(matIdx, members.length - 1), dueYm: matDue, multiple: matMultiple } : null,
    });

  const r = table ? householdOf(table, fy) : null;

  // 令和8年度と令和9年度の差（両方の年度の表があるときだけ）
  let other: { fy: number; result: HouseholdResult } | null = null;
  if (rateMode === 'tokubetsu') {
    const otherFy = fy === 2026 ? 2027 : 2026;
    const picked = kokuhoTableFor(otherFy);
    if (!picked.proxy && !proxy) other = { fy: otherFy, result: householdOf(picked.table, otherFy) };
  }

  const update = (id: number, patch: Partial<MemberState>) =>
    setMembers((list) => list.map((m) => (m.id === id ? { ...m, ...patch } : m)));

  const addMember = () => {
    if (members.length >= MAX_MEMBERS) return;
    setMembers([...members, { id: nextId, ageBand: 'adult', salary: '0', pension: '0', other: '0', involuntary: false }]);
    setNextId(nextId + 1);
    trackToolUse(SLUG, 'add-member');
  };
  const removeMember = (id: number) => {
    const idx = members.findIndex((m) => m.id === id);
    setMembers(members.filter((m) => m.id !== id));
    if (idx >= 0 && matIdx >= idx && matIdx > 0) setMatIdx(matIdx - 1);
  };

  return (
    <div className="card">
      <div className="field">
        <label htmlFor="kh-fy">年度</label>
        <select id="kh-fy" value={fy} onChange={(e) => setFy(Number(e.target.value))}>
          {FISCAL_YEARS.map((y) => (
            <option key={y.fy} value={y.fy}>
              {y.label}
            </option>
          ))}
        </select>
        <p className="hint">
          保険料は<strong>前年の所得</strong>で決まります。{fyInfo.label.slice(0, 5)}は{fyInfo.incomeYear}の1〜12月の収入を入れてください。
        </p>
      </div>

      <div className="field">
        <span className="label">料率</span>
        <div style={radioRow}>
          <label style={radioLabel}>
            <input type="radio" name="kh-rate" checked={rateMode === 'tokubetsu'} onChange={() => setRateMode('tokubetsu')} style={{ width: 'auto' }} />
            特別区（東京23区）の共通基準
          </label>
          <label style={radioLabel}>
            <input type="radio" name="kh-rate" checked={rateMode === 'custom'} onChange={() => setRateMode('custom')} style={{ width: 'auto' }} />
            自分で入れる
          </label>
        </div>
        <p className="hint">{UNIFIED_WARDS_NOTE}。</p>
        {rateMode === 'custom' && (
          <details className="field" open>
            <summary style={{ cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center' }}>
              お住まいの市区町村の料率（4区分）
            </summary>
            <p className="hint">
              市区町村の「保険料の計算方法」の表の数字を、区分ごとにそのまま写してください。平等割（1世帯あたり）が無い市区町村は0円です。
            </p>
            {PART_KEYS.map((key) => (
              <fieldset key={key} style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: '8px 12px', marginBottom: 10 }}>
                <legend style={{ fontSize: 'var(--fs-sm)', fontWeight: 700 }}>{PART_LABELS[key]}</legend>
                <div style={grid2}>
                  {(
                    [
                      ['ratePercent', '所得割率（%）', 0.01],
                      ['perCapita', '均等割（1人・円）', 100],
                      ['perHousehold', '平等割（1世帯・円）', 100],
                      ['cap', '限度額（円）', 10_000],
                    ] as const
                  ).map(([field, label, step]) => (
                    <label key={field} style={{ fontSize: 'var(--fs-sm)' }}>
                      {label}
                      <input
                        type="number"
                        inputMode={field === 'ratePercent' ? 'decimal' : 'numeric'}
                        min={0}
                        step={step}
                        value={custom[key][field]}
                        onChange={(e) => setCustom({ ...custom, [key]: { ...custom[key], [field]: e.target.value } })}
                        onBlur={() => trackToolUse(SLUG, 'input-rate')}
                      />
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
            <p className="hint" style={{ marginBottom: 0 }}>
              子ども・子育て支援納付金分の均等割は、18歳以上の人の額（18歳未満の軽減分の加算を含む額）を入れてください。
              軽減の基準額（43万円・31万円・57万円・10万円）は全国共通なので入れる必要はありません。
            </p>
          </details>
        )}
      </div>

      <div className="field">
        <span className="label">国保に入る人（世帯の加入者）</span>
        {members.map((m, i) => (
          <div key={m.id} style={memberCard}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <strong style={{ fontSize: 'var(--fs-sm)' }}>{i === 0 ? '1人目（本人）' : `${i + 1}人目`}</strong>
              {members.length > 1 && (
                <button type="button" style={button} onClick={() => removeMember(m.id)}>
                  この人を消す
                </button>
              )}
            </div>
            <label style={{ fontSize: 'var(--fs-sm)', display: 'block', marginBottom: 8 }}>
              年齢
              <select value={m.ageBand} onChange={(e) => update(m.id, { ageBand: e.target.value as AgeBand })}>
                {AGE_BANDS.map((b) => (
                  <option key={b.value} value={b.value}>
                    {b.label}
                  </option>
                ))}
              </select>
            </label>
            <div style={grid2}>
              <label style={{ fontSize: 'var(--fs-sm)' }}>
                前年の給与収入（額面・円）
                <input type="number" inputMode="numeric" min={0} step={10_000} value={m.salary} onChange={(e) => update(m.id, { salary: e.target.value })} onBlur={() => trackToolUse(SLUG, 'input-income')} />
              </label>
              <label style={{ fontSize: 'var(--fs-sm)' }}>
                前年の公的年金等の収入（円）
                <input type="number" inputMode="numeric" min={0} step={10_000} value={m.pension} onChange={(e) => update(m.id, { pension: e.target.value })} onBlur={() => trackToolUse(SLUG, 'input-pension')} />
              </label>
              <label style={{ fontSize: 'var(--fs-sm)' }}>
                その他の所得（事業・不動産・雑。所得で・円）
                <input type="number" inputMode="numeric" min={0} step={10_000} value={m.other} onChange={(e) => update(m.id, { other: e.target.value })} onBlur={() => trackToolUse(SLUG, 'input-other')} />
              </label>
            </div>
            {num(m.salary) > 0 && (
              <label style={{ ...radioLabel, marginTop: 4 }}>
                <input type="checkbox" checked={m.involuntary} onChange={(e) => update(m.id, { involuntary: e.target.checked })} style={{ width: 'auto' }} />
                <span className="hint" style={{ margin: 0 }}>会社都合などで辞めた（非自発的失業者の軽減：給与所得を30/100とみなす）</span>
              </label>
            )}
          </div>
        ))}
        {members.length < MAX_MEMBERS && (
          <button type="button" style={button} onClick={addMember}>
            加入者を足す（最大{MAX_MEMBERS}人）
          </button>
        )}
        <p className="hint">
          75歳以上の人は後期高齢者医療制度に入っていて国保には入らないので、ここには入れません（保険料もかかりません）。
          遺族年金・障害年金・失業給付・退職金は国保の所得に入りません。
        </p>
      </div>

      <div className="field">
        <label style={radioLabel}>
          <input type="checkbox" checked={headOutside} onChange={(e) => setHeadOutside(e.target.checked)} style={{ width: 'auto' }} />
          世帯主は国保に入っていない（会社の健康保険・後期高齢者医療など）
        </label>
        {headOutside && (
          <div style={memberCard}>
            <p className="hint" style={{ marginTop: 0 }}>
              世帯主の所得は保険料の所得割には入りませんが、<strong>軽減の判定には数えます</strong>。
            </p>
            <div style={grid2}>
              <label style={{ fontSize: 'var(--fs-sm)' }}>
                世帯主の前年の給与収入（円）
                <input type="number" inputMode="numeric" min={0} step={10_000} value={head.salary} onChange={(e) => setHead({ ...head, salary: e.target.value })} />
              </label>
              <label style={{ fontSize: 'var(--fs-sm)' }}>
                世帯主の前年の公的年金等の収入（円）
                <input type="number" inputMode="numeric" min={0} step={10_000} value={head.pension} onChange={(e) => setHead({ ...head, pension: e.target.value })} />
              </label>
              <label style={{ fontSize: 'var(--fs-sm)' }}>
                世帯主のその他の所得（円）
                <input type="number" inputMode="numeric" min={0} step={10_000} value={head.other} onChange={(e) => setHead({ ...head, other: e.target.value })} />
              </label>
            </div>
            <label style={radioLabel}>
              <input type="checkbox" checked={head.age65} onChange={(e) => setHead({ ...head, age65: e.target.checked })} style={{ width: 'auto' }} />
              <span className="hint" style={{ margin: 0 }}>世帯主は前年の12月31日に65歳以上</span>
            </label>
          </div>
        )}
      </div>

      <details className="field">
        <summary style={{ cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center' }}>年度の途中で入る・抜ける／産前産後の免除</summary>
        <label style={{ fontSize: 'var(--fs-sm)', display: 'block', marginTop: 8 }}>
          その年度に国保に入っている月数（1〜12）
          <input type="number" inputMode="numeric" min={1} max={12} step={1} value={months} onChange={(e) => setMonths(e.target.value)} />
        </label>
        <label style={{ ...radioLabel, marginTop: 8 }}>
          <input type="checkbox" checked={matOn} onChange={(e) => setMatOn(e.target.checked)} style={{ width: 'auto' }} />
          加入者に出産する人がいる（産前産後の免除）
        </label>
        {matOn && (
          <div style={grid2}>
            <label style={{ fontSize: 'var(--fs-sm)' }}>
              出産する人
              <select value={Math.min(matIdx, members.length - 1)} onChange={(e) => setMatIdx(Number(e.target.value))}>
                {members.map((m, i) => (
                  <option key={m.id} value={i}>
                    {i === 0 ? '1人目（本人）' : `${i + 1}人目`}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ fontSize: 'var(--fs-sm)' }}>
              出産予定月
              <input type="month" value={matDue} onChange={(e) => setMatDue(e.target.value)} />
            </label>
            <label style={radioLabel}>
              <input type="checkbox" checked={matMultiple} onChange={(e) => setMatMultiple(e.target.checked)} style={{ width: 'auto' }} />
              多胎（双子など）
            </label>
          </div>
        )}
      </details>

      {r === null ? (
        <div className="panel quiet">
          <p className="hint" style={{ margin: 0 }}>
            料率の欄に読めない数字があります（{invalid.join('・')}）。0以上の数を入れてください。
          </p>
        </div>
      ) : (
        <Result r={r} fyLabel={fyInfo.label.slice(0, 5)} proxy={proxy} other={other} custom={rateMode === 'custom'} matOn={matOn} />
      )}
    </div>
  );
}

const reiwa = (fy: number) => `令和${fy - 2018}年度`;

function Result({
  r,
  fyLabel,
  proxy,
  other,
  custom,
  matOn,
}: {
  r: HouseholdResult;
  fyLabel: string;
  proxy: boolean;
  other: { fy: number; result: HouseholdResult } | null;
  custom: boolean;
  matOn: boolean;
}) {
  const k = r.keigen;
  const keigenText =
    k.tenths === 0
      ? '均等割の軽減はありません'
      : `均等割（平等割）が${TENTHS_LABEL[k.tenths]}軽減されます`;
  const lineText = (t: 7 | 5 | 2) => `${TENTHS_LABEL[t]}：${man(k.lines[t])}以下`;

  return (
    <>
      <div className="panel">
        <div className="metric">
          <span className="label">{fyLabel}の国保料（{r.months === 12 ? '年額' : `${r.months}か月分`}）</span>
          <span className="value">{r.total.toLocaleString('ja-JP')}</span>
          <span className="unit">円</span>
        </div>
        {r.installments ? (
          <p style={{ marginBottom: 0 }}>
            普通徴収の10回払い：<strong>6月 {yen(r.installments.first)}</strong>・7月〜翌3月 各{yen(r.installments.rest)}
            （12か月で割ると月{yen(r.perMonth)}）
          </p>
        ) : (
          <p style={{ marginBottom: 0 }}>
            12か月入っていれば年額{yen(r.annualFull)}。加入した月以降の納期で分けて払います。
          </p>
        )}
        {proxy && (
          <p className="hint" style={{ marginBottom: 0 }}>
            {fyLabel}の料率はまだ公表されていないので、<strong>令和8年度の料率で計算しています</strong>（所得は{fyLabel}の前年の分で数えます）。
          </p>
        )}
        {custom && <p className="hint" style={{ marginBottom: 0 }}>入力した料率で計算しています。</p>}
      </div>

      <div className="panel">
        <p style={{ marginTop: 0 }}>
          <strong>{keigenText}。</strong>
          世帯の軽減判定所得は<strong>{man(k.judgeIncome)}</strong>（加入者{k.members}人・給与所得者等{k.earners}人）で、
          線は {lineText(7)}／{lineText(5)}／{lineText(2)} です。
        </p>
        {k.near && (
          <p>
            あと<strong>{yen(k.near.gap)}</strong>所得が少なければ{TENTHS_LABEL[k.near.tenths]}軽減になります。
          </p>
        )}
        <p className="hint" style={{ marginBottom: 0 }}>
          軽減は、世帯主と加入者全員の所得の申告（収入が無い人も含む）が前提です。申告していない人がいると軽減されません。
          軽減の判定所得には、国保に入っていない世帯主（擬制世帯主）の所得も入ります。65歳以上の人の年金所得は、判定のときだけ15万円を引いています。
        </p>
      </div>

      <h3 style={{ marginTop: 20 }}>4区分の内訳</h3>
      <div className="stack-wrap">
        <table className="stack-table">
          <thead>
            <tr>
              <th>区分</th>
              <th style={{ textAlign: 'right' }}>所得割</th>
              <th style={{ textAlign: 'right' }}>均等割</th>
              <th style={{ textAlign: 'right' }}>平等割</th>
              <th style={{ textAlign: 'right' }}>年額</th>
            </tr>
          </thead>
          <tbody>
            {r.parts.map((p) => (
              <tr key={p.key}>
                <td data-label="区分">
                  <strong>{PART_LABELS[p.key]}</strong>
                </td>
                {p.applies ? (
                  <>
                    <td data-label="所得割" style={{ textAlign: 'right' }}>{yen(p.shotokuwari)}</td>
                    <td data-label="均等割" style={{ textAlign: 'right' }}>
                      {yen(p.kintou)}
                      {p.kintou !== p.kintouGross && <span className="hint">（軽減前 {yen(p.kintouGross)}）</span>}
                    </td>
                    <td data-label="平等割" style={{ textAlign: 'right' }}>{yen(p.byodo)}</td>
                    <td data-label="年額" style={{ textAlign: 'right' }}>
                      <strong>{yen(p.annual)}</strong>
                      {p.capped && <span className="hint">（限度額で頭打ち）</span>}
                    </td>
                  </>
                ) : (
                  <td data-label="年額" colSpan={4} style={{ textAlign: 'right' }}>
                    0円（40〜64歳の加入者がいない）
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">
        所得割＝加入者の（前年の総所得金額等 − 43万円）の合計 × 率。年額は12か月入っていた場合の額で、
        {r.months !== 12 || r.exemptMonths.length > 0 ? '上の合計は月割り・免除の後の額です。' : '上の合計と同じです。'}
      </p>
      {matOn && (
        <p className="hint">
          {r.exemptMonths.length > 0
            ? `産前産後の免除：${r.exemptMonths.map((ym) => `${Number(ym.slice(5))}月`).join('・')}は、出産する人の所得割と均等割がかかりません（届出が要ります）。`
            : '産前産後の免除の月がこの年度にありません。'}
        </p>
      )}

      {other && (
        <div className="panel quiet">
          <p style={{ margin: 0 }}>
            同じ所得で{reiwa(other.fy)}の料率なら{yen(other.result.total)}（差 {yen(r.total - other.result.total)}）。
          </p>
        </div>
      )}

      <p className="hint">
        目安です。実際の保険料は市区町村の通知で確かめてください。所得は前年の分で、扶養控除・社会保険料控除などの所得控除は国保の所得割には効きません。
      </p>
    </>
  );
}
