'use client';

import { trackToolUse } from '@/lib/analytics';
import { useEffect, useState } from 'react';
import {
  type AgeBand,
  type CopayPercent,
  NEXT_TABLE_SOURCE,
  ageGroupOf,
  bracketsFor,
  calcKogakuRyoyohi,
  defaultCopay,
  toYm,
} from '@/lib/kogaku-ryoyohi';

const fmtYen = (yen: number) => `${yen.toLocaleString('ja-JP')}円`;

/** '2026-08' → '2026年8月'（0埋めを落とす） */
const fmtMonth = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return `${y}年${m}月`;
};

// 限度額の表は70歳未満／70歳以上の2つだが、窓口負担割合の既定値が70〜74歳と75歳以上で違うので3つで聞く
const AGE_BANDS: { value: AgeBand; label: string }[] = [
  { value: 'under70', label: '70歳未満' },
  { value: 'age70to74', label: '70〜74歳' },
  { value: 'over75', label: '75歳以上' },
];

const COPAY_PERCENTS: { value: CopayPercent; label: string }[] = [
  { value: 30, label: '3割' },
  { value: 20, label: '2割' },
  { value: 10, label: '1割' },
];

/**
 * @param buildMonth ビルド時点の暦月（'YYYY-MM'）。静的書き出しなので、サーバ描画と
 *   ハイドレーション直後はこの固定値を初期値にし（一致しないとReactが警告を出す）、
 *   マウント後に「画面を開いた月」へ差し替える。7月にビルドしたHTMLを8月に開いたとき、
 *   改正前の限度額のまま表示されるのを防ぐため（lib/nenshu-kabe.ts と同じ考え方）
 */
export default function Calculator({ buildMonth }: { buildMonth: string }) {
  const [ageBand, setAgeBand] = useState<AgeBand>('under70');
  const [bracketId, setBracketId] = useState('u70-c');
  const [medicalCost, setMedicalCost] = useState('1000000');
  const [pastCount, setPastCount] = useState('0');
  const [treatmentMonth, setTreatmentMonth] = useState(buildMonth);
  const [outpatientOnly, setOutpatientOnly] = useState(false);
  const [copayPercent, setCopayPercent] = useState<CopayPercent | ''>('');
  const [annualPaidBefore, setAnnualPaidBefore] = useState('0');
  const [lowIncomeConfirmed, setLowIncomeConfirmed] = useState(false);

  useEffect(() => {
    setTreatmentMonth(toYm(new Date()));
  }, []);

  const ageGroup = ageGroupOf(ageBand);
  const age7074 = ageBand === 'age70to74';

  // 診療月によって表が変わるので、選択肢もそのつど引き直す。
  // 年齢区分を切り替えた直後は前の区分IDが残るため、無ければ先頭に落とす。
  // 表がまだ無い月（2027-08 以降）は一覧が空で bracket が undefined になり、計算は ok: false を返す
  const month = /^\d{4}-\d{2}$/.test(treatmentMonth) ? treatmentMonth : buildMonth;
  const brackets = bracketsFor(ageGroup, month);
  const bracket = brackets.find((b) => b.id === bracketId) ?? brackets[0];

  const r = calcKogakuRyoyohi({
    ageGroup,
    bracketId: bracket?.id ?? bracketId,
    medicalCost: Number(medicalCost) || 0,
    pastCount: Number(pastCount) || 0,
    treatmentMonth: month,
    outpatientOnly,
    age7074,
    copayPercent: copayPercent === '' ? undefined : copayPercent,
    annualPaidBefore: Number(annualPaidBefore) || 0,
    lowIncomeConfirmed,
  });

  const changeAgeBand = (next: AgeBand) => {
    setAgeBand(next);
    // 窓口負担割合の既定値は年齢で変わるので、選び直した値は捨てる
    setCopayPercent('');
    // 70〜74歳と75歳以上の行き来では限度額の表が同じなので、所得区分などは残す
    if (ageGroupOf(next) === ageGroup) return;
    const nextBrackets = bracketsFor(ageGroupOf(next), month);
    if (nextBrackets.length > 0) setBracketId(nextBrackets[0].id);
    setOutpatientOnly(false);
    setLowIncomeConfirmed(false);
  };

  return (
    <div className="card">
      <div className="field">
        <label htmlFor="age-band">年齢区分</label>
        <select
          id="age-band"
          value={ageBand}
          onChange={(e) => {
            changeAgeBand(e.target.value as AgeBand);
            trackToolUse('kogaku-ryoyohi', 'select-age');
          }}
        >
          {AGE_BANDS.map((a) => (
            <option key={a.value} value={a.value}>
              {a.label}
            </option>
          ))}
        </select>
        {ageBand === 'over75' && (
          <p className="hint">
            65〜74歳で障害の認定を受けて後期高齢者医療に加入している方は「75歳以上」を選んでください。
          </p>
        )}
      </div>

      {bracket && (
        <div className="field">
          <label htmlFor="bracket">所得区分</label>
          <select
            id="bracket"
            value={bracket.id}
            onChange={(e) => {
              setBracketId(e.target.value);
              trackToolUse('kogaku-ryoyohi', 'select-bracket');
            }}
          >
            {brackets.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}｜{b.incomeGuide}
              </option>
            ))}
          </select>
          <p className="hint">{bracket.standard}</p>
        </div>
      )}

      <div className="field">
        <label htmlFor="medical-cost">1か月の医療費（保険適用分の10割・円）</label>
        <input
          id="medical-cost"
          type="number"
          inputMode="numeric"
          min={0}
          step={10000}
          value={medicalCost}
          onChange={(e) => setMedicalCost(e.target.value)}
          onBlur={() => trackToolUse('kogaku-ryoyohi', 'input-medical-cost')}
        />
        <p className="hint">
          {r.ok ? (
            <>窓口で払った額（{r.copayPercent / 10}割）ではなく、医療費の総額（10割）を入れてください。</>
          ) : (
            '窓口で払った額ではなく、医療費の総額（10割）を入れてください。'
          )}
          差額ベッド代・食事代・先進医療などの保険適用外の費用は含みません。
        </p>
      </div>

      <div className="field field-row">
        <label>
          診療月
          <input
            type="month"
            value={treatmentMonth}
            onChange={(e) => setTreatmentMonth(e.target.value)}
          />
        </label>
        <label>
          直近12か月に高額療養費を受けた回数
          <select value={pastCount} onChange={(e) => setPastCount(e.target.value)}>
            <option value="0">0回</option>
            <option value="1">1回</option>
            <option value="2">2回</option>
            <option value="3">3回以上</option>
          </select>
        </label>
      </div>

      {!r.ok ? (
        <div className="panel" role="status">
          <p style={{ margin: 0 }}>
            厚生労働省の資料『
            <a href={NEXT_TABLE_SOURCE.url} target="_blank" rel="noopener noreferrer">
              {NEXT_TABLE_SOURCE.title}
            </a>
            』では、2027年8月の診療分から所得区分が細かく分かれ、上限額が変わるとされています。
            この計算機はまだ新しい表に対応していません。
          </p>
          <p className="hint">
            {fmtMonth(r.treatmentMonth)}
            の診療分は計算していません（2026年8月〜2027年7月の表で計算すると、上限額を低く出すおそれがあるため）。
            2027年7月以前の診療月を選ぶと計算できます。
          </p>
        </div>
      ) : (
        <>
          {ageGroup === 'over70' && (
            <div className="field field-row">
              <label>
                この月の受診
                <select
                  value={outpatientOnly ? 'outpatient' : 'all'}
                  onChange={(e) => setOutpatientOnly(e.target.value === 'outpatient')}
                >
                  <option value="all">入院を含む（世帯単位）</option>
                  <option value="outpatient">外来のみ（個人ごと）</option>
                </select>
              </label>
              <label>
                窓口負担割合
                <select
                  value={copayPercent === '' ? defaultCopay(r.bracket, age7074) : copayPercent}
                  onChange={(e) => setCopayPercent(Number(e.target.value) as CopayPercent)}
                >
                  {COPAY_PERCENTS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {r.annualLimit !== null && (
            <div className="field">
              <label htmlFor="annual-paid">
                {r.annualPeriodLabel}に、この月より前に払った自己負担の累計（円）
              </label>
              <input
                id="annual-paid"
                type="number"
                inputMode="numeric"
                min={0}
                step={10000}
                value={annualPaidBefore}
                onChange={(e) => setAnnualPaidBefore(e.target.value)}
              />
              <p className="hint">
                年間上限は8月から翌年7月までの通算です。分からなければ0のままで構いません。
              </p>
            </div>
          )}

          {r.bracket.limit.annualLowIncome !== undefined && (
            <label
              className="field"
              style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontWeight: 400 }}
            >
              <input
                type="checkbox"
                checked={lowIncomeConfirmed}
                onChange={(e) => setLowIncomeConfirmed(e.target.checked)}
                style={{ width: 'auto', marginTop: 3 }}
              />
              <span className="hint">
                年収 約200万円以下（標準報酬月額15万円以下）と保険者に確認されている
                <br />
                年間上限が{fmtYen(r.bracket.limit.annualLowIncome)}
                に下がります（令和9年8月以降に償還払いで精算）
              </span>
            </label>
          )}

          <div className="panel">
            <div className="metric">
              <span className="value">{r.monthlyLimit.toLocaleString('ja-JP')}</span>
              <span className="unit">円</span>
              <span className="label">
                が{fmtMonth(r.treatmentMonth)}分の自己負担限度額
                {r.outpatientApplied && '（外来・個人ごと）'}
              </span>
            </div>
            <p className="hint">
              {r.tableLabel}の限度額表を適用（{r.bracket.name}）
              {r.multiApplied && ' ／ 多数回該当（4か月目以降）の額です'}
            </p>
          </div>

          <dl className="kv">
            <div>
              <dt>窓口で払う額（{r.copayPercent / 10}割負担）</dt>
              <dd>{fmtYen(r.copay)}</dd>
            </div>
            <div>
              <dt>実際に負担する額</dt>
              <dd>{fmtYen(r.payment)}</dd>
            </div>
            <div>
              <dt>高額療養費として戻る額</dt>
              <dd style={{ color: 'var(--accent)' }}>{fmtYen(r.refund)}</dd>
            </div>
            <div>
              <dt>多数回該当の限度額（4か月目以降）</dt>
              <dd>{r.multiLimit === null ? '適用なし' : fmtYen(r.multiLimit)}</dd>
            </div>
          </dl>

          {r.annualLimit !== null ? (
            <div className="panel quiet">
              <strong>年間上限（{r.annualPeriodLabel}）</strong>
              <dl className="kv">
                <div>
                  <dt>年間上限{r.outpatientApplied && '（外来）'}</dt>
                  <dd>{fmtYen(r.annualLimit)}</dd>
                </div>
                <div>
                  <dt>この月までの累計</dt>
                  <dd>{fmtYen(r.annualPaidTotal)}</dd>
                </div>
                <div>
                  <dt>上限までの残り</dt>
                  <dd>{fmtYen(r.annualRemaining ?? 0)}</dd>
                </div>
              </dl>
              <p className="hint">
                {r.annualCapReached
                  ? `年間上限に達しています。${r.annualPeriodLabel}の残りの月は、この区分の医療費の自己負担がありません。`
                  : `年間上限に達すると、${r.annualPeriodLabel}の残りの月は自己負担がなくなります。`}
                {r.annualReduction > 0 &&
                  `この月は年間上限に達したことで、月額上限より${fmtYen(r.annualReduction)}少ない負担になります。`}
              </p>
            </div>
          ) : (
            <div className="panel quiet">
              <p className="hint" style={{ margin: 0 }}>
                年間上限（年単位の上限額）は令和8年8月診療分から新設された仕組みです。
                {fmtMonth(r.treatmentMonth)}の診療分にはまだ適用されません。
              </p>
            </div>
          )}

          {r.comparison && (
            <div className="panel quiet">
              <strong>
                {r.comparison.direction === 'before' ? '改正前と比べると' : '2026年8月からはこうなります'}
              </strong>
              <dl className="kv">
                <div>
                  <dt>{r.comparison.tableLabel}の限度額</dt>
                  <dd>{fmtYen(r.comparison.monthlyLimit)}</dd>
                </div>
                <div>
                  <dt>差額</dt>
                  <dd>
                    {r.comparison.diff === 0
                      ? '同額（据え置き）'
                      : `${r.comparison.diff > 0 ? '＋' : '−'}${fmtYen(Math.abs(r.comparison.diff))}`}
                  </dd>
                </div>
              </dl>
              <p className="hint">
                限度額は<strong>診療を受けた月</strong>で決まります。2026年7月以前の診療分には改正前の限度額が適用されます。
              </p>
            </div>
          )}
        </>
      )}

      <div className="note">
        本計算は本人1人・1か月・1つの医療機関分の目安です。世帯合算（同じ世帯の21,000円以上の自己負担の合算）、
        入院時の食事代・差額ベッド代・先進医療などの保険適用外の費用、健康保険組合の付加給付は含みません。
        実際の限度額と払い戻し額は、加入している健康保険（協会けんぽ・健保組合・国民健康保険・後期高齢者医療）にご確認ください。
      </div>
    </div>
  );
}
