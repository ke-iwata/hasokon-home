'use client';

import { trackToolUse } from '@/lib/analytics';
import { useEffect, useState } from 'react';
import {
  calcFurusato,
  DEFAULT_TAX_YEAR,
  showTaxYearSelector,
  SPECIAL_CAP_FIXED,
  TAX_YEARS,
  taxYearLabel,
  type HousingLoanTier,
  type SpouseType,
  type TaxYear,
} from '@/lib/furusato-nozei';
import { toYmd } from '@/lib/nenshu-kabe';
import NextStep from '@/app/NextStep';
import { useNextStepQuery } from '@/app/useNextStepQuery';
import { yenToManInput } from '@/lib/handoff';
import { EMPLOYMENT_RATE, HEALTH_RATE, PENSION_RATE, ratePercent } from '@/lib/shaho-ryoritsu';

const yen = (v: number) => `${Math.round(v).toLocaleString('ja-JP')}円`;
const manToYen = (v: string) => (Number(v) || 0) * 10_000;

const SPOUSES: { value: SpouseType; label: string }[] = [
  { value: 'none', label: 'なし（共働き・独身）' },
  { value: 'general', label: 'あり（配偶者控除の対象）' },
  { value: 'elderly', label: 'あり・70歳以上' },
];

/** 扶養親族の人数を選ぶ小さなセレクト */
function CountSelect({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <label style={{ fontSize: 'var(--fs-sm)' }}>
      {label}
      <span style={{ display: 'block', color: 'var(--muted)', fontWeight: 400, fontSize: 'var(--fs-xs)' }}>
        {hint}
      </span>
      <select
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ marginTop: 4, fontSize: 'var(--fs-md)' }}
      >
        {[0, 1, 2, 3, 4, 5].map((n) => (
          <option key={n} value={n}>
            {n}人
          </option>
        ))}
      </select>
    </label>
  );
}

/** 控除の内訳の1行 */
function Row({
  label,
  value,
  sub,
  strong,
}: {
  label: React.ReactNode;
  value: string;
  sub?: string;
  strong?: boolean;
}) {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'baseline',
        gap: 12,
        padding: '7px 0',
        borderBottom: '1px solid var(--border)',
        fontSize: strong ? '1rem' : '0.9rem',
        fontWeight: strong ? 700 : 400,
      }}
    >
      <span>
        {label}
        {sub && (
          <span style={{ display: 'block', color: 'var(--muted)', fontSize: 'var(--fs-xs)', fontWeight: 400 }}>
            {sub}
          </span>
        )}
      </span>
      <span style={{ whiteSpace: 'nowrap' }}>{value}</span>
    </div>
  );
}

/** 年分の選択肢の表記（例: 「令和9年分（2027年の寄附）」） */
const taxYearText = (y: TaxYear) => `${taxYearLabel(y)}（${y}年の寄附）`;

export default function Calculator({ buildDate }: { buildDate: string }) {
  const [taxYear, setTaxYear] = useState<TaxYear>(DEFAULT_TAX_YEAR);
  // 年分の切り替えを出す期間かどうか。静的HTMLはビルド日で描き、マウント後に開いた日で評価し直す
  const [asOfYmd, setAsOfYmd] = useState(() => toYmd(new Date(buildDate)));
  useEffect(() => {
    setAsOfYmd(toYmd(new Date()));
  }, []);
  const selectable = showTaxYearSelector(asOfYmd);
  // 切り替えを畳んだあとは、既定の年分で計算する
  const year = selectable ? taxYear : DEFAULT_TAX_YEAR;
  const [incomeMan, setIncomeMan] = useState('500');
  // 「この条件で次を計算する」から来たら年収を引き継ぐ（docs/features/result-handoff-next-step.md）
  useNextStepQuery('furusato-nozei', (v) => {
    if (v.salary !== undefined) setIncomeMan(yenToManInput(v.salary));
  });
  const [spouse, setSpouse] = useState<SpouseType>('none');
  const [depGeneral, setDepGeneral] = useState(0);
  const [depSpecific, setDepSpecific] = useState(0);
  const [depElderly, setDepElderly] = useState(0);
  const [useEstimate, setUseEstimate] = useState(true);
  const [socialMan, setSocialMan] = useState('');
  const [kaigo, setKaigo] = useState(false);
  const [otherIncomeTaxMan, setOtherIncomeTaxMan] = useState('');
  const [otherResidentTaxMan, setOtherResidentTaxMan] = useState('');
  const [donationInput, setDonationInput] = useState('');
  const [onestop, setOnestop] = useState(false);
  const [loanMan, setLoanMan] = useState('');
  const [loanTier, setLoanTier] = useState<HousingLoanTier>('rate5');

  const r = calcFurusato({
    income: manToYen(incomeMan),
    socialInsurance: useEstimate ? null : manToYen(socialMan),
    kaigo,
    spouse,
    dependentsGeneral: depGeneral,
    dependentsSpecific: depSpecific,
    dependentsElderly: depElderly,
    otherDeductionsIncomeTax: manToYen(otherIncomeTaxMan),
    otherDeductionsResidentTax: manToYen(otherResidentTaxMan),
    donation: Number(donationInput) || 0,
    onestop,
    housingLoanCredit: manToYen(loanMan),
    housingLoanTier: loanTier,
  }, { taxYear: year });
  const b = r.breakdown;
  const usingLimit = !donationInput || Number(donationInput) <= 0;

  const fixedCap = SPECIAL_CAP_FIXED[year];

  return (
    <div className="card">
      <div style={{ display: 'grid', gap: 14 }}>
        {selectable && (
          <div>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>寄附する年（年分）</div>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 'var(--fs-sm)' }}>
              {TAX_YEARS.map((y) => (
                <label key={y} style={{ fontWeight: 400, display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input
                    type="radio"
                    name="tax-year"
                    checked={year === y}
                    onChange={() => {
                      setTaxYear(y);
                      trackToolUse('furusato-nozei', 'select-year');
                    }}
                    style={{ width: 'auto' }}
                  />
                  {taxYearText(y)}
                </label>
              ))}
            </div>
          </div>
        )}

        <label>
          給与収入（額面・万円）
          <input
            type="number"
            inputMode="numeric"
            min={0}
            step={10}
            value={incomeMan}
            onChange={(e) => setIncomeMan(e.target.value)}
            onBlur={() => trackToolUse('furusato-nozei', 'input-income')}
          />
        </label>

        <label>
          配偶者
          <select
            value={spouse}
            onChange={(e) => {
              setSpouse(e.target.value as SpouseType);
              trackToolUse('furusato-nozei', 'select-spouse');
            }}
          >
            {SPOUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 12 }}>
          <CountSelect label="扶養親族" hint="16〜18歳・23〜69歳" value={depGeneral} onChange={setDepGeneral} />
          <CountSelect label="うち19〜22歳" hint="特定扶養親族" value={depSpecific} onChange={setDepSpecific} />
          <CountSelect label="うち70歳以上" hint="老人扶養親族" value={depElderly} onChange={setDepElderly} />
        </div>
        <p style={{ margin: '-6px 0 0', fontSize: 'var(--fs-xs)', color: 'var(--muted)' }}>
          16歳未満の子どもは扶養控除の対象外なので、人数に含めないでください。
        </p>

        <div>
          <label style={{ fontWeight: 400, display: 'flex', gap: 6, alignItems: 'flex-start', fontSize: 'var(--fs-sm)' }}>
            <input
              type="checkbox"
              checked={!useEstimate}
              onChange={(e) => setUseEstimate(!e.target.checked)}
              style={{ width: 'auto', marginTop: 3 }}
            />
            社会保険料を自分で入力する（源泉徴収票の「社会保険料等の金額」）
          </label>
          {useEstimate ? (
            <label style={{ fontWeight: 400, display: 'flex', gap: 6, alignItems: 'center', fontSize: 'var(--fs-sm)', marginTop: 8 }}>
              <input
                type="checkbox"
                checked={kaigo}
                onChange={(e) => setKaigo(e.target.checked)}
                style={{ width: 'auto' }}
              />
              40〜64歳（介護保険料がかかる）
            </label>
          ) : (
            <input
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              value={socialMan}
              onChange={(e) => setSocialMan(e.target.value)}
              placeholder="例: 73（万円）"
              style={{ marginTop: 8 }}
              aria-label="社会保険料（万円）"
            />
          )}
        </div>

        <label>
          寄付額（円・空欄なら上限額いっぱい）
          <input
            type="number"
            inputMode="numeric"
            min={0}
            step={1000}
            value={donationInput}
            onChange={(e) => setDonationInput(e.target.value)}
            onBlur={() => trackToolUse('furusato-nozei', 'input-donation')}
            placeholder={`空欄なら ${r.limit.toLocaleString('ja-JP')} 円で計算`}
          />
        </label>

        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', fontSize: 'var(--fs-sm)' }}>
          <label style={{ fontWeight: 400, display: 'flex', gap: 6, alignItems: 'center' }}>
            <input
              type="checkbox"
              checked={onestop}
              onChange={(e) => setOnestop(e.target.checked)}
              style={{ width: 'auto' }}
            />
            ワンストップ特例を使う（確定申告をしない）
          </label>
        </div>

        <details>
          <summary style={{ cursor: 'pointer', fontSize: 'var(--fs-sm)', fontWeight: 600 }}>
            住宅ローン控除を使っている
          </summary>
          <div style={{ display: 'grid', gap: 10, marginTop: 10 }}>
            <label style={{ fontSize: 'var(--fs-sm)' }}>
              住宅ローン控除額（年間・万円）
              <input
                type="number"
                inputMode="numeric"
                min={0}
                value={loanMan}
                onChange={(e) => setLoanMan(e.target.value)}
                placeholder="例: 20（万円）"
              />
            </label>
            <label style={{ fontSize: 'var(--fs-sm)' }}>
              入居した時期
              <select
                value={loanTier}
                onChange={(e) => setLoanTier(e.target.value as HousingLoanTier)}
              >
                <option value="rate5">令和4年（2022年）1月以降</option>
                <option value="rate7">平成28年〜令和3年（2016〜2021年）</option>
              </select>
            </label>
            <p style={{ margin: 0, fontSize: 'var(--fs-xs)', color: 'var(--muted)' }}>
              控除額は源泉徴収票の「住宅借入金等特別控除の額」、または年末残高 ×
              控除率で確認できます。入居時期で住民税から引ける上限が変わります。
            </p>
          </div>
        </details>

        <details>
          <summary style={{ cursor: 'pointer', fontSize: 'var(--fs-sm)', fontWeight: 600 }}>
            その他の所得控除を入れる（生命保険料控除・医療費控除・iDeCoなど）
          </summary>
          <div style={{ display: 'grid', gap: 10, marginTop: 10 }}>
            <label style={{ fontSize: 'var(--fs-sm)' }}>
              所得税の控除額（万円）
              <input
                type="number"
                inputMode="numeric"
                min={0}
                value={otherIncomeTaxMan}
                onChange={(e) => setOtherIncomeTaxMan(e.target.value)}
                placeholder="0"
              />
            </label>
            <label style={{ fontSize: 'var(--fs-sm)' }}>
              住民税の控除額（万円）
              <input
                type="number"
                inputMode="numeric"
                min={0}
                value={otherResidentTaxMan}
                onChange={(e) => setOtherResidentTaxMan(e.target.value)}
                placeholder="0"
              />
            </label>
            <p style={{ margin: 0, fontSize: 'var(--fs-xs)', color: 'var(--muted)' }}>
              生命保険料控除は所得税が最大12万円・住民税が最大7万円というように、同じ控除でも住民税のほうが上限が低いものがあります。源泉徴収票や住民税決定通知書の額を入れてください。
            </p>
          </div>
        </details>
      </div>

      {/* 結果 */}
      <div
        className="panel" style={{marginTop: 20,
          textAlign: 'center'}}
      >
        <div style={{ fontSize: 'var(--fs-sm)', color: 'var(--muted)', fontWeight: 600 }}>
          {taxYearText(year)}の上限額
          <span style={{ display: 'block', fontWeight: 400 }}>自己負担2,000円で寄付できる額</span>
        </div>
        <div style={{ fontSize: 'var(--fs-xl)', fontWeight: 700, color: 'var(--accent)', lineHeight: 1.3 }}>
          {r.limit.toLocaleString('ja-JP')}
          <span style={{ fontSize: 'var(--fs-md)', marginLeft: 2 }}>円</span>
        </div>
        <div style={{ fontSize: 'var(--fs-xs)', color: 'var(--muted)' }}>
          住民税の所得割額 {yen(r.residentTax.incomeLevy)} をもとに計算しています
          {r.specialCapKind === 'fixed' && fixedCap !== null && (
            <>
              <br />
              特例分の定額上限（{yen(fixedCap)}）で頭打ちになっています
            </>
          )}
        </div>
      </div>

      {/* 給与収入を手取り・年収の壁へ（docs/features/result-handoff-next-step.md） */}
      <NextStep
        from="furusato-nozei"
        values={manToYen(incomeMan) > 0 ? { salary: manToYen(incomeMan) } : null}
      />

      <h3 style={{ fontSize: 'var(--fs-md)', margin: '22px 0 2px' }}>
        {yen(b.donation)} 寄付したときの内訳
      </h3>
      <p style={{ margin: '0 0 8px', fontSize: 'var(--fs-sm)', color: 'var(--muted)' }}>
        {usingLimit
          ? '寄付額が空欄なので、上限額いっぱいで計算しています。'
          : '寄付額の欄に入れた金額で計算しています。'}
        {onestop ? 'ワンストップ特例（住民税からまとめて控除）。' : '確定申告する場合。'}
      </p>

      <div>
        {!onestop && (
          <Row
            label="所得税から控除"
            sub="確定申告の1〜2ヶ月後に、指定口座へ還付されます"
            value={yen(b.fromIncomeTax)}
          />
        )}
        <Row
          label="住民税から控除（基本分）"
          sub="（寄付額 − 2,000円）× 10%"
          value={yen(b.residentBasic)}
        />
        <Row
          label="住民税から控除（特例分）"
          sub={`（寄付額 − 2,000円）×（90% − 所得税率${(r.incomeTax.rate * 100).toFixed(0)}% × 1.021）`}
          value={yen(b.residentSpecial)}
        />
        {onestop && (
          <Row
            label="住民税から控除（申告特例控除分）"
            sub="ワンストップ特例では、所得税から引かれるはずの分も住民税から引かれます"
            value={yen(b.residentOnestop)}
          />
        )}
        <Row
          label="住民税から控除される合計"
          sub="翌年6月からの1年間、毎月の住民税が安くなります"
          value={yen(b.residentTotal)}
        />
        <Row label="控除の合計" value={yen(b.total)} strong />
        {b.housingLoanLoss > 0 && (
          <Row
            label="住宅ローン控除が使えなくなる分"
            sub="確定申告で課税所得が下がり、引ききれなくなった額。戻ってこないので自己負担になります"
            value={`− ${yen(b.housingLoanLoss)}`}
          />
        )}
        <Row
          label="実質の自己負担額"
          sub={
            b.outOfPocket <= 2_100
              ? '制度上の自己負担2,000円（端数を含む）'
              : b.specialCapped
                ? '上限を超えた分は自己負担になります'
                : '住宅ローン控除が使えなくなった分を含みます'
          }
          value={yen(b.outOfPocket)}
          strong
        />
      </div>

      {b.specialCapped && b.donation > 0 && (
        <div className="note" style={{ marginTop: 14 }}>
          <strong>上限額を超えています。</strong>
          {b.specialCapKind === 'fixed'
            ? `特例分が${taxYearLabel(year)}から加わった定額の上限（${yen(r.specialCap)}）で頭打ちになったため、`
            : `特例分が住民税所得割額の20%（${yen(r.specialCap)}）で頭打ちになったため、`}
          超えた分はほとんど戻ってきません。自己負担は {yen(b.outOfPocket)} です。上限額の {yen(r.limit)} 以内に収めることをおすすめします。
        </div>
      )}

      {r.onestopAdvantage > 0 && (
        <div className="note" style={{ marginTop: 14 }}>
          <strong>ワンストップ特例を使うと {yen(r.onestopAdvantage)} 得します。</strong>
          確定申告をすると寄附金控除で課税所得が下がり、住宅ローン控除を引ききれなくなります。ワンストップ特例なら課税所得が下がらないため、住宅ローン控除をそのまま使えます。寄付先が5自治体以内で、他に確定申告の必要がなければワンストップ特例をおすすめします。
        </div>
      )}

      {r.housingLoan && (
        <details style={{ marginTop: 14 }}>
          <summary style={{ cursor: 'pointer', fontSize: 'var(--fs-sm)', fontWeight: 600 }}>
            住宅ローン控除の内訳を見る
          </summary>
          <table style={{ marginTop: 10, fontSize: 'var(--fs-sm)' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left' }}>　</th>
                <th>寄付しない場合</th>
                <th>この寄付をした場合</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th style={{ textAlign: 'left' }}>所得税から</th>
                <td>{yen(r.housingLoanBase!.fromIncomeTax)}</td>
                <td>{yen(r.housingLoan.fromIncomeTax)}</td>
              </tr>
              <tr>
                <th style={{ textAlign: 'left' }}>住民税から</th>
                <td>{yen(r.housingLoanBase!.fromResidentTax)}</td>
                <td>{yen(r.housingLoan.fromResidentTax)}</td>
              </tr>
              <tr>
                <th style={{ textAlign: 'left' }}>住民税から引ける上限</th>
                <td>{yen(r.housingLoanBase!.residentCap)}</td>
                <td>{yen(r.housingLoan.residentCap)}</td>
              </tr>
              <tr>
                <th style={{ textAlign: 'left' }}>実際に使えた額</th>
                <td>{yen(r.housingLoanBase!.used)}</td>
                <td>{yen(r.housingLoan.used)}</td>
              </tr>
              <tr>
                <th style={{ textAlign: 'left' }}>使えず切り捨てになる額</th>
                <td>{yen(r.housingLoanBase!.wasted)}</td>
                <td>{yen(r.housingLoan.wasted)}</td>
              </tr>
            </tbody>
          </table>
          <p style={{ fontSize: 'var(--fs-xs)', color: 'var(--muted)', marginTop: 8 }}>
            住宅ローン控除はまず所得税から引き、引ききれない分だけを住民税から引けます。住民税側には上限（所得税の課税総所得金額等の
            {loanTier === 'rate7' ? '7%・最高136,500円' : '5%・最高97,500円'}
            ）があり、それも超えた分は切り捨てになります。
          </p>
        </details>
      )}

      {year >= 2027 && (
        <p style={{ marginTop: 14, fontSize: 'var(--fs-xs)', color: 'var(--muted)' }}>
          給与と公的年金の両方がある方は、令和9年分から控除が280万円で頭打ちになるため、上限額が下がることがあります（この計算機は年金収入を扱いません）。
        </p>
      )}

      {r.limit === 0 && (
        <div className="note" style={{ marginTop: 14 }}>
          住民税の所得割がかからないため、ふるさと納税をしても控除は受けられません（寄付額はすべて自己負担になります）。
        </div>
      )}

      <details style={{ marginTop: 16 }}>
        <summary style={{ cursor: 'pointer', fontSize: 'var(--fs-sm)', fontWeight: 600 }}>
          計算の途中経過を見る
        </summary>
        <table style={{ marginTop: 10, fontSize: 'var(--fs-sm)' }}>
          <tbody>
            <tr>
              <th style={{ textAlign: 'left' }}>給与収入</th>
              <td>{yen(manToYen(incomeMan))}</td>
            </tr>
            <tr>
              <th style={{ textAlign: 'left' }}>− 給与所得控除</th>
              <td>{yen(r.salaryDeduction)}</td>
            </tr>
            <tr>
              <th style={{ textAlign: 'left' }}>＝ 合計所得金額</th>
              <td>{yen(r.totalIncome)}</td>
            </tr>
            <tr>
              <th style={{ textAlign: 'left' }}>
                社会保険料{r.socialInsuranceEstimated ? '（概算）' : ''}
              </th>
              <td>{yen(r.socialInsurance)}</td>
            </tr>
            <tr>
              <th style={{ textAlign: 'left' }}>基礎控除（所得税 / 住民税）</th>
              <td>
                {yen(r.incomeTax.basicDeduction)} / {yen(r.residentTax.basicDeduction)}
              </td>
            </tr>
            <tr>
              <th style={{ textAlign: 'left' }}>所得控除の合計（所得税 / 住民税）</th>
              <td>
                {yen(r.incomeTax.deductionTotal)} / {yen(r.residentTax.deductionTotal)}
              </td>
            </tr>
            <tr>
              <th style={{ textAlign: 'left' }}>課税所得（所得税 / 住民税）</th>
              <td>
                {yen(r.incomeTax.taxableIncome)} / {yen(r.residentTax.taxableIncome)}
              </td>
            </tr>
            <tr>
              <th style={{ textAlign: 'left' }}>所得税率</th>
              <td>{(r.incomeTax.rate * 100).toFixed(0)}%</td>
            </tr>
            <tr>
              <th style={{ textAlign: 'left' }}>調整控除</th>
              <td>{yen(r.residentTax.adjustment)}</td>
            </tr>
            <tr>
              <th style={{ textAlign: 'left' }}>住民税の所得割額</th>
              <td>{yen(r.residentTax.incomeLevy)}</td>
            </tr>
          </tbody>
        </table>
        {r.socialInsuranceEstimated && (
          <p style={{ fontSize: 'var(--fs-xs)', color: 'var(--muted)', marginTop: 8 }}>
            社会保険料は健康保険{ratePercent(HEALTH_RATE)}・厚生年金{ratePercent(PENSION_RATE)}・雇用保険{ratePercent(EMPLOYMENT_RATE)}（本人負担分）で概算しています。厚生年金には上限があるため、高収入ほど負担率は下がります。正確に出したい場合は源泉徴収票の「社会保険料等の金額」を入力してください。
          </p>
        )}
      </details>
    </div>
  );
}
