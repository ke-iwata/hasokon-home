'use client';

import { useMemo, useRef, useState } from 'react';
import { trackToolUse } from '@/lib/analytics';
import {
  DEFAULT_FOOD_ID,
  FOODS,
  FRACTIONS,
  JP_UNIT_LABEL,
  QUICK_FOOD_IDS,
  SERVINGS_MAX,
  US_UNIT_LABEL,
  combineAmount,
  convert,
  convertUs,
  fahrenheitToCelsius,
  findFood,
  formatCups,
  formatGrams,
  formatMl,
  formatOven,
  formatQuarter,
  isConvertError,
  parseAmountText,
  quickTable,
  roundQuarter,
  searchFoods,
  servingsFactor,
  toggleFraction,
  unitAfterFoodChange,
  unitsFor,
  type ConvertError,
  type ConvertResult,
  type Food,
  type FractionId,
  type JpUnit,
  type UsUnit,
} from '@/lib/ryori-keiryo';

/**
 * 料理の計量 換算の UI。計算は lib/ryori-keiryo.ts だけが持つ。
 *
 * 仕様: docs/features/ryori-keiryo-kansan.md
 *
 * - 入力は URL にも localStorage にも残さない
 * - `tool_use` は初回の換算で 1 回（convert）と、タブの切り替え（tab-jp / tab-us）だけ。食材・量は送らない
 * - 2 つのタブは常にマウントしたまま表示だけ切り替える（入力を消さない）
 */

const SLUG = 'ryori-keiryo';

const buttonStyle = (active = false): React.CSSProperties => ({
  minHeight: 44,
  padding: '8px 14px',
  borderRadius: 8,
  border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
  background: active ? 'var(--accent-soft)' : 'var(--surface)',
  color: 'var(--text)',
  fontSize: 'var(--fs-sm)',
  fontWeight: 600,
  cursor: 'pointer',
});

const chipButton = (active: boolean): React.CSSProperties => ({
  cursor: 'pointer',
  padding: '6px 12px',
  minHeight: 36,
  borderColor: active ? 'var(--accent)' : undefined,
  background: active ? 'var(--accent-soft)' : undefined,
  color: active ? 'var(--text)' : undefined,
});

/** iOS Safari は 16px 未満の入力欄で拡大するので 16px */
const inputStyle: React.CSSProperties = { fontSize: 16, width: '100%', minWidth: 0, fontVariantNumeric: 'tabular-nums' };

const JP_UNITS_ORDER: JpUnit[] = ['tsp', 'tbsp', 'cup', 'go', 'ml', 'g'];
const US_UNITS: UsUnit[] = ['cup', 'tbsp', 'tsp', 'floz', 'oz', 'lb', 'stick'];

type Tab = 'jp' | 'us';

function unitLabel(u: JpUnit): string {
  if (u === 'cup') return 'カップ（200mL）';
  if (u === 'go') return '合（180mL）';
  return JP_UNIT_LABEL[u];
}

export default function Calculator() {
  const [tab, setTab] = useState<Tab>('jp');
  const [foodId, setFoodId] = useState(DEFAULT_FOOD_ID);
  const [query, setQuery] = useState('');

  // 日本の計量
  const [whole, setWhole] = useState('1');
  const [fraction, setFraction] = useState<FractionId>('none');
  const [textMode, setTextMode] = useState(false);
  const [text, setText] = useState('1');
  const [unit, setUnit] = useState<JpUnit>('tbsp');

  // 人数
  const [scaleMode, setScaleMode] = useState<'servings' | 'factor'>('servings');
  const [fromServings, setFromServings] = useState('4');
  const [toServings, setToServings] = useState('4');
  const [factorText, setFactorText] = useState('1');

  // 海外レシピ
  const [usText, setUsText] = useState('1');
  const [usUnit, setUsUnit] = useState<UsUnit>('cup');
  const [fahrenheit, setFahrenheit] = useState('350');

  const tracked = useRef(false);
  const trackFirst = () => {
    if (tracked.current) return;
    tracked.current = true;
    trackToolUse(SLUG, 'convert');
  };

  const food = findFood(foodId) as Food;
  const units = unitsFor(food);

  const pickFood = (id: string) => {
    const next = findFood(id);
    if (!next) return;
    setFoodId(id);
    setUnit((u) => unitAfterFoodChange(u, next));
  };

  const switchTab = (next: Tab) => {
    if (next === tab) return;
    setTab(next);
    if (next === 'us') trackToolUse(SLUG, 'tab-us');
    else trackToolUse(SLUG, 'tab-jp');
  };

  const amount = textMode ? parseAmountText(text) : combineAmount(whole, fraction);

  const factor = useMemo(() => {
    if (scaleMode === 'servings') return servingsFactor(Number(fromServings), Number(toServings));
    return parseAmountText(factorText);
  }, [scaleMode, fromServings, toServings, factorText]);

  const jp = useMemo(
    () => (factor === null ? ({ error: '人数は 1〜20 人、倍率は 0 より大きい数で入れてください' } as ConvertError) : convert(foodId, amount, unit, factor)),
    [foodId, amount, unit, factor],
  );
  const us = useMemo(() => convertUs(foodId, parseAmountText(usText), usUnit), [foodId, usText, usUnit]);
  const celsius = fahrenheit.trim() === '' ? null : fahrenheitToCelsius(Number(fahrenheit));

  const filtered = searchFoods(query);

  /** 早見表のセルを押したら計算機に入れる */
  const fromQuickTable = (id: string, u: 'tsp' | 'tbsp' | 'cup') => {
    pickFood(id);
    setTab('jp');
    setTextMode(false);
    setWhole('1');
    setFraction('none');
    setUnit(u);
    setScaleMode('servings');
    setFromServings('4');
    setToServings('4');
    trackFirst();
    if (typeof window !== 'undefined') document.getElementById('ryori-keiryo-calc')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <>
      <div className="card" id="ryori-keiryo-calc">
        <div style={{ display: 'flex', gap: 8, marginBottom: 14 }} role="group" aria-label="換算のしかた">
          <button type="button" style={buttonStyle(tab === 'jp')} aria-pressed={tab === 'jp'} onClick={() => switchTab('jp')}>
            日本の計量
          </button>
          <button type="button" style={buttonStyle(tab === 'us')} aria-pressed={tab === 'us'} onClick={() => switchTab('us')}>
            海外レシピ（US）
          </button>
        </div>

        {/* 食材（両方のタブで共通） */}
        <div className="field">
          <span className="field-label">食材</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
            {QUICK_FOOD_IDS.map((id) => {
              const f = findFood(id) as Food;
              return (
                <button key={id} type="button" className="chip" style={chipButton(foodId === id)} aria-pressed={foodId === id} onClick={() => pickFood(id)}>
                  {f.name.replace(/（.*）/, '')}
                </button>
              );
            })}
          </div>
          <div className="field-row">
            <label style={{ display: 'block' }}>
              <span className="hint">ほかの食材を探す</span>
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="例：はちみつ" style={inputStyle} />
            </label>
            <label style={{ display: 'block' }}>
              <span className="hint">食材を選ぶ（{FOODS.length}品目）</span>
              <select value={foodId} onChange={(e) => pickFood(e.target.value)} style={inputStyle}>
                {!filtered.some((f) => f.id === foodId) && <option value={foodId}>{food.name}</option>}
                {filtered.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div hidden={tab !== 'jp'}>
          <div className="field">
            <span className="field-label">量</span>
            {textMode ? (
              <input
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onBlur={trackFirst}
                placeholder="例：1 1/2・1/2・2.5"
                aria-label="量（テキスト）"
                style={inputStyle}
              />
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={whole}
                  onChange={(e) => setWhole(e.target.value)}
                  onBlur={trackFirst}
                  aria-label="量（整数）"
                  style={{ ...inputStyle, width: 72 }}
                />
                <span aria-hidden="true">と</span>
                {FRACTIONS.map((fr) => (
                  <button
                    key={fr}
                    type="button"
                    className="chip"
                    style={chipButton(fraction === fr)}
                    aria-pressed={fraction === fr}
                    onClick={() => {
                      setFraction((cur) => (fr === 'none' ? 'none' : toggleFraction(cur, fr)));
                      trackFirst();
                    }}
                  >
                    {fr === 'none' ? 'なし' : fr}
                  </button>
                ))}
              </div>
            )}
            <p className="hint" style={{ margin: '6px 0 0' }}>
              <button
                type="button"
                onClick={() => {
                  if (!textMode && amount !== null) setText(String(Math.round(amount * 1000) / 1000));
                  setTextMode((m) => !m);
                }}
                style={{ background: 'none', border: 'none', padding: 0, color: 'var(--accent-strong)', textDecoration: 'underline', cursor: 'pointer', font: 'inherit' }}
              >
                {textMode ? '整数と分数ボタンで入れる' : 'テキストで入れる（1 1/2・2.5 など）'}
              </button>
            </p>
          </div>

          <div className="field">
            <span className="field-label">単位</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }} role="group" aria-label="単位">
              {JP_UNITS_ORDER.filter((u) => units.includes(u)).map((u) => (
                <button key={u} type="button" className="chip" style={chipButton(unit === u)} aria-pressed={unit === u} onClick={() => setUnit(u)}>
                  {unitLabel(u)}
                </button>
              ))}
            </div>
          </div>

          <details style={{ marginBottom: 8 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>人数を変える（レシピの◯人分 → 作る人数）</summary>
            <div style={{ display: 'flex', gap: 8, margin: '10px 0' }}>
              <button type="button" style={buttonStyle(scaleMode === 'servings')} aria-pressed={scaleMode === 'servings'} onClick={() => setScaleMode('servings')}>
                人数で
              </button>
              <button type="button" style={buttonStyle(scaleMode === 'factor')} aria-pressed={scaleMode === 'factor'} onClick={() => setScaleMode('factor')}>
                倍率で
              </button>
            </div>
            {scaleMode === 'servings' ? (
              <div className="field-row">
                <label>
                  レシピの人数
                  <select value={fromServings} onChange={(e) => setFromServings(e.target.value)} style={inputStyle}>
                    {Array.from({ length: SERVINGS_MAX }, (_, i) => String(i + 1)).map((n) => (
                      <option key={n} value={n}>
                        {n}人分
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  作る人数
                  <select value={toServings} onChange={(e) => setToServings(e.target.value)} style={inputStyle}>
                    {Array.from({ length: SERVINGS_MAX }, (_, i) => String(i + 1)).map((n) => (
                      <option key={n} value={n}>
                        {n}人分
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            ) : (
              <label>
                倍率（0.5・1.5 など）
                <input type="text" inputMode="decimal" value={factorText} onChange={(e) => setFactorText(e.target.value)} style={inputStyle} />
              </label>
            )}
          </details>

          <Result r={jp} inputUnit={unit} factor={factor} />
        </div>

        <div hidden={tab !== 'us'}>
          <div className="field-row">
            <label>
              量（1 1/2・0.5 など）
              <input type="text" value={usText} onChange={(e) => setUsText(e.target.value)} onBlur={trackFirst} style={inputStyle} />
            </label>
            <label>
              単位
              <select value={usUnit} onChange={(e) => setUsUnit(e.target.value as UsUnit)} style={inputStyle}>
                {US_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {US_UNIT_LABEL[u]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {usUnit === 'stick' && foodId !== 'butter' && (
            <p className="hint" style={{ margin: '6px 0 0' }}>
              stick はバターの単位なので、食材はバターとして換算します。
            </p>
          )}
          <Result r={us} inputUnit={null} factor={1} />

          <div className="field" style={{ marginTop: 18, marginBottom: 0 }}>
            <label>
              オーブンの温度（°F）
              <input type="text" inputMode="decimal" value={fahrenheit} onChange={(e) => setFahrenheit(e.target.value)} onBlur={trackFirst} style={inputStyle} />
            </label>
            {celsius ? (
              <p style={{ margin: '8px 0 0' }}>
                {fahrenheit}°F ＝ <strong>{celsius.celsius}℃</strong>（オーブンなら{formatOven(celsius)}）
              </p>
            ) : (
              <p className="hint" style={{ margin: '8px 0 0' }}>
                °F の数を入れてください。
              </p>
            )}
          </div>
        </div>
      </div>

      <h2>大さじ・小さじ・カップの重さ早見表</h2>
      <p>
        1 杯をすりきりで量ったときの重さ（g）です。数字を押すと、上の計算機にその量が入ります。
        「－」は出典に値が無いもの（カップで量らない食材など）です。
      </p>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th scope="col">食材</th>
              <th scope="col">小さじ 1（5mL）</th>
              <th scope="col">大さじ 1（15mL）</th>
              <th scope="col">カップ 1（200mL）</th>
            </tr>
          </thead>
          <tbody>
            {quickTable().map((row) => (
              <tr key={row.food.id}>
                <th scope="row" style={{ fontWeight: 400 }}>
                  {row.food.name}
                </th>
                {(['tsp', 'tbsp', 'cup'] as const).map((u) => (
                  <td key={u} style={{ textAlign: 'right' }}>
                    {row[u] === null ? (
                      '－'
                    ) : (
                      <button
                        type="button"
                        onClick={() => fromQuickTable(row.food.id, u)}
                        aria-label={`${row.food.name} ${JP_UNIT_LABEL[u]}1 を計算機に入れる`}
                        style={{ background: 'none', border: 'none', padding: '4px 0', color: 'var(--accent-strong)', textDecoration: 'underline', cursor: 'pointer', font: 'inherit' }}
                      >
                        {row[u]}g
                      </button>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Result({ r, inputUnit, factor }: { r: ConvertResult | ConvertError; inputUnit: JpUnit | null; factor: number | null }) {
  if (isConvertError(r)) {
    return (
      <p className="hint" style={{ marginTop: 16 }}>
        {r.error}
      </p>
    );
  }
  const bold = (u: JpUnit, v: string) => (inputUnit === u ? <strong>{v}</strong> : v);
  const gLabel = `${formatGrams(r.grams)}g${r.gramsDerived ? '（目安・換算）' : ''}`;
  return (
    <>
      <div className="panel">
        <div className="metric">
          <span className="label">{r.food.name}</span>
          <span className="value">{formatGrams(r.grams)}</span>
          <span className="unit">g</span>
          <span className="label">／ {formatMl(r.ml)}mL</span>
        </div>
        <p style={{ margin: '8px 0 0' }}>
          レシピ表記：<strong>{r.spoons.recipe}</strong>
          <br />
          量れる形：<strong>{r.spoons.measurable}</strong>
          {r.spoons.roughlyRounded && <>（{formatGrams(r.grams)}g）</>}
        </p>
        {factor !== null && factor !== 1 && (
          <p className="hint" style={{ margin: '6px 0 0' }}>
            人数の倍率 ×{Math.round(factor * 1000) / 1000} を掛けた量です。
          </p>
        )}
      </div>
      <div className="panel quiet">
        <dl className="kv">
          <div>
            <dt>g</dt>
            <dd>{bold('g', gLabel)}</dd>
          </div>
          <div>
            <dt>mL</dt>
            <dd>{bold('ml', `${formatMl(r.ml)}mL`)}</dd>
          </div>
          <div>
            <dt>大さじ（15mL）</dt>
            <dd>{bold('tbsp', `大さじ ${formatQuarter(roundQuarter(r.tbsp))}`)}</dd>
          </div>
          <div>
            <dt>小さじ（5mL）</dt>
            <dd>{bold('tsp', `小さじ ${formatQuarter(roundQuarter(r.tsp))}`)}</dd>
          </div>
          <div>
            <dt>カップ（200mL）</dt>
            <dd>{r.cup === null ? <span className="hint">カップで量る食材ではないため出していません</span> : bold('cup', `${formatCups(r.cup)}カップ`)}</dd>
          </div>
          {r.go !== null && (
            <div>
              <dt>合（180mL）</dt>
              <dd>{bold('go', `${formatCups(r.go)}合`)}</dd>
            </div>
          )}
        </dl>
        <p className="hint" style={{ marginTop: 8 }}>
          {r.packedNote && 'すりきりで量った目安です（詰め方・ふるうかどうかで重さが変わります）。'}
          {r.gramsDerived && '「目安・換算」は、出典に無い単位を容量の比で出した値です。'}
          大さじ・小さじは 1/4 刻みに丸めています。
        </p>
      </div>
    </>
  );
}
