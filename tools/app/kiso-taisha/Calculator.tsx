'use client';

import { useEffect, useRef, useState } from 'react';
import { trackToolUse } from '@/lib/analytics';
import { formatTenths } from '@/lib/bmi';
import {
  AGE_MAX,
  AGE_MIN,
  ageGroupFor,
  availablePalLevels,
  calcKiso,
  FRAILTY_NOTE_AGE,
  formatKcal,
  HEIGHT_MAX_CM,
  HEIGHT_MIN_CM,
  MATERNITY_LABELS,
  MINOR_MESSAGE,
  PAL_DESCRIPTIONS,
  PAL_LABELS,
  round10,
  WEEKS_MAX,
  WEIGHT_MAX_KG,
  WEIGHT_MIN_KG,
  type KisoResult,
  type Maternity,
  type PalLevel,
  type PlanResult,
  type Sex,
} from '@/lib/kiso-taisha';

/** 入力欄の文字列を数にする。空欄は null、数でなければ NaN */
function num(s: string): number | null {
  const t = s.trim().replace(/[０-９．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

const kcal = (v: number) => `${formatKcal(v)} kcal`;
const kcal10 = (v: number) => `約 ${formatKcal(round10(v))} kcal`;

/**
 * 基礎代謝・必要カロリーの計算UI。ロジックは持たせない（すべて lib/kiso-taisha.ts）。
 *
 * 初期値は 30〜49歳女性の参照体位に近い 158cm／53kg・PAL ふつう（仕様「出し方」3）。
 * **入力値は送信しない。** `tool_use` は、利用者が入力を変えて最初に答えが出たときに1回だけ送る
 * （初期値のまま開いただけでは送らない）。
 */
export default function Calculator() {
  const [sex, setSex] = useState<Sex>('female');
  const [age, setAge] = useState('35');
  const [height, setHeight] = useState('158');
  const [weight, setWeight] = useState('53');
  const [pal, setPal] = useState<PalLevel>('normal');
  const [maternity, setMaternity] = useState<Maternity>('none');
  const [target, setTarget] = useState('');
  const [weeks, setWeeks] = useState('');
  const touched = useRef(false);
  const tracked = useRef(false);

  const a = num(age);
  const h = num(height);
  const w = num(weight);
  const t = num(target);
  const wk = num(weeks);

  const ageValue = a === null || Number.isNaN(a) ? null : a;
  const group = ageValue !== null && Number.isInteger(ageValue) ? ageGroupFor(ageValue) : null;
  const levels = group ? availablePalLevels(group) : (['low', 'normal', 'high'] as PalLevel[]);
  const is75 = group === '75+';
  const effectivePal: PalLevel = levels.includes(pal) ? pal : 'normal';

  const r: KisoResult | null =
    ageValue !== null && h !== null && w !== null
      ? calcKiso({
          sex,
          age: ageValue,
          heightCm: h,
          weightKg: w,
          pal: effectivePal,
          maternity: sex === 'female' ? maternity : 'none',
          targetWeightKg: t === null || Number.isNaN(t) ? null : t,
          weeks: wk === null || Number.isNaN(wk) ? null : wk,
        })
      : ageValue !== null && ageValue < AGE_MIN
        ? { kind: 'minor', age: ageValue }
        : null;

  const touch = () => {
    touched.current = true;
  };

  useEffect(() => {
    if (tracked.current || !touched.current) return;
    if (r && r.kind === 'ok') {
      tracked.current = true;
      trackToolUse('kiso-taisha', 'calculate');
    }
  });

  const palDescriptions = is75 ? PAL_DESCRIPTIONS.elderly75 : PAL_DESCRIPTIONS.adult;
  const pregnantOrNursing = sex === 'female' && maternity !== 'none';

  return (
    <div className="card">
      <div className="field-row">
        <div className="field">
          <label htmlFor="kt-sex">性別</label>
          <select
            id="kt-sex"
            value={sex}
            onChange={(e) => {
              touch();
              setSex(e.target.value as Sex);
            }}
          >
            <option value="female">女性</option>
            <option value="male">男性</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="kt-age">年齢（歳）</label>
          <input
            id="kt-age"
            type="number"
            inputMode="numeric"
            min={AGE_MIN}
            max={AGE_MAX}
            step={1}
            value={age}
            onChange={(e) => {
              touch();
              setAge(e.target.value);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="kt-height">身長（cm）</label>
          <input
            id="kt-height"
            type="number"
            inputMode="decimal"
            min={HEIGHT_MIN_CM}
            max={HEIGHT_MAX_CM}
            step={0.1}
            value={height}
            onChange={(e) => {
              touch();
              setHeight(e.target.value);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="kt-weight">体重（kg）</label>
          <input
            id="kt-weight"
            type="number"
            inputMode="decimal"
            min={WEIGHT_MIN_KG}
            max={WEIGHT_MAX_KG}
            step={0.1}
            value={weight}
            onChange={(e) => {
              touch();
              setWeight(e.target.value);
            }}
          />
        </div>
      </div>

      <div className="field">
        <label htmlFor="kt-pal">身体活動レベル</label>
        <select
          id="kt-pal"
          value={effectivePal}
          onChange={(e) => {
            touch();
            setPal(e.target.value as PalLevel);
          }}
        >
          {levels.map((l) => (
            <option key={l} value={l}>
              {PAL_LABELS[l]}：{palDescriptions[l]}
            </option>
          ))}
        </select>
        {is75 && (
          <p className="hint" style={{ margin: '4px 0 0' }}>
            75歳以上は食事摂取基準で「高い」が設けられていないため、「低い」「ふつう」から選びます。
          </p>
        )}
      </div>

      <div className="field-row">
        {sex === 'female' && (
          <div className="field">
            <label htmlFor="kt-maternity">妊娠・授乳</label>
            <select
              id="kt-maternity"
              value={maternity}
              onChange={(e) => {
                touch();
                setMaternity(e.target.value as Maternity);
              }}
            >
              {(Object.keys(MATERNITY_LABELS) as Maternity[]).map((m) => (
                <option key={m} value={m}>
                  {MATERNITY_LABELS[m]}
                </option>
              ))}
            </select>
          </div>
        )}
        {!pregnantOrNursing && (
          <>
            <div className="field">
              <label htmlFor="kt-target">目標体重（kg・任意）</label>
              <input
                id="kt-target"
                type="number"
                inputMode="decimal"
                min={WEIGHT_MIN_KG}
                max={WEIGHT_MAX_KG}
                step={0.1}
                placeholder="空欄でも計算できます"
                value={target}
                onChange={(e) => {
                  touch();
                  setTarget(e.target.value);
                }}
              />
            </div>
            <div className="field">
              <label htmlFor="kt-weeks">期間（週・任意）</label>
              <input
                id="kt-weeks"
                type="number"
                inputMode="numeric"
                min={1}
                max={WEEKS_MAX}
                step={1}
                placeholder="例：12"
                value={weeks}
                onChange={(e) => {
                  touch();
                  setWeeks(e.target.value);
                }}
              />
            </div>
          </>
        )}
      </div>

      <Result r={r} sex={sex} age={ageValue} heightCm={h} weightKg={w} />
    </div>
  );
}

function Result({
  r,
  sex,
  age,
  heightCm,
  weightKg,
}: {
  r: KisoResult | null;
  sex: Sex;
  age: number | null;
  heightCm: number | null;
  weightKg: number | null;
}) {
  if (!r) {
    return (
      <div className="panel quiet">
        <p className="hint" style={{ margin: 0 }}>
          性別・年齢・身長・体重を入れると、基礎代謝量と1日の推定エネルギー必要量が出ます。入力した値はこの端末の中だけで計算し、どこにも送信しません。
        </p>
      </div>
    );
  }
  if (r.kind === 'minor') {
    return (
      <div className="panel quiet" role="status">
        <p style={{ margin: 0 }}>{MINOR_MESSAGE}</p>
        <p className="hint" style={{ margin: '6px 0 0' }}>
          食事摂取基準の子どもの推定エネルギー必要量は、ページ下の表に載せています。
        </p>
      </div>
    );
  }
  if (r.kind === 'invalid') {
    return (
      <div className="panel quiet" role="status">
        <p className="hint" style={{ margin: 0 }}>
          年齢は{AGE_MIN}〜{AGE_MAX}歳（整数）、身長は{HEIGHT_MIN_CM}〜{HEIGHT_MAX_CM}cm、体重は{WEIGHT_MIN_KG}〜
          {WEIGHT_MAX_KG}
          kgの範囲で入れてください。
        </p>
      </div>
    );
  }

  const left = { textAlign: 'left' } as const;
  const addNote =
    r.maternityAddition > 0 ? `（${MATERNITY_LABELS[r.maternity]}の付加量 +${r.maternityAddition} kcal 込み）` : '';

  return (
    <>
      <div data-print="sheet">
        <div className="panel" role="status" aria-live="polite">
          <p className="hint" style={{ margin: '0 0 6px' }}>
            {sex === 'male' ? '男性' : '女性'}・{age}歳・{heightCm}cm・
            {weightKg}kg・身体活動レベル「{PAL_LABELS[r.pal]}」（
            {r.palValue.toFixed(2)}）
          </p>
          <div className="metric">
            <span className="label">1日の推定エネルギー必要量</span>
            <span className="value">
              {formatKcal(round10(Math.min(r.eer.dietary, r.eer.nihn)))}〜
              {formatKcal(round10(Math.max(r.eer.dietary, r.eer.nihn)))}
            </span>
            <span className="unit">kcal</span>
          </div>
          {addNote && (
            <p className="hint" style={{ margin: '2px 0 0' }}>
              {addNote}
            </p>
          )}

          <h3 style={{ fontSize: '1rem', margin: '14px 0 4px' }}>基礎代謝量（2つの方法）</h3>
          <dl className="kv">
            <div>
              <dt>食事摂取基準の方法（基礎代謝基準値 × 体重）</dt>
              <dd>{kcal(r.bmr.dietary)}</dd>
            </div>
            <div>
              <dt>国立健康・栄養研究所の式（身長・年齢も使う）</dt>
              <dd>{kcal(r.bmr.nihn)}</dd>
            </div>
          </dl>
          {r.diffNote && (
            <p className="hint" style={{ margin: '4px 0 0' }}>
              2つの差が {Math.round(r.diffRatio * 100)}% あります。体重が参照体重（{r.groupLabel}
              の平均的な体格）から離れているほど、体重だけを使う方法はずれます。
            </p>
          )}
          {r.nihnAgeNote && (
            <p className="hint" style={{ margin: '4px 0 0' }}>
              国立健康・栄養研究所の式は、妥当性が確かめられた年齢が 79 歳までです。80
              歳以上では参考にとどめてください。
            </p>
          )}

          <h3 style={{ fontSize: '1rem', margin: '14px 0 4px' }}>身体活動レベル別の1日の必要量</h3>
          <div className="stack-wrap">
            <table className="stack-table">
              <thead>
                <tr>
                  <th style={left}>活動レベル</th>
                  <th>食事摂取基準の方法</th>
                  <th>研究所の式</th>
                  <th>平均的な体格の人（参考表2）</th>
                </tr>
              </thead>
              <tbody>
                {r.eerRows.map((row) => (
                  <tr key={row.level} style={row.level === r.pal ? { fontWeight: 700 } : undefined}>
                    <td style={left} data-label="活動レベル">
                      {PAL_LABELS[row.level]}（{row.pal.toFixed(2)}）{row.level === r.pal ? '← 選択中' : ''}
                    </td>
                    <td data-label="食事摂取基準の方法">{kcal10(row.dietary)}</td>
                    <td data-label="研究所の式">{kcal10(row.nihn)}</td>
                    <td data-label="平均的な体格の人">{kcal(row.reference)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint" style={{ margin: '6px 0 0' }}>
            「平均的な体格の人」は、食事摂取基準（2025年版）参考表2 の{sex === 'male' ? '男性' : '女性'}・{r.groupLabel}
            の値（参照体位の人の推定値）です。
          </p>
          <p className="hint" style={{ margin: '6px 0 0' }}>
            推定値です。実際の必要量は体重の変化で確かめてください（食事摂取基準も、エネルギーの過不足は体重・BMI
            の変化で評価するよう求めています）。
          </p>
        </div>

        {r.plan && <PlanPanel plan={r.plan} age={age ?? 0} />}

        <p className="hint" style={{ margin: '8px 0 0' }}>
          出典：厚生労働省「日本人の食事摂取基準（2025年版）」策定検討会報告書（エネルギー）／Ganpule ほか, Eur J Clin
          Nutr 2007;61:1256-1261。 計算：無料計算ツール集 hasokon.com/tools/kiso-taisha/
        </p>
      </div>

      <p style={{ margin: '12px 0 0' }}>
        <button
          type="button"
          style={{ width: 'auto' }}
          onClick={() => {
            trackToolUse('kiso-taisha', 'print');
            window.print();
          }}
        >
          結果を印刷する
        </button>
      </p>
    </>
  );
}

function PlanPanel({ plan, age }: { plan: PlanResult; age: number }) {
  const bmi = `目標体重の BMI は ${formatTenths(plan.targetBmiTenths)}（${plan.band.label}の目標 ${formatTenths(plan.band.lowerTenths)}〜${formatTenths(plan.band.upperTenths - 1)}）`;
  const frailty =
    'frailtyNote' in plan && plan.frailtyNote ? (
      <p className="hint" style={{ margin: '6px 0 0' }}>
        {FRAILTY_NOTE_AGE}
        歳以上の急な減量は、筋肉量の低下（フレイル）につながりやすくなります。減量を始める前に、かかりつけ医に相談してください。
      </p>
    ) : null;
  const caveat = (
    <p className="hint" style={{ margin: '6px 0 0' }}>
      体脂肪 1kg ≒ 約 7,000 kcal
      は目安です。体は減量とともに消費が落ちるので、同じ食事でも減り方はだんだん緩やかになります。
    </p>
  );

  if (plan.kind === 'belowTargetBmi') {
    return (
      <div className="panel quiet" role="status">
        <p style={{ margin: 0, fontWeight: 700 }}>
          目標体重が、{plan.band.label}の目標とする BMI の下限（
          {formatTenths(plan.band.lowerTenths)}
          ）を下回るため、減量の計算はしません。
        </p>
        <p style={{ margin: '6px 0 0' }}>
          {bmi}。この身長なら、目標とする BMI の範囲に入る体重の下限は {formatTenths(plan.minWeightTenths)}kg です。
        </p>
        {age >= FRAILTY_NOTE_AGE && (
          <p className="hint" style={{ margin: '6px 0 0' }}>
            65歳以上は、フレイル（筋肉量や体の機能の低下）の予防の観点から、目標とする BMI の下限が 21.5
            とされています。
          </p>
        )}
      </div>
    );
  }
  if (plan.kind === 'notLoss') {
    return (
      <div className="panel quiet" role="status">
        <p style={{ margin: 0 }}>{bmi}。目標体重が今の体重以上なので、減らす計算はしません。</p>
      </div>
    );
  }
  if (plan.kind === 'noPeriod') {
    return (
      <div className="panel quiet" role="status">
        <p style={{ margin: 0 }}>{bmi}。</p>
        <p style={{ margin: '6px 0 0' }}>
          {formatTenths(Math.round(plan.lossKg * 10))}kg 減らすには、目安で合計 約 {formatKcal(plan.totalKcal)} kcal。
          1日の摂取を基礎代謝より下げない範囲では、
          <strong>最短でも {plan.minWeeks} 週</strong>
          かかります。期間を入れると1日の目安を出します。
        </p>
        {caveat}
        {frailty}
      </div>
    );
  }
  if (plan.kind === 'tooFast') {
    return (
      <div className="panel quiet" role="status">
        <p style={{ margin: 0, fontWeight: 700 }}>この期間では無理があります。期間を延ばしてください。</p>
        <p style={{ margin: '6px 0 0' }}>
          1日の摂取が基礎代謝量を下回る計画になります。基礎代謝を下回らない範囲では、
          {formatTenths(Math.round(plan.lossKg * 10))}kg 減らすのに
          <strong>最短でも {plan.minWeeks} 週</strong>かかります。
        </p>
        <p className="hint" style={{ margin: '6px 0 0' }}>
          {bmi}。
        </p>
        {caveat}
        {frailty}
      </div>
    );
  }
  return (
    <div className="panel" role="status">
      <p style={{ margin: 0 }}>{bmi}。</p>
      <dl className="kv" style={{ marginTop: 6 }}>
        <div>
          <dt>
            減らす量 {formatTenths(Math.round(plan.lossKg * 10))}kg・期間 {plan.weeks}週の計画なら、1日あたり
          </dt>
          <dd>約 {formatKcal(round10(plan.dailyDeficit))} kcal 少なく</dd>
        </div>
        <div>
          <dt>1日の摂取の目安</dt>
          <dd>{kcal10(plan.dailyIntake)}</dd>
        </div>
        <div>
          <dt>下回らない下限（基礎代謝量・2つのうち低いほう）</dt>
          <dd>{kcal(plan.floor)}</dd>
        </div>
      </dl>
      <p className="hint" style={{ margin: '6px 0 0' }}>
        摂取の目安は、2つの方法のうち低いほうの必要量から引いています（控えめな側）。最短の期間は {plan.minWeeks}{' '}
        週です。
      </p>
      {caveat}
      {frailty}
    </div>
  );
}
