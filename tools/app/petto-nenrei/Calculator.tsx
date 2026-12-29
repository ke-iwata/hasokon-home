'use client';

import { useEffect, useState } from 'react';
import { formatDate, formatJa, parseDate, type DateParts } from '@/lib/date-parts';
import {
  MAX_PET_AGE,
  OUT_OF_TABLE_LABEL,
  PET_KINDS,
  PET_KIND_LABELS,
  dnaHumanAge,
  humanAge,
  humanAgeAll,
  maxHumanAge,
  nextMilestone,
  petAgeFromHuman,
  petAgeFromYearsMonths,
  petAgeOnDate,
  type PetKind,
} from '@/lib/petto-nenrei';
import { trackToolUse } from '@/lib/analytics';
import { useCurrentAge } from './CurrentAge';

type InputMode = 'birthday' | 'age';

const choiceStyle = (on: boolean) => ({
  padding: '8px 0',
  fontWeight: on ? 700 : 400,
  background: on ? 'var(--accent-soft)' : undefined,
});

/** 初期値。結果が空にならず、何が出るか伝わるように */
const DEFAULT_BIRTH = '2018-04-01';

/** 「◯歳◯か月」の表記（0か月は省く） */
function yearsMonthsLabel(years: number, months: number): string {
  if (years === 0) return `${months}か月`;
  return months === 0 ? `${years}歳` : `${years}歳${months}か月`;
}

/** 計算の結果。誕生日でも年齢でも、ここから先は同じ形にする */
interface Resolved {
  petAge: number;
  years: number;
  months: number;
  birth: DateParts | null;
}

export default function Calculator({ buildDate }: { buildDate: string }) {
  const [kind, setKind] = useState<PetKind>('small');
  const [mode, setMode] = useState<InputMode>('birthday');
  const [birthIso, setBirthIso] = useState(DEFAULT_BIRTH);
  const [ageYears, setAgeYears] = useState('5');
  const [ageMonths, setAgeMonths] = useState('0');
  const [reverseHuman, setReverseHuman] = useState('60');
  // 静的書き出しなので、初期描画はビルド日を「今日」にし、マウント後に開いた日へ差し替える
  const [todayIso, setTodayIso] = useState(() => buildDate.slice(0, 10));

  useEffect(() => {
    const now = new Date();
    setTodayIso(formatDate({ year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() }));
  }, []);

  function track(nextKind: PetKind = kind, nextMode: InputMode = mode) {
    trackToolUse('petto-nenrei', 'calc', { kind: nextKind, input: nextMode });
  }

  const today = parseDate(todayIso);
  let error: string | null = null;
  let resolved: Resolved | null = null;

  if (mode === 'birthday') {
    const birth = parseDate(birthIso);
    if (!birth || !today) {
      error = '誕生日を入力してください。';
    } else {
      const age = petAgeOnDate(birth, today);
      if (!age) error = '誕生日が今日より後になっています。';
      else if (age.value === 0) error = '1か月以上の年齢を入れてください。';
      else if (age.value > MAX_PET_AGE) error = `${MAX_PET_AGE}歳までの年齢で計算できます。`;
      else resolved = { petAge: age.value, years: age.years, months: age.months, birth };
    }
  } else {
    const y = Number(ageYears);
    const m = ageMonths === '' ? 0 : Number(ageMonths);
    if (ageYears === '' || !Number.isInteger(y) || y < 0 || !Number.isInteger(m) || m < 0 || m > 11) {
      error = '年齢は「歳」に0以上の整数、「か月」に0〜11を入れてください。';
    } else if (y + m / 12 > MAX_PET_AGE) {
      error = `${MAX_PET_AGE}歳までの年齢で計算できます。`;
    } else if (y === 0 && m === 0) {
      error = '1か月以上の年齢を入れてください。';
    } else {
      resolved = { petAge: petAgeFromYearsMonths(y, m), years: y, months: m, birth: null };
    }
  }

  // 本文の早見表に、いま入れている種類・満年齢を渡す（行と列に印を付けるため）
  const shared = useCurrentAge();
  const setShared = shared?.setCurrent;
  const sharedYears = resolved ? resolved.years : null;
  useEffect(() => {
    setShared?.({ kind, years: sharedYears });
  }, [setShared, kind, sharedYears]);

  const result = resolved ? humanAge(kind, resolved.petAge) : null;
  const all = resolved ? humanAgeAll(resolved.petAge) : null;
  const dna = resolved ? dnaHumanAge(kind, resolved.petAge) : null;
  const next = resolved?.birth && today ? nextMilestone(resolved.birth, kind, today) : null;

  const reverseValue = Number(reverseHuman);
  const reverseOk =
    reverseHuman !== '' && Number.isFinite(reverseValue) && reverseValue >= 0 && reverseValue <= maxHumanAge('small');

  return (
    <div className="card">
      <div className="field" role="group" aria-label="種類">
        <span className="field-label">種類</span>
        <div className="field-row" style={{ gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          {PET_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => {
                setKind(k);
                track(k);
              }}
              style={choiceStyle(kind === k)}
            >
              {PET_KIND_LABELS[k]}
            </button>
          ))}
        </div>
        <p className="hint">
          体の大きさの区分は表に定義がありません。迷ったら両方を見比べてください（結果の下に、選ばなかった区分の値も並べます）。
        </p>
      </div>

      <div className="field" role="group" aria-label="入れ方">
        <span className="field-label">入れ方</span>
        <div className="field-row" style={{ gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {(
            [
              ['birthday', '誕生日で入れる'],
              ['age', '年齢で入れる'],
            ] as [InputMode, string][]
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              onClick={() => {
                setMode(value);
                track(kind, value);
              }}
              style={choiceStyle(mode === value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {mode === 'birthday' ? (
        <div className="field">
          <label htmlFor="petto-birth">誕生日</label>
          <input
            id="petto-birth"
            type="date"
            value={birthIso}
            max={todayIso}
            onChange={(e) => setBirthIso(e.target.value)}
            onBlur={() => track()}
          />
          <p className="hint">誕生日が分からない保護犬・保護猫は「年齢で入れる」で、だいたいの年齢を入れてください。</p>
        </div>
      ) : (
        <div className="field">
          <span className="field-label">年齢</span>
          <div className="field-row">
            <label>
              歳
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={MAX_PET_AGE}
                value={ageYears}
                onChange={(e) => setAgeYears(e.target.value)}
                onBlur={() => track()}
              />
            </label>
            <label>
              か月
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={11}
                value={ageMonths}
                onChange={(e) => setAgeMonths(e.target.value)}
                onBlur={() => track()}
              />
            </label>
          </div>
        </div>
      )}

      {error || !resolved || !result || !all ? (
        <p className="panel quiet" role="status">
          {error ?? '年齢を入力してください。'}
        </p>
      ) : (
        <>
          <div className="panel" aria-live="polite">
            <div className="metric">
              <span className="label">
                {PET_KIND_LABELS[kind]}の{yearsMonthsLabel(resolved.years, resolved.months)}は、人間なら
              </span>
              <span className="unit">約</span>
              <span className="value">{result.rounded}</span>
              <span className="unit">歳</span>
            </div>
            <p className="hint" style={{ margin: '6px 0 0' }}>
              {result.outOfTable ? (
                <>
                  <span className="chip">{OUT_OF_TABLE_LABEL}</span>{' '}
                  {resolved.petAge < 1
                    ? '環境省の表は1歳からなので、0歳＝0から1歳の値までを直線で補っています。'
                    : '環境省の表は17歳までなので、最後の行の伸び方で延ばしています。'}
                </>
              ) : (
                '環境省の換算表の目安（年の途中は表の行の間を直線で補っています）'
              )}
            </p>
            {next && (
              <p style={{ margin: '10px 0 0', fontWeight: 700 }}>
                次の節目：{formatJa(next.date)}に人間換算で{next.milestone.name}（{next.milestone.human}歳）
                <span className="hint" style={{ fontWeight: 400 }}>
                  {' '}
                  ／その日は{next.petYears}歳
                </span>
              </p>
            )}
          </div>

          <div className="panel quiet">
            <dl className="kv">
              {PET_KINDS.filter((k) => k !== kind).map((k) => (
                <div key={k}>
                  <dt>{PET_KIND_LABELS[k]}なら</dt>
                  <dd>約{all[k].rounded}歳</dd>
                </div>
              ))}
              {dna !== null && (
                <div>
                  <dt>参考：DNAの研究の式（16×ln(年齢)＋31）</dt>
                  <dd>約{Math.round(dna)}歳</dd>
                </div>
              )}
            </dl>
            {dna !== null && (
              <p className="hint" style={{ margin: '6px 0 0' }}>
                DNAの式は1犬種（ラブラドール・レトリーバー）の研究による式で、環境省の表とは別の考え方です。
              </p>
            )}
          </div>
        </>
      )}

      <div className="field" style={{ marginTop: 20 }}>
        <label htmlFor="petto-reverse">逆引き：人間の何歳は、犬・猫の何歳？</label>
        <input
          id="petto-reverse"
          type="number"
          inputMode="numeric"
          min={0}
          value={reverseHuman}
          onChange={(e) => setReverseHuman(e.target.value)}
          onBlur={() => trackToolUse('petto-nenrei', 'reverse')}
        />
      </div>
      {reverseOk ? (
        <dl className="kv">
          {(['small', 'large'] as PetKind[]).map((k) => {
            if (reverseValue > maxHumanAge(k)) return null;
            const r = petAgeFromHuman(k, reverseValue);
            return (
              <div key={k}>
                <dt>{k === 'small' ? '小型・中型犬、猫' : '大型犬'}</dt>
                <dd>
                  約{yearsMonthsLabel(r.years, r.months)}
                  {r.outOfTable && (
                    <span className="chip" style={{ marginLeft: 8 }}>
                      {OUT_OF_TABLE_LABEL}
                    </span>
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
      ) : (
        <p className="hint">0〜{maxHumanAge('small')}の人間の年齢を入れてください。</p>
      )}
    </div>
  );
}
