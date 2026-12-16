'use client';

import { useEffect, useState } from 'react';
import { trackToolUse } from '@/lib/analytics';
import {
  ACCOUNT_KIND_LABEL,
  CARRY_IN_YEARS,
  DISCLAIMER,
  DOCUMENTS,
  EMPTY_ACCOUNT,
  FAMILY_LIMIT,
  FILING_END,
  FILING_START,
  MAX_ACCOUNTS,
  REFUND_FILING_START,
  TAX_YEAR,
  TAX_YEAR_LABEL,
  accountWithholding,
  calculate,
  lastUsableYear,
  reiwaLabel,
  trackAction,
  type Account,
  type AccountKind,
  type KabuInput,
} from '@/lib/kabu-sonshitsu';
import PublicToolLink, { ToolLink } from '@/app/PublicToolLink';

/** 画面の1口座（入力欄は文字列のまま持つ） */
interface Row {
  id: number;
  kind: AccountKind;
  gain: string;
  dividend: string;
  withheldIncomeTax: string;
  withheldResident: string;
  include: boolean | null;
}

const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;
const manYen = (n: number) => `${(Math.round(n / 1_000) / 10).toLocaleString('ja-JP')}万円`;
/** 「-50,000」「−50000」「５００００」などを円の整数に */
const parseYen = (s: string): number => {
  const t = s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[,，\s円]/g, '').replace(/[−ー－]/g, '-');
  const n = Number(t);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
};
const optionalYen = (s: string): number | null => (s.trim() === '' ? null : Math.max(0, parseYen(s)));
/** '2027-02-16' → '2027年2月16日' */
const ja = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${y}年${m}月${d}日`;
};

const small = { fontSize: 'var(--fs-sm)' } as const;
const legend = { fontWeight: 600, fontSize: 'var(--fs-sm)', marginBottom: 4 } as const;
const fieldset = { border: 0, padding: 0, margin: '0 0 14px' } as const;

const newRow = (id: number, gain = '', kind: AccountKind = 'gensen'): Row => ({
  id,
  kind,
  gain,
  dividend: '',
  withheldIncomeTax: '',
  withheldResident: '',
  include: null,
});

export default function Calculator() {
  // 例：仕様書のテスト1（損の口座と益の口座が別の証券会社）
  const [rows, setRows] = useState<Row[]>([newRow(1, '-500000'), newRow(2, '300000')]);
  const [nextId, setNextId] = useState(3);
  const [outsideDividend, setOutsideDividend] = useState('');
  const [carryIn, setCarryIn] = useState<string[]>(CARRY_IN_YEARS.map(() => ''));
  const [otherIncome, setOtherIncome] = useState('');
  const [tracked, setTracked] = useState(false);

  const accounts: Account[] = rows.map((r) => ({
    ...EMPTY_ACCOUNT,
    kind: r.kind,
    gain: parseYen(r.gain),
    dividend: Math.max(0, parseYen(r.dividend)),
    withheldIncomeTax: optionalYen(r.withheldIncomeTax),
    withheldResident: optionalYen(r.withheldResident),
    include: r.include,
  }));
  const input: KabuInput = {
    accounts,
    outsideDividend: Math.max(0, parseYen(outsideDividend)),
    carryIn: carryIn.map((s) => Math.max(0, parseYen(s))),
    otherIncome: otherIncome.trim() === '' ? null : Math.max(0, parseYen(otherIncome)),
  };
  const r = calculate(input);
  const s = r.scenario;
  const hasInput = accounts.some((a) => a.gain !== 0 || a.dividend !== 0) || input.outsideDividend > 0 || input.carryIn.some((c) => c > 0);

  // 結果が初めて出たときに1回だけ送る（入力値は送らず、結果の種類だけ）
  const action = trackAction(r);
  useEffect(() => {
    if (tracked || !hasInput) return;
    const t = setTimeout(() => {
      trackToolUse('kabu-sonshitsu-kurikoshi', action);
      setTracked(true);
    }, 1500);
    return () => clearTimeout(t);
  }, [tracked, hasInput, action]);

  const update = (id: number, patch: Partial<Row>) => setRows((rs) => rs.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const addRow = () => {
    if (rows.length >= MAX_ACCOUNTS) return;
    setRows((rs) => [...rs, newRow(nextId)]);
    setNextId((n) => n + 1);
    trackToolUse('kabu-sonshitsu-kurikoshi', 'add-account');
  };
  const anyManual = rows.some((x) => x.include !== null);

  const verdictLine =
    r.verdict === 'refund'
      ? `確定申告すると、所得税が約 ${yen(s.incomeTaxDiffRounded)} 戻る見込みです`
      : r.verdict === 'carry'
        ? `申告しても戻る税金はありませんが、損失 ${manYen(s.carryOutTotal)}を来年へ繰り越すには申告が必要です`
        : r.verdict === 'pay'
          ? `確定申告で、所得税を約 ${yen(-s.incomeTaxDiffRounded)} 納める見込みです`
          : r.verdict === 'file'
            ? '申告が必要です（繰り越した損失を差し引くと、納める税金はありません）'
            : '申告不要です（繰り越す損失も戻る税金もありません）';

  const signed = (n: number) => (n > 0 ? `${yen(n)} 戻る` : n < 0 ? `${yen(-n)} 納める` : '0円');

  return (
    <div className="card">
      <fieldset style={fieldset}>
        <legend style={legend}>証券口座（{TAX_YEAR_LABEL}の年間取引報告書の数字・円）</legend>
        <p className="hint" style={{ marginTop: 0 }}>
          NISA 口座の損は通算も繰越もできないので入れないでください。証券会社の名前は入れなくてかまいません。
        </p>
        <div style={{ display: 'grid', gap: 10 }}>
          {rows.map((row, i) => {
            const acc = accounts[i];
            const included = s.included.includes(i);
            const w = accountWithholding(acc);
            return (
              <div key={row.id} className="panel quiet" style={{ margin: 0, position: 'relative', minWidth: 0 }}>
                <p style={{ margin: '0 0 6px', fontWeight: 700, paddingRight: 64 }}>
                  口座{i + 1}
                  {acc.kind === 'gensen' && (
                    <span className="chip" style={{ marginLeft: 6 }}>
                      {included ? '申告に含める' : '含めない'}
                    </span>
                  )}
                </p>
                {rows.length > 1 && (
                  <button
                    type="button"
                    aria-label={`口座${i + 1}を消す`}
                    style={{ ...small, position: 'absolute', top: 8, right: 8, padding: '0 10px', minHeight: 44 }}
                    onClick={() => setRows((rs) => rs.filter((x) => x.id !== row.id))}
                  >
                    消す
                  </button>
                )}
                <label className="field">
                  口座の種類
                  <select value={row.kind} onChange={(e) => update(row.id, { kind: e.target.value as AccountKind, include: null })}>
                    {(Object.keys(ACCOUNT_KIND_LABEL) as AccountKind[]).map((k) => (
                      <option key={k} value={k}>
                        {ACCOUNT_KIND_LABEL[k]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  譲渡損益（「差引金額」。損はマイナス）
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="-500000"
                    value={row.gain}
                    onChange={(e) => update(row.id, { gain: e.target.value })}
                  />
                </label>
                {row.kind === 'gensen' && (
                  <>
                    <label className="field">
                      口座内の配当等（「配当等の額」）
                      <input type="text" inputMode="numeric" placeholder="0" value={row.dividend} onChange={(e) => update(row.id, { dividend: e.target.value })} />
                    </label>
                    <div className="field-row">
                      <label className="field">
                        源泉徴収税額（所得税）
                        <input
                          type="text"
                          inputMode="numeric"
                          placeholder={`空欄なら推計 ${w.incomeTax.toLocaleString('ja-JP')}`}
                          value={row.withheldIncomeTax}
                          onChange={(e) => update(row.id, { withheldIncomeTax: e.target.value })}
                        />
                      </label>
                      <label className="field">
                        源泉徴収税額（住民税）
                        <input
                          type="text"
                          inputMode="numeric"
                          placeholder={`空欄なら推計 ${w.resident.toLocaleString('ja-JP')}`}
                          value={row.withheldResident}
                          onChange={(e) => update(row.id, { withheldResident: e.target.value })}
                        />
                      </label>
                    </div>
                    {w.estimated && (
                      <p className="hint" style={{ margin: '0 0 8px' }}>
                        推計：所得税 {yen(w.incomeTax)}・住民税 {yen(w.resident)}（差引金額＋配当等 に 15.315%・5%）
                      </p>
                    )}
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44 }}>
                      <input
                        type="checkbox"
                        checked={included}
                        onChange={(e) => {
                          update(row.id, { include: e.target.checked });
                          trackToolUse('kabu-sonshitsu-kurikoshi', 'toggle-include');
                        }}
                      />
                      この口座を申告に含める{row.include === null ? '（自動で選択）' : '（手で選択）'}
                    </label>
                  </>
                )}
              </div>
            );
          })}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
          {rows.length < MAX_ACCOUNTS && (
            <button type="button" onClick={addRow} style={{ minHeight: 44 }}>
              口座の行を足す
            </button>
          )}
          {anyManual && (
            <button type="button" style={{ minHeight: 44 }} onClick={() => setRows((rs) => rs.map((x) => ({ ...x, include: null })))}>
              申告に含める口座を自動で選び直す
            </button>
          )}
        </div>
      </fieldset>

      <fieldset style={fieldset}>
        <legend style={legend}>口座の外で受け取った上場株式等の配当（申告分離課税を選ぶ分・円）</legend>
        <label className="field">
          配当（税引前）
          <input type="text" inputMode="numeric" placeholder="0" value={outsideDividend} onChange={(e) => setOutsideDividend(e.target.value)} />
        </label>
      </fieldset>

      <fieldset style={fieldset}>
        <legend style={legend}>前年から繰り越された損失（前年の確定申告書付表の「翌年以後に繰り越される損失の金額」・円）</legend>
        <div className="field-row">
          {CARRY_IN_YEARS.map((y, i) => (
            <label key={y} className="field">
              {reiwaLabel(y)}の損失
              <input
                type="text"
                inputMode="numeric"
                placeholder="0"
                value={carryIn[i]}
                onChange={(e) => setCarryIn((cs) => cs.map((c, k) => (k === i ? e.target.value : c)))}
              />
              {lastUsableYear(y) === TAX_YEAR && (
                <span className="hint" style={{ display: 'block', marginTop: 4 }}>
                  {TAX_YEAR_LABEL}の申告が最後の使いどき
                </span>
              )}
            </label>
          ))}
        </div>
      </fieldset>

      <details style={{ marginBottom: 14 }}>
        <summary style={{ fontWeight: 600, fontSize: 'var(--fs-sm)', cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center' }}>
          家族の扶養への影響も見る（任意）
        </summary>
        <label className="field" style={{ marginTop: 10 }}>
          ほかの所得の合計（給与所得・年金所得など・円）
          <input type="text" inputMode="numeric" placeholder="例：480000" value={otherIncome} onChange={(e) => setOtherIncome(e.target.value)} />
          <span className="hint" style={{ display: 'block', marginTop: 4 }}>
            扶養の判定の警告を出すためだけに使います。税額の計算には使いません。
          </span>
        </label>
      </details>

      {hasInput && (
        <>
          <div className="panel" aria-live="polite">
            <p style={{ margin: 0, fontWeight: 700 }}>{verdictLine}</p>
            {r.verdict !== 'none' && (
              <p className="hint" style={{ margin: '4px 0 0' }}>
                住民税：{signed(s.residentDiffRounded)}見込み（市区町村から。税額から差し引かれるか戻るのは翌年6月以降）
              </p>
            )}
            {r.combinations > 1 && (
              <p className="hint" style={{ margin: '4px 0 0' }}>
                源泉徴収ありの口座は、{r.combinations}通りの組み合わせから戻る額が最も多いものを選んでいます（同じなら、所得に入る額が小さいほう）。
              </p>
            )}
          </div>

          <h3 style={{ marginTop: 16 }}>内訳</h3>
          <dl className="kv">
            {s.included.map((i) => (
              <div key={rows[i].id}>
                <dt>口座{i + 1}の譲渡損益</dt>
                <dd>{yen(accounts[i].gain)}</dd>
              </div>
            ))}
            <div>
              <dt>譲渡損益の合計</dt>
              <dd>{yen(s.gainTotal)}</dd>
            </div>
            <div>
              <dt>申告する配当等（口座内＋口座外）</dt>
              <dd>{yen(s.dividendTotal)}</dd>
            </div>
            {s.offset > 0 && (
              <div>
                <dt>損益通算（譲渡損失と配当等の相殺）</dt>
                <dd>－{yen(s.offset)}</dd>
              </div>
            )}
            {s.carry
              .filter((c) => c.usedGain + c.usedDividend > 0)
              .map((c) => (
                <div key={c.year}>
                  <dt>繰越控除（{reiwaLabel(c.year)}の損失）</dt>
                  <dd>－{yen(c.usedGain + c.usedDividend)}</dd>
                </div>
              ))}
            <div>
              <dt>課税される額（1,000円未満切り捨て）</dt>
              <dd>{yen(s.taxableRounded)}</dd>
            </div>
            <div>
              <dt>所得税（15%＋復興特別所得税）</dt>
              <dd>{yen(s.incomeTax)}</dd>
            </div>
            <div>
              <dt>住民税（5%）</dt>
              <dd>{yen(s.resident)}</dd>
            </div>
            <div>
              <dt>源泉徴収済み（所得税／住民税）{s.withheldEstimated ? '・推計を含む' : ''}</dt>
              <dd>
                {yen(s.withheldIncomeTax)}／{yen(s.withheldResident)}
              </dd>
            </div>
            <div>
              <dt>差額：所得税（確定申告で）</dt>
              <dd>{signed(s.incomeTaxDiffRounded)}</dd>
            </div>
            <div>
              <dt>差額：住民税（市区町村から）</dt>
              <dd>{signed(s.residentDiffRounded)}</dd>
            </div>
            <div>
              <dt>合計所得金額に入る額（繰越控除の前）</dt>
              <dd>{yen(s.includedIncome)}</dd>
            </div>
          </dl>
          <p className="hint">納める額は100円未満を切り捨てています。戻る額は1円単位です。</p>

          {(s.carryOutTotal > 0 || s.expired > 0) && (
            <>
              <h3>繰越の年表</h3>
              {s.expired > 0 && (
                <div className="note">
                  {reiwaLabel(CARRY_IN_YEARS[0])}の損失のうち {yen(s.expired)} は、{TAX_YEAR_LABEL}で期限が切れ、来年へは持ち越せません。
                </div>
              )}
              <dl className="kv">
                {r.timeline.map((t) => (
                  <div key={t.year}>
                    <dt>{reiwaLabel(t.year)}の申告で使える損失</dt>
                    <dd>
                      {t.items.length === 0
                        ? 'なし'
                        : t.items.map((x) => `${reiwaLabel(x.lossYear)} ${yen(x.amount)}`).join('・')}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="hint">今後の年に利益が出ないとしたときの残りです。</p>
              <p>
                <strong>損失を繰り越すあいだは、取引が無い年も毎年確定申告（付表つき）が必要です。</strong>
              </p>
            </>
          )}

          {r.warnings.incomeIncluded && (
            <div className="note">
              申告に含めると、{yen(s.includedIncome)}が所得に入ります。国民健康保険料・後期高齢者医療の保険料と窓口負担の割合、
              家族の扶養（配偶者控除・扶養控除）の判定、高額療養費の区分に影響することがあります。
              <strong>繰越控除で税額がゼロでも、判定に使う合計所得金額は繰越控除の前の額です。</strong>
              国民健康保険料での扱いは市区町村によって違うので、お住まいの市区町村で確かめてください。
              <PublicToolLink slug="kogaku-ryoyohi">
                {' '}
                <ToolLink slug="kogaku-ryoyohi">高額療養費の自己負担限度額</ToolLink>
              </PublicToolLink>
            </div>
          )}
          {r.warnings.familyLimitExceeded && r.warnings.totalIncome !== null && (
            <div className="note">
              ほかの所得と合わせた合計所得金額が {yen(r.warnings.totalIncome)} になり、扶養親族・同一生計配偶者の所得要件（合計所得{manYen(FAMILY_LIMIT)}以下）を超えます。
              <strong>家族の扶養から外れる可能性があります。</strong>
            </div>
          )}

          {r.verdict !== 'none' && (
            <>
              <h3>提出する書類</h3>
              <ul>
                {DOCUMENTS.filter((d) => d.when === 'always' || r.hasNonGensen).map((d) => (
                  <li key={d.label}>{d.label}</li>
                ))}
              </ul>
              <p className="hint">
                {TAX_YEAR_LABEL}の申告期間は {ja(FILING_START)}〜{ja(FILING_END)} です。税金が戻るだけの申告（還付申告）は {ja(REFUND_FILING_START)} から出せます。
              </p>
            </>
          )}

          <p className="hint">{DISCLAIMER}</p>
        </>
      )}
    </div>
  );
}
