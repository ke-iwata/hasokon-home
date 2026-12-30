'use client';

import { Fragment, useEffect, useState } from 'react';
import { trackToolUse } from '@/lib/analytics';
import {
  DISCLAIMER,
  KAGEN_PENDING_BAND,
  KOTEI_STANDARD_RATE,
  NENDO_MAX,
  NENDO_MIN,
  RULE_LABEL,
  STRUCTURE_LABEL,
  TOSHI_MAX_RATE,
  calculate,
  defaultNendo,
  formatYen,
  menzeitenHouse,
  MENZEITEN_LAND,
  nendoLabel,
  parseArea,
  parseYen,
  project,
  type HouseStructure,
  type LandInput,
  type LandKind,
  type TaxPartResult,
} from '@/lib/kotei-shisanzei';

interface LandForm {
  id: number;
  kind: LandKind;
  area: string;
  units: string;
  value: string;
  floorArea: string;
  /** 住宅の床面積を手で書き換えたか（書き換えていなければ家屋の延床を写す） */
  floorTouched: boolean;
  prevKotei: string;
  prevToshi: string;
}

const emptyLand = (id: number): LandForm => ({
  id,
  kind: 'jutaku',
  area: '',
  units: '1',
  value: '',
  floorArea: '',
  floorTouched: false,
  prevKotei: '',
  prevToshi: '',
});

const STRUCTURES: HouseStructure[] = ['ippan', 'chukoso', 'choki-ippan', 'choki-chukoso'];

/** 空は null、数でなければ undefined（エラー扱い） */
const yenOrNull = (s: string): number | null | undefined => {
  const v = parseYen(s);
  if (v === undefined) return null;
  return Number.isNaN(v) ? undefined : v;
};
const areaOrNull = (s: string): number | null | undefined => {
  const v = parseArea(s);
  if (v === undefined) return null;
  return Number.isNaN(v) ? undefined : v;
};

const pct = (v: number | null) => (v === null ? '—' : `${v.toFixed(1)}%`);

const cell: React.CSSProperties = { whiteSpace: 'nowrap', textAlign: 'right' };

function YenField({
  id,
  label,
  value,
  onChange,
  onBlur,
  hint,
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  hint?: React.ReactNode;
  placeholder?: string;
}) {
  const invalid = value !== '' && Number.isNaN(parseYen(value) ?? 0);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        aria-invalid={invalid || undefined}
      />
      {invalid && (
        <p className="hint" style={{ color: 'var(--danger)' }}>
          円の整数で入れてください（カンマはあってもかまいません）。
        </p>
      )}
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

function AreaField({
  id,
  label,
  value,
  onChange,
  hint,
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: React.ReactNode;
  placeholder?: string;
}) {
  const invalid = value !== '' && Number.isNaN(parseArea(value) ?? 0);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={invalid || undefined}
      />
      {invalid && (
        <p className="hint" style={{ color: 'var(--danger)' }}>
          ㎡ の数で入れてください（小数も可）。
        </p>
      )}
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

function TaxRow({ label, r }: { label: string; r: TaxPartResult }) {
  return (
    <tr>
      <td style={{ whiteSpace: 'nowrap' }}>{label}</td>
      <td style={cell}>{formatYen(r.honsoku)}</td>
      <td style={cell}>{r.prev === null ? '—' : formatYen(r.prev)}</td>
      <td style={cell}>{pct(r.level)}</td>
      <td style={cell}>{formatYen(r.base)}</td>
      <td style={{ whiteSpace: 'nowrap' }}>{RULE_LABEL[r.rule]}</td>
    </tr>
  );
}

export default function Calculator() {
  // 静的書き出しなので、ビルド日で描いてからマウント後に「開いた日」の年度へ差し替える
  const [nendo, setNendo] = useState(() => defaultNendo(new Date()));
  useEffect(() => setNendo(defaultNendo(new Date())), []);
  const [lands, setLands] = useState<LandForm[]>([emptyLand(1)]);
  const [nextId, setNextId] = useState(2);
  const [openLand, setOpenLand] = useState<number>(1);

  const [hasHouse, setHasHouse] = useState(true);
  const [houseValue, setHouseValue] = useState('');
  const [builtDate, setBuiltDate] = useState('');
  const [structure, setStructure] = useState<HouseStructure>('ippan');
  const [totalFloor, setTotalFloor] = useState('');
  const [livingFloor, setLivingFloor] = useState('');

  const [koteiRate, setKoteiRate] = useState(String(KOTEI_STANDARD_RATE));
  const [toshiRate, setToshiRate] = useState(String(TOSHI_MAX_RATE));

  const track = (action: string) => trackToolUse('kotei-shisanzei', action);

  const updateLand = (id: number, patch: Partial<LandForm>) =>
    setLands((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));

  const addLand = () => {
    setLands((ls) => [...ls, emptyLand(nextId)]);
    setOpenLand(nextId);
    setNextId((n) => n + 1);
    track('add-land');
  };

  // ─── 入力 → lib の入力 ───
  const landInputs: LandInput[] = [];
  let invalid = false;
  for (const l of lands) {
    const area = areaOrNull(l.area);
    const value = yenOrNull(l.value);
    const floor = areaOrNull(l.floorTouched ? l.floorArea : l.floorArea || totalFloor);
    const pk = yenOrNull(l.prevKotei);
    const pt = yenOrNull(l.prevToshi);
    const units = Number.parseInt(l.units, 10);
    if ([area, value, floor, pk, pt].includes(undefined)) {
      invalid = true;
      continue;
    }
    if (area === null || value === null || !(area! > 0)) continue;
    landInputs.push({
      kind: l.kind,
      area: area!,
      units: Number.isFinite(units) && units >= 1 ? units : 1,
      value: value!,
      floorArea: floor ?? null,
      prevBaseKotei: pk ?? null,
      prevBaseToshi: pt ?? null,
    });
  }
  const hv = yenOrNull(houseValue);
  const tf = areaOrNull(totalFloor);
  const lf = areaOrNull(livingFloor);
  if (hasHouse && [hv, tf, lf].includes(undefined)) invalid = true;
  const houseInput =
    hasHouse && hv
      ? {
          value: hv,
          builtDate: builtDate || null,
          structure,
          totalFloor: tf ?? null,
          livingFloor: lf ?? tf ?? null,
        }
      : null;

  const kr = Number(koteiRate);
  const tr = Number(toshiRate);
  const ratesOk = Number.isFinite(kr) && kr >= 0 && kr <= 5 && Number.isFinite(tr) && tr >= 0 && tr <= 1;

  const ready = !invalid && ratesOk && (landInputs.length > 0 || houseInput !== null);
  const input = { nendo, lands: landInputs, house: houseInput, rates: { kotei: kr, toshi: tr } };
  const result = ready ? calculate(input) : null;
  const proj = result ? project(input, result) : null;

  const nendoOptions: number[] = [];
  for (let n = NENDO_MIN; n <= NENDO_MAX; n++) nendoOptions.push(n);

  const g = result?.house?.gengaku;

  return (
    <div className="card">
      <div className="field">
        <label htmlFor="ks-nendo">年度（納税通知書の年度）</label>
        <select
          id="ks-nendo"
          value={nendo}
          onChange={(e) => {
            setNendo(Number(e.target.value));
            track('select-nendo');
          }}
        >
          {nendoOptions.map((n) => (
            <option key={n} value={n}>
              {nendoLabel(n)}（{n}年度）{n === 2027 ? '・評価替えの年' : ''}
            </option>
          ))}
        </select>
      </div>

      <h3 style={{ marginTop: 16 }}>土地</h3>
      <p className="hint" style={{ marginTop: 0 }}>
        課税明細書の1行（1筆）ずつ入れます。農地・山林、<strong>併用住宅の敷地</strong>
        （住宅用地率1/4・1/2などが掛かるもの）は対象外です（市区町村にお問い合わせください）。
      </p>
      {lands.map((l, i) => {
        const open = lands.length === 1 || openLand === l.id;
        const floorShown = l.floorTouched ? l.floorArea : l.floorArea || totalFloor;
        return (
          <div
            key={l.id}
            style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '8px 12px', marginBottom: 8 }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <button
                type="button"
                onClick={() => setOpenLand(open && lands.length > 1 ? -1 : l.id)}
                aria-expanded={open}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: '8px 0',
                  minHeight: 44,
                  fontWeight: 700,
                  color: 'var(--text)',
                  cursor: lands.length > 1 ? 'pointer' : 'default',
                  textAlign: 'left',
                }}
              >
                {lands.length > 1 && (open ? '▾ ' : '▸ ')}
                {i + 1}筆目（{l.kind === 'jutaku' ? '住宅用地' : '商業地等'}
                {l.area ? `・${l.area}㎡` : ''}）
              </button>
              {lands.length > 1 && (
                <button
                  type="button"
                  onClick={() => setLands((ls) => ls.filter((x) => x.id !== l.id))}
                  style={{ minHeight: 44, padding: '0 12px' }}
                >
                  削除
                </button>
              )}
            </div>
            {open && (
              <>
                <div className="field">
                  <label htmlFor={`ks-kind-${l.id}`}>地目の区分</label>
                  <select
                    id={`ks-kind-${l.id}`}
                    value={l.kind}
                    onChange={(e) => updateLand(l.id, { kind: e.target.value as LandKind })}
                  >
                    <option value="jutaku">住宅用地（専用住宅の敷地）</option>
                    <option value="shogyo">商業地等（非住宅用地・駐車場・空き地など）</option>
                  </select>
                </div>
                <div className="field-row">
                  <AreaField
                    id={`ks-area-${l.id}`}
                    label="地積（㎡）"
                    value={l.area}
                    placeholder="150"
                    onChange={(v) => updateLand(l.id, { area: v })}
                  />
                  {l.kind === 'jutaku' && (
                    <div className="field">
                      <label htmlFor={`ks-units-${l.id}`}>住宅の戸数</label>
                      <input
                        id={`ks-units-${l.id}`}
                        type="number"
                        inputMode="numeric"
                        min={1}
                        step={1}
                        value={l.units}
                        onChange={(e) => updateLand(l.id, { units: e.target.value })}
                      />
                    </div>
                  )}
                </div>
                <YenField
                  id={`ks-value-${l.id}`}
                  label="今年度の評価額（円）"
                  value={l.value}
                  placeholder="12,000,000"
                  onChange={(v) => updateLand(l.id, { value: v })}
                  onBlur={() => track('input-land-value')}
                />
                {l.kind === 'jutaku' && (
                  <AreaField
                    id={`ks-floor-${l.id}`}
                    label="住宅の床面積（延床・㎡）"
                    value={floorShown}
                    placeholder="空なら10倍の上限を掛けない"
                    onChange={(v) => updateLand(l.id, { floorArea: v, floorTouched: true })}
                    hint="敷地が床面積の10倍を超える部分は住宅用地になりません。家屋の延床面積を入れるとここに写します。"
                  />
                )}
                <div className="field-row">
                  <YenField
                    id={`ks-prevk-${l.id}`}
                    label="前年度の課税標準額（固定資産税）（円）"
                    value={l.prevKotei}
                    onChange={(v) => updateLand(l.id, { prevKotei: v })}
                    onBlur={() => track('input-prev-base')}
                  />
                  <YenField
                    id={`ks-prevt-${l.id}`}
                    label="前年度の課税標準額（都市計画税）（円）"
                    value={l.prevToshi}
                    onChange={(v) => updateLand(l.id, { prevToshi: v })}
                  />
                </div>
                <p className="hint" style={{ marginTop: 0 }}>
                  明細書の「前年度課税標準額」は固定資産税と都市計画税で別の欄です。空の税目は負担調整を省き、上限（評価額 × 特例率）で概算します。
                </p>
              </>
            )}
          </div>
        );
      })}
      <button type="button" onClick={addLand} style={{ minHeight: 44, padding: '0 16px' }}>
        ＋ 土地をもう1筆
      </button>

      <h3 style={{ marginTop: 20 }}>家屋</h3>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400, minHeight: 44 }}>
        <input type="checkbox" checked={hasHouse} onChange={(e) => setHasHouse(e.target.checked)} style={{ width: 'auto' }} />
        家屋も計算する（1棟）
      </label>
      {hasHouse && (
        <>
          <YenField
            id="ks-house-value"
            label="家屋の評価額（円）"
            value={houseValue}
            placeholder="10,000,000"
            onChange={setHouseValue}
            onBlur={() => track('input-house-value')}
          />
          <div className="field-row">
            <div className="field">
              <label htmlFor="ks-built">新築年月日</label>
              <input id="ks-built" type="date" value={builtDate} onChange={(e) => setBuiltDate(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="ks-structure">構造</label>
              <select
                id="ks-structure"
                value={structure}
                onChange={(e) => setStructure(e.target.value as HouseStructure)}
              >
                {STRUCTURES.map((s) => (
                  <option key={s} value={s}>
                    {STRUCTURE_LABEL[s]}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="field-row">
            <AreaField id="ks-total-floor" label="延床面積（㎡）" value={totalFloor} placeholder="100" onChange={setTotalFloor} />
            <AreaField
              id="ks-living-floor"
              label="居住部分の床面積（㎡）"
              value={livingFloor}
              placeholder="空なら延床と同じ"
              onChange={setLivingFloor}
              hint="新築住宅の減額は120㎡までの部分が対象です。"
            />
          </div>
        </>
      )}

      <details style={{ marginTop: 12 }}>
        <summary className="hint" style={{ cursor: 'pointer', minHeight: 32 }}>
          税率を変える（既定：固定資産税 {KOTEI_STANDARD_RATE}%・都市計画税 {TOSHI_MAX_RATE}%）
        </summary>
        <div className="field-row" style={{ marginTop: 8 }}>
          <div className="field">
            <label htmlFor="ks-rate-kotei">固定資産税の税率（%）</label>
            <input
              id="ks-rate-kotei"
              type="number"
              inputMode="decimal"
              step={0.01}
              min={0}
              max={5}
              value={koteiRate}
              onChange={(e) => setKoteiRate(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="ks-rate-toshi">都市計画税の税率（%）</label>
            <input
              id="ks-rate-toshi"
              type="number"
              inputMode="decimal"
              step={0.01}
              min={0}
              max={1}
              value={toshiRate}
              onChange={(e) => setToshiRate(e.target.value)}
            />
          </div>
        </div>
        <p className="hint">
          標準税率（1.4%）より高い市町村や、都市計画税が0.3%より低い市町村があります。都市計画区域（市街化区域）の外なら都市計画税は0にしてください。
        </p>
      </details>

      <div aria-live="polite" style={{ marginTop: 16 }}>
        {result?.kagenPending && (
          <p className="note" style={{ marginTop: 0 }}>
            {KAGEN_PENDING_BAND}
          </p>
        )}

        {result && (
          <div className="panel">
            <div className="metric">
              <span className="label">{nendoLabel(nendo)}の固定資産税＋都市計画税</span>
              <span className="value">{formatYen(result.total)}</span>
            </div>
            <p style={{ margin: '6px 0 0' }}>
              固定資産税 <strong>{formatYen(result.kotei.tax)}</strong>・都市計画税{' '}
              <strong>{formatYen(result.toshi.tax)}</strong>
            </p>
            <p className="hint" style={{ margin: '6px 0 0' }}>
              年4回の目安：第1期 {formatYen(result.installments[0])}／第2〜4期 各 {formatYen(result.installments[1])}
              （納期と端数の寄せ方は市区町村の条例によります）
            </p>
            <p className="hint" style={{ margin: '6px 0 0' }}>
              {DISCLAIMER}
            </p>
          </div>
        )}

        {result && (
          <>
            <p style={{ margin: '16px 0 4px', fontWeight: 700 }}>内訳</p>
            <div style={{ overflowX: 'auto' }}>
              <table>
                <thead>
                  <tr>
                    <th></th>
                    <th>固定資産税</th>
                    <th>都市計画税</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>土地の課税標準額</td>
                    <td style={cell}>{formatYen(result.kotei.landBase)}</td>
                    <td style={cell}>{formatYen(result.toshi.landBase)}</td>
                  </tr>
                  <tr>
                    <td>家屋の課税標準額</td>
                    <td style={cell}>{formatYen(result.kotei.houseBase)}</td>
                    <td style={cell}>{formatYen(result.toshi.houseBase)}</td>
                  </tr>
                  <tr>
                    <td style={{ minWidth: '9em' }}>
                      課税標準額
                      <br />
                      <span className="hint">（1,000円未満切捨て）</span>
                    </td>
                    <td style={cell}>{formatYen(result.kotei.taxableBase)}</td>
                    <td style={cell}>{formatYen(result.toshi.taxableBase)}</td>
                  </tr>
                  <tr>
                    <td>土地の税額（目安）</td>
                    <td style={cell}>{formatYen(result.kotei.landTax)}</td>
                    <td style={cell}>{formatYen(result.toshi.landTax)}</td>
                  </tr>
                  <tr>
                    <td>家屋の税額（目安）</td>
                    <td style={cell}>{formatYen(result.kotei.houseTax)}</td>
                    <td style={cell}>{formatYen(result.toshi.houseTax)}</td>
                  </tr>
                  {result.kotei.gengaku > 0 && (
                    <tr>
                      <td>新築住宅の減額</td>
                      <td style={cell}>−{formatYen(result.kotei.gengaku)}</td>
                      <td style={cell}>なし</td>
                    </tr>
                  )}
                  <tr>
                    <td style={{ minWidth: '9em' }}>
                      <strong>税額</strong>
                      <br />
                      <span className="hint">（100円未満切捨て）</span>
                    </td>
                    <td style={cell}>
                      <strong>{formatYen(result.kotei.tax)}</strong>
                    </td>
                    <td style={cell}>
                      <strong>{formatYen(result.toshi.tax)}</strong>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            {(result.kotei.landExempt || result.kotei.houseExempt) && (
              <p className="hint">
                {result.kotei.landExempt &&
                  landInputs.length > 0 &&
                  `土地の課税標準額の合計が免税点（${formatYen(MENZEITEN_LAND)}）未満なので、土地には課税されません。`}
                {result.kotei.houseExempt &&
                  houseInput &&
                  `家屋の課税標準額が免税点（${formatYen(menzeitenHouse(nendo))}）未満なので、家屋には課税されません。`}
                （同じ市区町村にある分の合計で判定します）
              </p>
            )}

            {result.lands.map((l, i) => (
              <div key={i} style={{ marginTop: 12 }}>
                <p style={{ margin: '0 0 4px', fontWeight: 700, fontSize: 'var(--fs-sm)' }}>
                  土地{result.lands.length > 1 ? ` ${i + 1}筆目` : ''}：評価額 → 本則課税標準額 → 負担調整後
                </p>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ fontSize: 'var(--fs-sm)' }}>
                    <thead>
                      <tr>
                        <th>区分</th>
                        <th>本則課税標準額</th>
                        <th>前年度</th>
                        <th>負担水準</th>
                        <th>今年度</th>
                        <th>決まり</th>
                      </tr>
                    </thead>
                    <tbody>
                      {l.parts.map((p, j) => {
                        const head =
                          p.kind === 'jutaku'
                            ? `住宅用地 ${p.area}㎡（小規模${p.shokiboArea}㎡・一般${p.ippanArea}㎡）評価額${formatYen(p.value)}`
                            : `${landInputs[i]?.kind === 'shogyo' ? '商業地等' : '住宅用地にならない部分'} ${p.area}㎡ 評価額${formatYen(p.value)}`;
                        return (
                          <Fragment key={j}>
                            <tr>
                              <td colSpan={6}>{head}</td>
                            </tr>
                            <TaxRow label="固定資産税" r={p.kotei} />
                            <TaxRow label="都市計画税" r={p.toshi} />
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {l.floorCapSkipped && l.parts[0].ippanArea > 0 && (
                  <p className="hint">
                    住宅の床面積が空なので、10倍の上限を掛けずに計算しました。敷地が床面積の10倍を超える部分は住宅用地になりません。
                  </p>
                )}
              </div>
            ))}

            {g && houseInput && (
              <p style={{ marginTop: 12 }}>
                {g.status === 'active' &&
                  `新築住宅の減額：${nendoLabel(g.startNendo!)}〜${nendoLabel(g.endNendo!)}（今年度を含めて残り${g.remaining}年度）。固定資産税だけで、都市計画税は満額です。`}
                {g.status === 'expired-now' &&
                  `新築住宅の減額は${nendoLabel(g.endNendo!)}で終わりました。今年度から減額が無くなり、家屋の固定資産税が約2倍になります。`}
                {g.status === 'expired' && `新築住宅の減額の期間（${nendoLabel(g.endNendo!)}まで）は過ぎています。`}
                {g.status === 'not-yet' && `新築住宅の減額は${nendoLabel(g.startNendo!)}から始まります。`}
                {g.status === 'area-out' &&
                  `居住部分の床面積が要件（${g.areaRule!.min}㎡以上${g.areaRule!.max}㎡以下）の外なので、新築住宅の減額はありません。`}
                {g.status === 'not-residential' && '居住部分が床面積の1/2未満なので、新築住宅の減額はありません。'}
                {g.status === 'out-of-period' && 'この新築日は新築住宅の減額の制度の期間外として計算しています。'}
                {g.status === 'unknown' && '新築年月日と床面積を入れると、新築住宅の減額を判定します。'}
              </p>
            )}

            {proj && (
              <>
                <p style={{ margin: '16px 0 4px', fontWeight: 700 }}>来年度以降も上がる？（評価額が据え置きの場合）</p>
                {proj.years.length > 0 ? (
                  <div style={{ overflowX: 'auto' }}>
                    <table>
                      <thead>
                        <tr>
                          <th>年度</th>
                          <th>固定資産税</th>
                          <th>都市計画税</th>
                          <th>合計</th>
                        </tr>
                      </thead>
                      <tbody>
                        {proj.years.map((y) => (
                          <tr key={y.nendo}>
                            <td style={{ whiteSpace: 'nowrap' }}>
                              {nendoLabel(y.nendo)}
                              {y.gengaku === 'expired-now' && (
                                <>
                                  <br />
                                  <span className="hint">新築減額が終わる</span>
                                </>
                              )}
                            </td>
                            <td style={cell}>{formatYen(y.kotei)}</td>
                            <td style={cell}>{formatYen(y.toshi)}</td>
                            <td style={cell}>{formatYen(y.total)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
                <ul className="hint" style={{ paddingLeft: '1.2em' }}>
                  {proj.settleNendo.map((s, i) => (
                    <li key={i}>
                      土地{result.lands.length > 1 ? ` ${i + 1}筆目` : ''}：
                      {s === nendo
                        ? '負担調整による引き上げは今年度で止まっています（評価額が据え置きなら来年度も同じ額）。'
                        : s !== null
                          ? `${nendoLabel(s)}に本則（上限）に届き、引き上げが止まる見込みです。`
                          : `${nendoLabel(proj.stopAt - 1)}までは毎年引き上げが続く見込みです。`}
                    </li>
                  ))}
                  <li>{nendoLabel(proj.stopAt)}は評価替えで前提が変わります。</li>
                </ul>
              </>
            )}
          </>
        )}

        {!result && !invalid && (
          <p className="hint" style={{ marginBottom: 0 }}>
            土地の地積と評価額、または家屋の評価額を入れると税額が出ます。
          </p>
        )}
        {!ratesOk && (
          <p className="hint" style={{ color: 'var(--danger)' }}>
            税率は固定資産税 0〜5%、都市計画税 0〜1% の範囲で入れてください。
          </p>
        )}
      </div>
    </div>
  );
}
