'use client';

import { useEffect, useRef, useState } from 'react';
import { trackToolUse } from '@/lib/analytics';
import PublicToolLink, { ToolLink } from '@/app/PublicToolLink';
import {
  activitiesIn,
  activityLabel,
  findActivity,
  METS_CATEGORIES,
  QUICK_ACTIVITIES,
  type MetsCategory,
} from '@/lib/mets-table';
import {
  AGE_GROUP_LABELS,
  calculate,
  decodeQuery,
  encodeQuery,
  formatMetsHours,
  MAX_ROWS,
  MINUTES_MAX,
  MINUTES_MIN,
  OLD_FORMULA_FACTOR,
  roundKcal,
  WEIGHT_MAX,
  WEIGHT_MIN,
  type AgeGroup,
} from '@/lib/shohi-calorie';

/**
 * 消費カロリー 計算機の UI。計算は lib/shohi-calorie.ts。
 * 入力は URL のクエリにだけ持たせる（共有用）。localStorage にも送信にも残さない。
 * 仕様: docs/features/shohi-calorie-mets.md
 */

type RowState = { id: number; category: MetsCategory; code: string; minutes: string };

/** 行の操作ボタン。押せる面を 44px 以上にする（kaji-anbun と同じ大きさ） */
const smallBtn: React.CSSProperties = {
  minHeight: 44,
  minWidth: 44,
  padding: '8px 12px',
  borderRadius: 10,
  border: '1px solid var(--border)',
  background: 'var(--surface)',
  color: 'var(--text)',
  fontSize: 'var(--fs-sm)',
  cursor: 'pointer',
};

const DEFAULT_ROWS: RowState[] = [
  { id: 1, category: 'walk', code: '17190', minutes: '30' },
  { id: 2, category: 'house', code: '05043', minutes: '20' },
];

export default function Calculator() {
  const [weight, setWeight] = useState('60');
  const [ageGroup, setAgeGroup] = useState<AgeGroup>('adult');
  const [rows, setRows] = useState<RowState[]>(DEFAULT_ROWS);
  const nextId = useRef(100);
  const loaded = useRef(false);

  // URL のクエリはマウント後に読む（フックで読むと静的書き出しでページが CSR 化するため）
  useEffect(() => {
    const s = decodeQuery(window.location.search);
    if (s) {
      if (s.weight) setWeight(s.weight);
      setAgeGroup(s.ageGroup);
      setRows(s.rows.map((r, i) => ({ id: i + 1, category: r.category ?? 'walk', code: r.code, minutes: r.minutes })));
    }
    loaded.current = true;
  }, []);

  useEffect(() => {
    if (!loaded.current) return;
    const q = encodeQuery({ weight, ageGroup, rows });
    window.history.replaceState(null, '', `${window.location.pathname}?${q}`);
  }, [weight, ageGroup, rows]);

  const result = calculate({
    weightKg: Number(weight),
    ageGroup,
    rows: rows.map((r) => ({ code: r.code, minutes: r.minutes.trim() === '' ? NaN : Number(r.minutes) })),
  });

  const track = () => {
    if (result.kind !== 'ok') return;
    // 入力値（体重・時間）は送らない。行数と最初の行の分類だけ
    trackToolUse('shohi-calorie', 'calc', { rows: rows.length, category: rows[0]?.category ?? '' });
  };

  const update = (id: number, patch: Partial<RowState>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const changeCategory = (id: number, category: MetsCategory) => {
    const first = activitiesIn(category)[0];
    update(id, { category, code: first.code });
  };

  const addRow = (code?: string) => {
    if (rows.length >= MAX_ROWS) return;
    const a = findActivity(code ?? '') ?? activitiesIn('walk')[0];
    const id = nextId.current++;
    setRows((rs) => [...rs, { id, category: a.category, code: a.code, minutes: '30' }]);
  };

  const removeRow = (id: number) => setRows((rs) => rs.filter((r) => r.id !== id));

  return (
    <div className="card">
      <div className="field-row">
        <div className="field">
          <label htmlFor="sc-weight">体重（kg）</label>
          <input
            id="sc-weight"
            type="number"
            inputMode="decimal"
            min={WEIGHT_MIN}
            max={WEIGHT_MAX}
            step={0.1}
            value={weight}
            onChange={(e) => setWeight(e.target.value)}
            onBlur={track}
          />
        </div>
        <div className="field">
          <label htmlFor="sc-age">年齢</label>
          <select id="sc-age" value={ageGroup} onChange={(e) => setAgeGroup(e.target.value as AgeGroup)}>
            {(Object.keys(AGE_GROUP_LABELS) as AgeGroup[]).map((g) => (
              <option key={g} value={g}>
                {AGE_GROUP_LABELS[g]}
              </option>
            ))}
          </select>
        </div>
      </div>
      {ageGroup === 'senior' && (
        <p className="hint" style={{ margin: '4px 0 0' }}>
          この表は成人版（19〜59歳）です。高齢者版の値は別にあり、まだ入れていません（週の目安は高齢者の値で比べます）。
        </p>
      )}

      <p style={{ margin: '14px 0 6px', fontWeight: 700 }}>よく使う活動を足す</p>
      <div role="group" aria-label="よく使う活動" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {QUICK_ACTIVITIES.map((q) => (
          <button
            key={q.code}
            type="button"
            style={smallBtn}
            disabled={rows.length >= MAX_ROWS}
            onClick={() => {
              addRow(q.code);
              trackToolUse('shohi-calorie', 'quick-add');
            }}
          >
            ＋ {q.short}
          </button>
        ))}
      </div>

      <div style={{ display: 'grid', gap: 10, marginTop: 14 }}>
        {rows.map((r, i) => (
          <fieldset key={r.id} className="panel" style={{ margin: 0, display: 'grid', gap: 8 }}>
            <legend style={{ fontSize: 'var(--fs-sm)', fontWeight: 700 }}>活動 {i + 1}</legend>
            {/* スマホ幅では「分類→活動→時間」を縦に積む（flex-wrap） */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
              <label style={{ flex: '1 1 160px' }}>
                分類
                <select value={r.category} onChange={(e) => changeCategory(r.id, e.target.value as MetsCategory)}>
                  {METS_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
              <label style={{ flex: '3 1 260px', minWidth: 0 }}>
                活動
                <select value={r.code} onChange={(e) => update(r.id, { code: e.target.value })} style={{ width: '100%' }}>
                  {activitiesIn(r.category).map((a) => (
                    <option key={a.code} value={a.code}>
                      {activityLabel(a)}（{a.mets.toFixed(1)}）
                    </option>
                  ))}
                </select>
              </label>
              <label style={{ flex: '1 1 100px' }}>
                時間（分）
                <input
                  type="number"
                  inputMode="numeric"
                  min={MINUTES_MIN}
                  max={MINUTES_MAX}
                  step={1}
                  value={r.minutes}
                  onChange={(e) => update(r.id, { minutes: e.target.value })}
                  onBlur={track}
                />
              </label>
              <button type="button" style={smallBtn} onClick={() => removeRow(r.id)} aria-label={`活動 ${i + 1} を削除`}>
                削除
              </button>
            </div>
          </fieldset>
        ))}
      </div>

      <button
        type="button"
        style={{ ...smallBtn, width: '100%', marginTop: 10 }}
        onClick={() => addRow()}
        disabled={rows.length >= MAX_ROWS}
      >
        ＋ 活動を足す
      </button>

      {result.kind === 'error' ? (
        <p role="alert" style={{ margin: '14px 0 0', color: 'var(--danger-fg)', fontWeight: 600 }}>
          {result.message}
        </p>
      ) : (
        <div className="panel" role="status" aria-live="polite" style={{ marginTop: 14 }}>
          <div className="metric">
            <span className="label">合計の消費カロリー</span>
            <span className="value">{result.totalKcal.toLocaleString('ja-JP')}</span>
            <span className="unit">kcal</span>
          </div>
          <p className="hint" style={{ margin: '2px 0 0' }}>
            うち安静時の分を引いた正味：{result.totalNetKcal.toLocaleString('ja-JP')} kcal（（メッツ − 1）× 体重 × 時間）
          </p>
          <p className="hint" style={{ margin: '2px 0 0' }}>
            式は メッツ × 体重 × 時間（改訂第2版の式）。{OLD_FORMULA_FACTOR} を掛ける式より約 5% 小さく出ます。改訂第2版の式に合わせています。
          </p>

          <h3 style={{ fontSize: '1rem', margin: '14px 0 4px' }}>内訳</h3>
          <div className="stack-wrap">
            <table className="stack-table">
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>活動</th>
                  <th>メッツ</th>
                  <th>時間</th>
                  <th>kcal</th>
                  <th>メッツ・時</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row, i) => (
                  <tr key={rows[i].id}>
                    <td style={{ textAlign: 'left' }} data-label="活動">
                      {activityLabel(row.activity)}（{row.activity.kind}）
                    </td>
                    <td data-label="メッツ">{row.activity.mets.toFixed(1)}</td>
                    <td data-label="時間">{row.minutes}分</td>
                    <td data-label="kcal">{roundKcal(row.kcal)}</td>
                    <td data-label="メッツ・時">{formatMetsHours(row.metsHours)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3 style={{ fontSize: '1rem', margin: '14px 0 4px' }}>この1日を毎日続けた場合の1週間</h3>
          <dl className="kv">
            <div>
              <dt>身体活動（3メッツ以上の行）</dt>
              <dd>
                週 {formatMetsHours(result.weekActivityMetsHours)} メッツ・時（目安 {result.guide.activity} 以上）
                {result.meetsActivity ? '：目安に届いています' : '：目安に届いていません'}
              </dd>
            </div>
            <div>
              <dt>運動（「運動」の行で3メッツ以上）</dt>
              <dd>
                週 {formatMetsHours(result.weekExerciseMetsHours)} メッツ・時
                {result.guide.exercise === null
                  ? ''
                  : `（目安 ${result.guide.exercise} 以上）${result.meetsExercise ? '：目安に届いています' : '：目安に届いていません'}`}
              </dd>
            </div>
          </dl>
          {result.guide.exerciseNote && (
            <p className="hint" style={{ margin: '4px 0 0' }}>
              {result.guide.exerciseNote}
            </p>
          )}
          <p className="hint" style={{ margin: '6px 0 0' }}>
            目安は厚生労働省「健康づくりのための身体活動・運動ガイド2023」（{AGE_GROUP_LABELS[ageGroup]}
            の値）。雪かき・掃除機・通勤の歩行などの生活活動は、3メッツ以上でも運動には数えません。
          </p>
          <PublicToolLink slug="kiso-taisha">
            <p className="hint" style={{ margin: '6px 0 0' }}>
              1日に必要なカロリーの目安は<ToolLink slug="kiso-taisha">基礎代謝の計算機</ToolLink>で。基礎代謝に上乗せして考えるときは、総量ではなく正味のほうを使ってください。
            </p>
          </PublicToolLink>
        </div>
      )}
    </div>
  );
}
