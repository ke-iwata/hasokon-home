'use client';

import { trackToolUse } from '@/lib/analytics';
import { useState } from 'react';
import { ToolLink } from '@/app/PublicToolLink';
import { isPublicTool } from '@/lib/registry';
import {
  EMPTY_INPUT,
  FIELD,
  calcShotokuzei,
  deductionEffects,
  parseYenInput,
  type AoiroKind,
  type MedicalKind,
  type ShotokuzeiInput,
  type SpouseKind,
  type StatusKind,
} from '@/lib/shotokuzei-keisan';

const SLUG = 'shotokuzei-keisan';
const fmtYen = (yen: number) => `${yen.toLocaleString('ja-JP')}円`;

/**
 * 公開前かもしれないツールへの本文中のリンク。public ならリンク、そうでなければ文字だけ
 * （public のページから noindex のページへリンクしない。仕様書「出し方（ページ・SEO）」）
 */
function MaybeToolLink({ slug, children }: { slug: string; children: React.ReactNode }) {
  return isPublicTool(slug) ? <ToolLink slug={slug}>{children}</ToolLink> : <>{children}</>;
}

/** 金額の欄（文字列のまま持ち、全角・カンマ・「万」も読む） */
const YEN_KEYS = [
  'salary',
  'salaryWithheld',
  'salarySocialInsurance',
  'salaryLifeInsurance',
  'salaryEarthquake',
  'housingLoanPossible',
  'adjustmentKodomo',
  'pension',
  'pensionWithheld',
  'zatsuGyomuRevenue',
  'zatsuGyomuExpenses',
  'zatsuOtherRevenue',
  'zatsuOtherExpenses',
  'zatsuWithheld',
  'businessRevenue',
  'businessExpenses',
  'socialInsuranceExtra',
  'smallEnterprise',
  'lifeInsuranceExtra',
  'earthquakeExtra',
  'medicalExpenses',
  'medicalCompensation',
  'otcExpenses',
  'donation',
  'spouseSalary',
  'specialRelativeSalary',
  'housingLoanFirstYear',
  'prepaid',
] as const;
type YenKey = (typeof YEN_KEYS)[number];

const COUNT_KEYS = [
  'dependentsGeneral',
  'dependentsSpecific',
  'dependentsElderly',
  'dependentsDokyoRoshin',
  'disabledGeneral',
  'disabledSpecial',
  'disabledSpecialCohabiting',
] as const;
type CountKey = (typeof COUNT_KEYS)[number];

const EMPTY_DRAFT = Object.fromEntries(YEN_KEYS.map((k) => [k, ''])) as Record<YenKey, string>;
const EMPTY_COUNTS = Object.fromEntries(COUNT_KEYS.map((k) => [k, 0])) as Record<CountKey, number>;

function YenField({
  id,
  label,
  value,
  onChange,
  hint,
}: {
  id: YenKey;
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: React.ReactNode;
}) {
  const invalid = parseYenInput(value) === null;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={value}
        placeholder="0"
        aria-invalid={invalid || undefined}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => trackToolUse(SLUG, `input-${id}`)}
      />
      {invalid && <p className="hint">数字で入れてください（「450万」「1,234,567」も読めます）。</p>}
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

function CountField({ id, label, value, onChange }: { id: string; label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {Array.from({ length: 7 }, (_, n) => (
          <option key={n} value={n}>
            {n}人
          </option>
        ))}
      </select>
    </div>
  );
}

function Checkbox({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="field" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontWeight: 400 }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} style={{ width: 'auto', marginTop: 3 }} />
      <span>{children}</span>
    </label>
  );
}

/** 入力の群。スマホで長くならないよう開閉式にする（給与だけ最初から開く） */
function Section({ title, open, children }: { title: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details open={open} style={{ marginTop: 12 }}>
      <summary style={{ cursor: 'pointer', fontSize: 'var(--fs-sm)', fontWeight: 600 }}>{title}</summary>
      <div style={{ marginTop: 8 }}>{children}</div>
    </details>
  );
}

function Select<T extends string>({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        value={value}
        onChange={(e) => {
          onChange(e.target.value as T);
          trackToolUse(SLUG, `select-${id}`);
        }}
      >
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
}

export default function Calculator() {
  const [d, setD] = useState<Record<YenKey, string>>(EMPTY_DRAFT);
  const [counts, setCounts] = useState<Record<CountKey, number>>(EMPTY_COUNTS);
  const [pensionOver65, setPensionOver65] = useState(true);
  const [aoiro, setAoiro] = useState<AoiroKind>('none');
  const [medicalKind, setMedicalKind] = useState<MedicalKind>('medical');
  const [spouse, setSpouse] = useState<SpouseKind>('none');
  const [status, setStatus] = useState<StatusKind>('none');
  const [student, setStudent] = useState(false);
  const [studentWorkBased, setStudentWorkBased] = useState(true);

  const set = (k: YenKey) => (v: string) => setD((prev) => ({ ...prev, [k]: v }));
  const setCount = (k: CountKey) => (v: number) => setCounts((prev) => ({ ...prev, [k]: v }));
  const yen = (k: YenKey) => parseYenInput(d[k]) ?? 0;
  const yenField = (k: YenKey, label: string, hint?: React.ReactNode) => (
    <YenField id={k} label={label} value={d[k]} onChange={set(k)} hint={hint} />
  );

  const input: ShotokuzeiInput = {
    ...EMPTY_INPUT,
    ...Object.fromEntries(YEN_KEYS.filter((k) => k !== 'specialRelativeSalary').map((k) => [k, yen(k)])),
    ...counts,
    specialRelativeSalaries: yen('specialRelativeSalary') > 0 ? [yen('specialRelativeSalary')] : [],
    pensionOver65,
    aoiro,
    medicalKind,
    spouse,
    status,
    student,
    studentWorkBased,
  };
  const r = calcShotokuzei(input);
  const effects = deductionEffects(input).filter((e) => e.deduction > 0);
  const hasInput = YEN_KEYS.some((k) => yen(k) > 0);

  return (
    <div className="card">
      <p className="hint" style={{ marginTop: 0 }}>
        入れた欄だけ計算に使います。空欄は0円です。金額は「450万」「1,234,567」のようにも入れられます。
      </p>

      <Section title="1. 給与（源泉徴収票の欄をそのまま）" open>
        {yenField('salary', '支払金額')}
        {yenField('salaryWithheld', '源泉徴収税額')}
        {yenField('salarySocialInsurance', '社会保険料等の金額')}
        {yenField('salaryLifeInsurance', '生命保険料の控除額')}
        {yenField('salaryEarthquake', '地震保険料の控除額')}
        {yenField(
          'housingLoanPossible',
          '住宅借入金等特別控除可能額',
          '「住宅借入金等特別控除の額」（年末調整で引けた額）ではなく「可能額」のほうです。副業などで税額が増えると、可能額までもっと引けることがあります。',
        )}
        {yenField(
          'adjustmentKodomo',
          '所得金額調整控除額',
          '給与が850万円を超え、23歳未満の扶養親族か特別障害者がいる人の分（年末調整で計算済みの額）。年末調整を受けていない人は、この欄は使えません。給与と年金の両方がある人の分はこちらで計算します。',
        )}
        <p className="hint">
          欄の場所は<ToolLink slug="gensen-choshuhyo">源泉徴収票の見方</ToolLink>で確かめられます。
        </p>
      </Section>

      <Section title="2. 公的年金等">
        {yenField('pension', '公的年金等の収入金額（源泉徴収票の「支払金額」）')}
        <Checkbox checked={pensionOver65} onChange={setPensionOver65}>
          2026年12月31日に65歳以上（1962年1月1日以前の生まれ）
        </Checkbox>
        {yenField('pensionWithheld', '源泉徴収税額')}
      </Section>

      <Section title="3. 副業・その他（雑所得）">
        {yenField('zatsuGyomuRevenue', '業務の収入（副業の原稿料・講演料・ネット販売など）')}
        {yenField('zatsuGyomuExpenses', '業務の必要経費')}
        {yenField('zatsuOtherRevenue', 'その他の収入（個人年金保険など）')}
        {yenField('zatsuOtherExpenses', 'その他の必要経費（払込保険料など）')}
        {yenField('zatsuWithheld', '報酬から源泉徴収された額', '支払調書などにある額。報酬の10.21%が多い')}
        <p className="hint">雑所得の赤字は、給与などほかの所得と差し引きできません（0円として計算します）。</p>
      </Section>

      <Section title="4. 事業所得（営業等）">
        {yenField('businessRevenue', '収入金額')}
        {yenField('businessExpenses', '必要経費')}
        <Select
          id="aoiro"
          label="青色申告特別控除"
          value={aoiro}
          onChange={setAoiro}
          options={[
            ['none', '白色申告（0円）'],
            ['etax', '65万円（e-Tax・電子帳簿）'],
            ['paper', '55万円（複式簿記・書面提出）'],
            ['basic', '10万円'],
          ]}
        />
        <p className="hint">青色申告特別控除は、控除する前の事業所得の額までです。</p>
      </Section>

      <Section title="5. 所得控除">
        {yenField('socialInsuranceExtra', '社会保険料（給与から引かれた分のほか。国民年金・国民健康保険など）')}
        {yenField('smallEnterprise', '小規模企業共済等掛金（iDeCo など）')}
        {yenField('lifeInsuranceExtra', '生命保険料控除（年末調整で出していない分）', '給与の分と合わせて12万円が上限です。')}
        {yenField('earthquakeExtra', '地震保険料控除（年末調整で出していない分）', '給与の分と合わせて5万円が上限です。')}
        <Select
          id="medicalKind"
          label="医療費の控除（どちらか一方）"
          value={medicalKind}
          onChange={setMedicalKind}
          options={[
            ['medical', '医療費控除'],
            ['selfMedication', 'セルフメディケーション税制'],
          ]}
        />
        {medicalKind === 'medical' ? (
          <>
            {yenField('medicalExpenses', '支払った医療費（家族の分も合算）')}
            {yenField('medicalCompensation', '保険金などで補填される額')}
          </>
        ) : (
          yenField('otcExpenses', '対象医薬品の購入額')
        )}
        <p className="hint">
          どちらが得かは<ToolLink slug="iryohi-kojo">医療費控除 計算機</ToolLink>で比べられます。
        </p>
        {yenField(
          'donation',
          '寄附金（ふるさと納税など）の合計',
          <strong>
            確定申告をすると、ワンストップ特例は団体の数に関係なく無効になります。その年の寄附を全部ここに入れてください。
          </strong>,
        )}
        <Select
          id="spouse"
          label="配偶者"
          value={spouse}
          onChange={setSpouse}
          options={[
            ['none', 'いない・控除を受けない'],
            ['general', '70歳未満'],
            ['elderly', '70歳以上'],
          ]}
        />
        {spouse !== 'none' && yenField('spouseSalary', '配偶者の給与収入', '136万円以下なら配偶者控除、それを超えると配偶者特別控除（201.6万円未満まで）')}
        <CountField id="dependentsGeneral" label="扶養親族（16〜18歳・23〜69歳）" value={counts.dependentsGeneral} onChange={setCount('dependentsGeneral')} />
        <CountField id="dependentsSpecific" label="特定扶養親族（19〜22歳）" value={counts.dependentsSpecific} onChange={setCount('dependentsSpecific')} />
        <CountField id="dependentsElderly" label="老人扶養親族（70歳以上・同居老親等を除く）" value={counts.dependentsElderly} onChange={setCount('dependentsElderly')} />
        <CountField id="dependentsDokyoRoshin" label="同居老親等" value={counts.dependentsDokyoRoshin} onChange={setCount('dependentsDokyoRoshin')} />
        {yenField('specialRelativeSalary', '19〜22歳で扶養の範囲を超えた親族の給与収入（特定親族特別控除）', '1人分。給与収入136万円超〜188万円以下で段階的に控除されます。')}
        <CountField id="disabledGeneral" label="障害者（本人・配偶者・扶養親族の人数）" value={counts.disabledGeneral} onChange={setCount('disabledGeneral')} />
        <CountField id="disabledSpecial" label="特別障害者（同居を除く）" value={counts.disabledSpecial} onChange={setCount('disabledSpecial')} />
        <CountField id="disabledSpecialCohabiting" label="同居特別障害者" value={counts.disabledSpecialCohabiting} onChange={setCount('disabledSpecialCohabiting')} />
        <Select
          id="status"
          label="寡婦・ひとり親"
          value={status}
          onChange={setStatus}
          options={[
            ['none', 'あてはまらない'],
            ['kafu', '寡婦'],
            ['hitorioya', 'ひとり親'],
          ]}
        />
        <Checkbox checked={student} onChange={setStudent}>
          勤労学生
        </Checkbox>
        {student && (
          <Checkbox checked={studentWorkBased} onChange={setStudentWorkBased}>
            業務の雑所得・事業所得は自分の勤労によるもの（Webライター・家庭教師など。勤労による所得に数えます）
          </Checkbox>
        )}
      </Section>

      <Section title="6. 税額控除（住宅ローン控除）">
        {yenField(
          'housingLoanFirstYear',
          '1年目など、源泉徴収票に可能額が無い人：計算明細書の控除額',
          '給与の「住宅借入金等特別控除可能額」を入れた人は0のまま。入れた額をそのまま使い、合計所得金額などの要件はこの計算機では確かめません。',
        )}
        <p className="hint">
          控除額の目安は<MaybeToolLink slug="jutaku-loan-kojo">住宅ローン控除 計算機</MaybeToolLink>で出せます。
        </p>
      </Section>

      <Section title="7. 予定納税額">
        {yenField('prepaid', '第1期分・第2期分の合計', '7月と11月に納めた予定納税の額。通知が来ていなければ0')}
      </Section>

      <div
        className="panel"
        style={{ position: 'sticky', bottom: 8, zIndex: 1, boxShadow: 'var(--shadow-md)', padding: '8px 12px', marginTop: 16 }}
        aria-live="polite"
      >
        <strong style={{ fontSize: 'var(--fs-lg)' }}>
          {r.refund > 0
            ? `還付される額：${fmtYen(r.refund)}`
            : r.pay > 0
              ? `納める額：${fmtYen(r.pay)}`
              : hasInput
                ? '納める額も還付もありません'
                : '金額を入れると計算します'}
        </strong>
        <span className="hint" style={{ display: 'block', margin: 0 }}>
          所得税及び復興特別所得税 {fmtYen(r.totalTax)} − 源泉徴収 {fmtYen(r.withheld)}
          {r.prepaid > 0 && ` − 予定納税 ${fmtYen(r.prepaid)}`}
        </span>
      </div>

      {r.housingLoanLeft > 0 && r.housingLoanCredit > 0 && (
        <p className="hint">
          住宅ローン控除のうち {fmtYen(r.housingLoanLeft)} は所得税から引ききれません。残りは翌年度の住民税から引かれることがあります（
          <MaybeToolLink slug="juminzei-keisan">住民税 計算機</MaybeToolLink>）。
        </p>
      )}
      {r.statusExcluded && <p className="hint">合計所得金額が500万円を超えるので、寡婦控除・ひとり親控除は入れていません。</p>}
      {r.studentExcluded && (
        <p className="hint">所得の要件（合計所得85万円以下・年金や投資など勤労による所得以外が10万円以下）を満たさないので、勤労学生控除は入れていません。</p>
      )}
      {r.adjustmentPension > 0 && (
        <p className="hint">給与と年金の両方があるので、所得金額調整控除 {fmtYen(r.adjustmentPension)} を給与所得から引いています。</p>
      )}

      <h3 style={{ fontSize: 'var(--fs-md)', marginBottom: 4 }}>確定申告書 第一表の順</h3>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>欄</th>
              <th>項目</th>
              <th style={{ textAlign: 'right' }}>金額</th>
            </tr>
          </thead>
          <tbody>
            {r.lines.map((l) => (
              <tr key={l.key}>
                <td style={{ whiteSpace: 'nowrap' }}>{FIELD[l.key]}</td>
                <td>{l.label}</td>
                <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                  {l.key === 'filingTax' && l.amount < 0 ? `△${fmtYen(-l.amount)}` : fmtYen(l.amount)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">
        欄番号は令和8年分の確定申告書 第一表（令和八年分以降用）のものです。申告納税額がマイナスのときは「△」を付けて書きます。
      </p>

      {effects.length > 0 && (
        <>
          <h3 style={{ fontSize: 'var(--fs-md)', marginBottom: 4 }}>控除ごとの効き目</h3>
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>控除</th>
                  <th style={{ textAlign: 'right' }}>控除額</th>
                  <th style={{ textAlign: 'right' }}>所得税の差</th>
                </tr>
              </thead>
              <tbody>
                {effects.map((e) => (
                  <tr key={e.key}>
                    <td>{e.label}</td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{fmtYen(e.deduction)}</td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{fmtYen(e.effect)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint">その控除だけを外して計算し直したときとの差です（所得税と復興特別所得税。住民税の分は含みません）。</p>
        </>
      )}

      <div className="note">
        この計算は目安です。申告は国税庁の確定申告書等作成コーナーか税務署で行ってください。住民税の額はここでは出しません（
        <MaybeToolLink slug="juminzei-keisan">住民税 計算機</MaybeToolLink>
        ）。令和9年分（2027年の所得）には使えません。入力した値はこの端末の中で計算し、送信・保存しません。
      </div>
    </div>
  );
}
