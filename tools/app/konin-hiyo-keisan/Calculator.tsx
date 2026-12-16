'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import {
  CHILD_AGE_LABELS,
  INCOME_LIMIT,
  MAX_CHILDREN,
  STATUTORY_SUPPORT_PER_CHILD,
  type ChildAgeBand,
  type IncomeKind,
} from '@/lib/yoikuhi';
import {
  LIVES_WITH_LABELS,
  calcKoninHiyo,
  toolUseAction,
  type KoninChild,
  type KoninComputation,
  type LivesWith,
} from '@/lib/konin-hiyo';
import { trackToolUse } from '@/lib/analytics';

/*
 * 入力は保存しない（localStorage にも URL にも残さない）。離婚・別居の情報は最も敏感な部類。
 * 仕様: docs/features/konin-hiyo-keisan.md
 */

const fmtYen = (yen: number) => `${Math.round(yen).toLocaleString('ja-JP')}円`;
const fmtMan = (yen: number) => `${Math.round(yen / 1_000) / 10}万円`;
const fmtManInt = (yen: number) => `${(yen / 10_000).toLocaleString('ja-JP')}万円`;

const INCOME_KINDS: { value: IncomeKind; label: string; hint: string }[] = [
  { value: 'salary', label: '給与所得者', hint: '源泉徴収票の「支払金額」' },
  { value: 'business', label: '自営業者', hint: '確定申告書の「課税される所得金額」' },
];

const AGE_BANDS = Object.keys(CHILD_AGE_LABELS) as ChildAgeBand[];
const SIDES: LivesWith[] = ['obligee', 'obligor'];

const manToYen = (man: string) => (Number(man) || 0) * 10_000;

/** スマホで押しやすい2択のセグメント（高さ 44px 前後） */
const segStyle = (on: boolean) => ({
  minHeight: 44,
  padding: '8px 4px',
  fontWeight: on ? 700 : 400,
  background: on ? 'var(--accent-soft)' : undefined,
});

export default function Calculator() {
  const [obligorIncome, setObligorIncome] = useState('500');
  const [obligorKind, setObligorKind] = useState<IncomeKind>('salary');
  const [obligeeIncome, setObligeeIncome] = useState('100');
  const [obligeeKind, setObligeeKind] = useState<IncomeKind>('salary');
  const [children, setChildren] = useState<KoninChild[]>([]);

  const result = calcKoninHiyo({
    obligorIncome: manToYen(obligorIncome),
    obligorKind,
    obligeeIncome: manToYen(obligeeIncome),
    obligeeKind,
    children,
  });

  // tool_use は結果が初めて出たとき（最初の操作）に1回だけ。区分と入れ替えの有無だけを送る
  const tracked = useRef(false);
  const trackOnce = () => {
    if (tracked.current) return;
    tracked.current = true;
    trackToolUse('konin-hiyo-keisan', toolUseAction(result));
  };

  const changeCount = (count: number) => {
    setChildren((prev) =>
      Array.from(
        { length: count },
        (_, i) => prev[i] ?? { band: '0-14' as ChildAgeBand, livesWith: 'obligee' as LivesWith },
      ),
    );
  };

  const updateChild = (index: number, patch: Partial<KoninChild>) => {
    setChildren((prev) => prev.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  };

  const incomeField = (
    id: string,
    label: string,
    value: string,
    setValue: (v: string) => void,
    kind: IncomeKind,
    setKind: (k: IncomeKind) => void,
  ) => (
    <div className="field">
      <label htmlFor={id}>{label}（万円）</label>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={0}
        step={25}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={trackOnce}
      />
      <div className="field-row" style={{ marginTop: 8 }}>
        {INCOME_KINDS.map((k) => (
          <label
            key={k.value}
            style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}
          >
            <input
              type="radio"
              name={`${id}-kind`}
              checked={kind === k.value}
              onChange={() => setKind(k.value)}
              style={{ width: 'auto' }}
            />
            <span>{k.label}</span>
          </label>
        ))}
      </div>
      <p className="hint">
        {INCOME_KINDS.find((k) => k.value === kind)!.hint}が年収にあたります。児童手当・児童扶養手当は年収に含めません。
      </p>
    </div>
  );

  const steps = (c: KoninComputation) => (
    <dl className="kv">
      <div>
        <dt>支払う側の基礎収入 X</dt>
        <dd>{fmtYen(c.obligorBasicIncome)}</dd>
      </div>
      <div>
        <dt>請求する側の基礎収入 Y</dt>
        <dd>{fmtYen(c.obligeeBasicIncome)}</dd>
      </div>
      <div>
        <dt>子の指数（請求する側 Cr／支払う側 Ca）</dt>
        <dd>
          {c.obligeeChildIndex}／{c.obligorChildIndex}
        </dd>
      </div>
      <div>
        <dt>請求する側の世帯の生活費 Z</dt>
        <dd>{fmtYen(c.obligeeHouseholdCost)}</dd>
      </div>
      <div>
        <dt>Z − Y（年額）</dt>
        <dd>{fmtYen(c.annual)}</dd>
      </div>
    </dl>
  );

  return (
    <div className="card">
      {incomeField(
        'obligor-income',
        '支払う側（義務者）の年収',
        obligorIncome,
        setObligorIncome,
        obligorKind,
        setObligorKind,
      )}

      {incomeField(
        'obligee-income',
        '請求する側（権利者）の年収',
        obligeeIncome,
        setObligeeIncome,
        obligeeKind,
        setObligeeKind,
      )}

      <div className="field">
        <span className="field-label">子の人数</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
          {[0, 1, 2, 3].map((n) => (
            <label key={n} style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}>
              <input
                type="radio"
                name="child-count"
                checked={children.length === n}
                onChange={() => {
                  changeCount(n);
                  trackOnce();
                }}
                style={{ width: 'auto' }}
              />
              <span>{n === 0 ? 'いない' : `${n}人`}</span>
            </label>
          ))}
        </div>
        <p className="hint">
          算定表は子{MAX_CHILDREN}人までです。4人以上は調停・弁護士相談の領域になります。
        </p>
      </div>

      {children.map((child, i) => (
        <div className="field" key={i}>
          <span className="field-label">{i + 1}人目の子</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16 }}>
            {AGE_BANDS.map((b) => (
              <label key={b} style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}>
                <input
                  type="radio"
                  name={`child-age-${i}`}
                  checked={child.band === b}
                  onChange={() => updateChild(i, { band: b })}
                  style={{ width: 'auto' }}
                />
                <span>{CHILD_AGE_LABELS[b]}</span>
              </label>
            ))}
          </div>
          <div
            className="field-row"
            role="group"
            aria-label={`${i + 1}人目の子が住んでいる側`}
            style={{ gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}
          >
            {SIDES.map((side) => (
              <button
                key={side}
                type="button"
                aria-pressed={child.livesWith === side}
                onClick={() => {
                  updateChild(i, { livesWith: side });
                  trackOnce();
                }}
                style={segStyle(child.livesWith === side)}
              >
                {LIVES_WITH_LABELS[side]}
              </button>
            ))}
          </div>
        </div>
      ))}

      {result.outOfRange ? (
        <div className="panel">
          <p style={{ margin: 0, fontWeight: 700 }}>算定表の範囲外です</p>
          <ul style={{ marginBottom: 0 }}>
            {result.reasons.includes('obligor-income') && (
              <li>
                支払う側の年収が算定表の上限（給与{fmtManInt(INCOME_LIMIT.salary)}／自営
                {fmtManInt(INCOME_LIMIT.business)}）を超えています
              </li>
            )}
            {result.reasons.includes('obligee-income') && (
              <li>
                請求する側の年収が算定表の上限（給与{fmtManInt(INCOME_LIMIT.salary)}／自営
                {fmtManInt(INCOME_LIMIT.business)}）を超えています
              </li>
            )}
            {result.reasons.includes('children-count') && (
              <li>子の人数が算定表の範囲（{MAX_CHILDREN}人まで）を超えています</li>
            )}
          </ul>
          <p className="hint" style={{ marginBottom: 0 }}>
            算定表の範囲を超える場合、方式をそのまま延長した額が妥当とは限らず、実務では個別の事情を踏まえて調整されます。<strong>調停・審判や弁護士への相談の領域</strong>
            なので、このツールでは金額を出しません。
          </p>
        </div>
      ) : (
        <>
          <div className="panel">
            {result.swapped && (
              <p style={{ marginTop: 0, fontWeight: 700 }}>
                入力した「支払う側」は、支払う側になりません。立場を入れ替えると、入力した「請求する側」が支払う目安は次のとおりです。
              </p>
            )}
            {result.monthly > 0 && result.range ? (
              <>
                <div className="metric">
                  <span className="label">
                    {result.swapped ? '逆向きに請求できる婚姻費用の月額の目安' : '婚姻費用の月額の目安'}
                  </span>
                  <span className="value">{result.monthly.toLocaleString('ja-JP')}</span>
                  <span className="unit">円</span>
                </div>
                <p className="hint" style={{ marginTop: 4 }}>
                  算定表の欄は<strong>{result.range.label}</strong>
                  {result.tableNumber !== null && `（表${result.tableNumber}）`}。年額にすると約
                  {fmtMan(result.annual)}
                </p>
                {result.tableNumber === null && (
                  <p className="hint">
                    子が支払う側と住んでいる・双方に分かれて住んでいる組み合わせは算定表に無いので、標準算定方式の式による<strong>手計算の目安</strong>です。
                  </p>
                )}
              </>
            ) : (
              <p style={{ margin: 0, fontWeight: 700 }}>
                どちらの向きでも、支払う側になりません（分担額は0円です）。
              </p>
            )}
            <p className="note" style={{ marginTop: 12, marginBottom: 0 }}>
              <strong>この額は目安です。</strong>
              実際の婚姻費用は夫婦の協議・調停・審判で決まります。算定表は標準的な家庭を前提にしたもので、住宅ローン・私立学校の学費・持病の医療費など個別の事情があれば増減します。
            </p>
          </div>

          {result.beyondObligeeAxis && (
            <p className="hint">
              請求する側の年収が算定表の横軸の上限を超えているため、印刷された算定表の升目とは突き合わせられません（標準算定方式の計算式で算出しています）。
            </p>
          )}

          <div className="panel quiet">
            <p style={{ marginTop: 0, fontWeight: 700 }}>離婚が成立した後の養育費</p>
            {result.afterDivorce.kind === 'no-children' && (
              <p style={{ margin: 0 }}>子がいないので、離婚後の養育費はありません。</p>
            )}
            {result.afterDivorce.kind === 'split-unsupported' && (
              <p style={{ margin: 0 }}>
                子が双方に分かれて住む（または全員が支払う側と住む）場合の養育費は、算定表では出せません。
              </p>
            )}
            {result.afterDivorce.kind === 'amount' && (
              <>
                <dl className="kv">
                  <div>
                    <dt>養育費の月額の目安</dt>
                    <dd>
                      {fmtYen(result.afterDivorce.yoikuhi.monthly)}（{result.afterDivorce.yoikuhi.range.label}）
                    </dd>
                  </div>
                </dl>
                <p className="hint" style={{ marginTop: 8 }}>
                  取り決めずに離婚した場合は、法定養育費（子1人月
                  {STATUTORY_SUPPORT_PER_CHILD / 10_000}万円・この場合は月
                  {fmtYen(result.afterDivorce.yoikuhi.statutoryMonthly)}。2026年4月1日以降の離婚）を請求できます。詳しくは<Link href="/yoikuhi-keisan/">養育費 計算機</Link>へ。
                </p>
              </>
            )}
            <p className="hint" style={{ marginBottom: 0 }}>
              婚姻費用は配偶者本人の生活費を含むので、養育費より高くなるのがふつうです。離婚が成立すると婚姻費用は止まり、養育費に切り替わります。
            </p>
          </div>

          <details className="panel quiet">
            <summary style={{ cursor: 'pointer' }}>計算の途中（基礎収入 X・Y と Z）</summary>
            {result.swapped && <p className="hint">入れ替えた後の向きの値です。</p>}
            {steps(result.effective)}
            <p className="hint" style={{ marginTop: 8 }}>
              基礎収入 ＝ 年収 × 基礎収入割合（支払う側{Math.round(result.effective.obligorRate * 100)}%・請求する側{Math.round(result.effective.obligeeRate * 100)}%）。Z ＝（X ＋ Y）×（100 ＋ Cr）÷
              （200 ＋ Cr ＋ Ca）、分担額 ＝ Z − Y。
            </p>
          </details>
        </>
      )}
    </div>
  );
}
