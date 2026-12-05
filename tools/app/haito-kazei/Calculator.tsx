'use client';

import { useState } from 'react';
import { trackToolUse } from '@/lib/analytics';
import {
  DEFAULT_INPUT,
  DISCLAIMER,
  METHODS,
  METHOD_LABEL,
  compare,
  warningVariant,
  type FamilyDependent,
  type HaitoInput,
  type Method,
} from '@/lib/haito-kazei';
import type { SpouseType } from '@/lib/furusato-nozei';
import type { Kyuchi } from '@/lib/juminzei-hikazei';
import PublicToolLink, { ToolLink } from '@/app/PublicToolLink';

/** '30' → 300,000（万円で入れる） */
const man = (s: string) => Math.max(0, Number(s) || 0) * 10_000;
const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;
const manYen = (n: number) => `${(n / 10_000).toLocaleString('ja-JP')}万円`;
/** 戻る額は＋／－を付ける（－は追加で払う額） */
const signed = (n: number) => (n > 0 ? `＋${yen(n)}` : n < 0 ? `－${yen(-n)}` : '0円');

const fieldset = { border: 0, padding: 0, margin: '0 0 14px' };
const legend = { fontWeight: 600, fontSize: 'var(--fs-sm)', marginBottom: 4 };

export default function Calculator() {
  const [dividend, setDividend] = useState('30');
  const [nonEligible, setNonEligible] = useState('0');
  const [otherMode, setOtherMode] = useState<HaitoInput['otherMode']>('income');
  const [otherIncome, setOtherIncome] = useState('304');
  const [salary, setSalary] = useState('0');
  const [pension, setPension] = useState('0');
  const [over65, setOver65] = useState(false);
  const [socialInsurance, setSocialInsurance] = useState('0');
  const [spouse, setSpouse] = useState<SpouseType>('none');
  const [general, setGeneral] = useState('0');
  const [specific, setSpecific] = useState('0');
  const [elderly, setElderly] = useState('0');
  const [under16, setUnder16] = useState('0');
  const [otherDeductions, setOtherDeductions] = useState('0');
  const [capitalLoss, setCapitalLoss] = useState('0');
  const [kyuchi, setKyuchi] = useState<Kyuchi>(1);
  const [familyDependent, setFamilyDependent] = useState<FamilyDependent>('no');
  const [tracked, setTracked] = useState(false);

  const input: HaitoInput = {
    ...DEFAULT_INPUT,
    dividend: man(dividend),
    dividendNonEligible: man(nonEligible),
    otherMode,
    otherIncome: man(otherIncome),
    salary: man(salary),
    pension: man(pension),
    over65,
    socialInsurance: man(socialInsurance),
    spouse,
    dependentsGeneral: Number(general) || 0,
    dependentsSpecific: Number(specific) || 0,
    dependentsElderly: Number(elderly) || 0,
    under16: Number(under16) || 0,
    otherDeductions: man(otherDeductions),
    capitalLoss: man(capitalLoss),
    kyuchi,
    familyDependent,
  };
  const r = compare(input);
  const hasDividend = input.dividend > 0;

  /** 結果が出たら1回だけ送る。入力値は送らず、警告の帯が出たかだけを variant で分ける */
  const track = () => {
    if (tracked || !hasDividend) return;
    const variant = warningVariant(r);
    trackToolUse('haito-kazei', variant === 'basic-step' ? 'compare-basic-step' : variant === 'income-up' ? 'compare-income-up' : 'compare');
    setTracked(true);
  };

  const num = (value: string, set: (v: string) => void, label: string, hint?: string) => (
    <label className="field">
      {label}
      <input
        type="number"
        inputMode="decimal"
        min={0}
        value={value}
        onChange={(e) => set(e.target.value)}
        onBlur={track}
      />
      {hint && <span className="hint" style={{ display: 'block', marginTop: 4 }}>{hint}</span>}
    </label>
  );

  const count = (value: string, set: (v: string) => void, label: string) => (
    <label className="field">
      {label}
      <select value={value} onChange={(e) => set(e.target.value)} onBlur={track}>
        {[0, 1, 2, 3, 4, 5, 6].map((n) => (
          <option key={n} value={n}>
            {n}人
          </option>
        ))}
      </select>
    </label>
  );

  const best = r.methods[r.best];
  const w = r.warnings;
  // 警告は「いちばん税が少ない方式」が申告する方式ならその方式で、申告不要なら総合課税で出す
  const warnFor: Exclude<Method, 'none'> = r.best === 'separate' ? 'separate' : 'comprehensive';
  const basicLoss = w.basicDeductionLoss[warnFor];
  const family = w.familyThresholds[warnFor];

  return (
    <div className="card">
      <fieldset style={fieldset}>
        <legend style={legend}>上場株式等の配当（令和8年分）</legend>
        <div className="field-row">
          {num(dividend, setDividend, '配当（税引前・年額・万円）', '特定口座・証券会社の年間取引報告書の「配当等の額」。NISAの配当は非課税なので入れません。')}
          {num(nonEligible, setNonEligible, 'うち外国株・REIT・外国籍ETF（万円）', '配当控除の対象外の分。わからなければ0のまま。')}
        </div>
      </fieldset>

      <fieldset style={fieldset}>
        <legend style={legend}>ほかの所得</legend>
        <div className="field">
          <label>
            入れ方
            <select value={otherMode} onChange={(e) => setOtherMode(e.target.value as HaitoInput['otherMode'])}>
              <option value="income">所得金額を直接入れる</option>
              <option value="salary">給与・年金の収入から計算する</option>
            </select>
          </label>
        </div>
        {otherMode === 'income' ? (
          num(otherIncome, setOtherIncome, 'ほかの所得の合計（合計所得金額・万円）', '源泉徴収票なら「給与所得控除後の金額」。年金・事業などがあれば足します。')
        ) : (
          <div className="field-row">
            {num(salary, setSalary, '給与の年収（額面・万円）')}
            {num(pension, setPension, '公的年金等の収入（年額・万円）')}
            <label className="field">
              年齢（2026年12月31日）
              <select value={over65 ? 'yes' : 'no'} onChange={(e) => setOver65(e.target.value === 'yes')}>
                <option value="no">65歳未満</option>
                <option value="yes">65歳以上</option>
              </select>
            </label>
          </div>
        )}
      </fieldset>

      <fieldset style={fieldset}>
        <legend style={legend}>所得控除（基礎控除は自動）</legend>
        <div className="field-row">
          {num(socialInsurance, setSocialInsurance, '社会保険料（年額・万円）')}
          {num(otherDeductions, setOtherDeductions, 'その他の所得控除（万円）', '生命保険料・地震保険料・医療費控除など（所得税の額）。')}
        </div>
        <div className="field-row">
          <label className="field">
            配偶者
            <select value={spouse} onChange={(e) => setSpouse(e.target.value as SpouseType)}>
              <option value="none">配偶者控除なし</option>
              <option value="general">配偶者控除あり（70歳未満）</option>
              <option value="elderly">配偶者控除あり（70歳以上）</option>
            </select>
          </label>
          {count(general, setGeneral, '扶養（16〜18歳・23〜69歳）')}
          {count(specific, setSpecific, '扶養（19〜22歳）')}
          {count(elderly, setElderly, '扶養（70歳以上）')}
          {count(under16, setUnder16, '16歳未満の子')}
        </div>
      </fieldset>

      <details style={{ marginBottom: 14 }}>
        <summary style={{ fontWeight: 600, fontSize: 'var(--fs-sm)', cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center' }}>
          詳しく（譲渡損失・級地・家族の扶養）
        </summary>
        <div style={{ marginTop: 10 }}>
          {num(capitalLoss, setCapitalLoss, '今年の上場株式等の譲渡損失（万円）', '申告分離課税のときだけ配当と損益通算します。前年以前からの繰越損失は扱いません。')}
          <label className="field">
            お住まいの級地（住民税の非課税判定）
            <select value={kyuchi} onChange={(e) => setKyuchi(Number(e.target.value) as Kyuchi)}>
              <option value={1}>1級地・わからない（1級地で判定）</option>
              <option value={2}>2級地</option>
              <option value={3}>3級地</option>
            </select>
          </label>
          <label className="field">
            あなたは家族の配偶者控除・扶養控除の対象になっていますか
            <select value={familyDependent} onChange={(e) => setFamilyDependent(e.target.value as FamilyDependent)}>
              <option value="no">いいえ</option>
              <option value="yes">はい</option>
              <option value="unknown">わからない</option>
            </select>
          </label>
        </div>
      </details>

      {hasDividend && (
        <>
          <div className="panel" aria-live="polite">
            <p style={{ margin: 0, fontWeight: 700 }}>
              {r.savingVsNone > 0
                ? `いちばん税が少ないのは ${METHOD_LABEL[r.best]}（申告不要より ${yen(r.savingVsNone)} 少ない）`
                : 'いちばん税が少ないのは 申告不要（申告しても税は減りません）'}
            </p>
            <p className="hint" style={{ margin: '4px 0 0' }}>
              国民健康保険・後期高齢者医療・介護の保険料、医療費の自己負担の区分、住民税非課税の判定への影響は含みません。
            </p>
            {r.best !== 'none' && (
              <div className="metric" style={{ marginTop: 8 }}>
                <span className="label">源泉徴収から戻る額</span>
                <span className="value">{best.refund.toLocaleString('ja-JP')}</span>
                <span className="unit">円</span>
              </div>
            )}
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))',
              gap: 10,
              marginTop: 10,
            }}
          >
            {METHODS.map((m) => {
              const x = r.methods[m];
              return (
                <div key={m} className={m === r.best ? 'panel' : 'panel quiet'} style={{ margin: 0, minWidth: 0 }}>
                  <p style={{ margin: 0, fontWeight: 700 }}>
                    {METHOD_LABEL[m]} {m === r.best && <span className="chip">いちばん少ない</span>}
                  </p>
                  <p style={{ margin: '4px 0 0', fontSize: 'var(--fs-lg)', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
                    {m === 'none' ? '精算なし' : signed(x.refund)}
                  </p>
                  <p className="hint" style={{ margin: 0 }}>
                    {m === 'none' ? '源泉徴収で終わり' : x.refund >= 0 ? '戻る額（所得税・住民税の合計）' : '追加で払う額（所得税・住民税の合計）'}
                  </p>
                  <dl className="kv" style={{ marginTop: 6 }}>
                    <div>
                      <dt>所得税（復興込み）</dt>
                      <dd>{yen(x.incomeTax)}</dd>
                    </div>
                    <div>
                      <dt>住民税</dt>
                      <dd>{yen(x.resident)}</dd>
                    </div>
                    {x.kintowari > 0 && (
                      <div>
                        <dt>うち均等割・森林環境税</dt>
                        <dd>{yen(x.kintowari)}</dd>
                      </div>
                    )}
                    <div>
                      <dt>配当控除</dt>
                      <dd>{yen(x.dividendCreditIncomeTax + x.dividendCreditResident)}</dd>
                    </div>
                    <div>
                      <dt>源泉徴収済み</dt>
                      <dd>{yen(x.withheldIncomeTax + x.withheldResident)}</dd>
                    </div>
                    {m !== 'none' && (
                      <div>
                        <dt>戻る額の内訳</dt>
                        <dd>
                          所得税 {signed(x.refundIncomeTax)}
                          <br />
                          住民税 {signed(x.refundResident)}
                        </dd>
                      </div>
                    )}
                    <div>
                      <dt>税の合計</dt>
                      <dd>{yen(x.totalTax)}</dd>
                    </div>
                    <div>
                      <dt>合計所得金額</dt>
                      <dd>{yen(x.totalIncome)}</dd>
                    </div>
                  </dl>
                </div>
              );
            })}
          </div>
          <p className="hint">
            所得税・住民税は、ほかの所得の分も含めた年間の額です（申告不要は源泉徴収分を足した額）。住民税の所得割は
令和9年度の分で、均等割は標準の額（3,000円）と森林環境税（1,000円）で概算しています。
          </p>

          {basicLoss && (
            <div className="note">
              {METHOD_LABEL[warnFor]}で申告すると合計所得金額が{manYen(basicLoss.threshold)}を超え、所得税の基礎控除が
              {manYen(basicLoss.before)}から{manYen(basicLoss.after)}に減ります（{manYen(basicLoss.before - basicLoss.after)}減）。上の税額にはこの減少を含めています。
            </div>
          )}
          {w.incomeIncrease[warnFor] > 0 && (
            <div className="note">
              申告すると合計所得金額が{yen(w.incomeIncrease[warnFor])}増え、国民健康保険・後期高齢者医療・介護保険の保険料、医療費の自己負担の区分、
              住民税非課税の判定に使われます（申告分離課税でも同じです）。
              <PublicToolLink slug="juminzei-hikazei">
                {' '}
                <ToolLink slug="juminzei-hikazei">住民税非課税の判定</ToolLink>
              </PublicToolLink>
              <PublicToolLink slug="kogaku-ryoyohi">
                {' '}
                <ToolLink slug="kogaku-ryoyohi">高額療養費の自己負担限度額</ToolLink>
              </PublicToolLink>
            </div>
          )}
          {w.lossNotOffsetInComprehensive && (
            <div className="note">総合課税を選ぶと、上場株式等の譲渡損失とは損益通算できません（申告分離課税なら通算できます）。</div>
          )}
          {w.residentBecomesTaxed[warnFor] && (
            <div className="note">
              申告すると住民税が非課税から課税に変わります（均等割・森林環境税がかかり始めます）。住民税非課税世帯向けの給付や保育料などにも影響することがあります。
              <PublicToolLink slug="juminzei-hikazei">
                {' '}
                <ToolLink slug="juminzei-hikazei">住民税非課税の判定</ToolLink>
              </PublicToolLink>
            </div>
          )}
          {family.length > 0 && (
            <div className="note">
              申告すると合計所得金額が{yen(r.methods[warnFor].totalIncome)}になり、ご家族の{family.map((f) => `${f.label}（合計所得${manYen(f.limit)}以下）`).join('・')}
              の所得要件を超えます。<strong>ご家族の税金が増えることがあります。</strong>
            </div>
          )}

          <p className="hint">{DISCLAIMER}</p>
        </>
      )}
    </div>
  );
}
