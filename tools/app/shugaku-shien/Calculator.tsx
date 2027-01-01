'use client';

import { useState } from 'react';
import { trackToolUse } from '@/lib/analytics';
import {
  choseiCityFromCombined,
  DATA_NENDO,
  defaultEnrollYear,
  defaultLeaveYear,
  estimateChoseiCity,
  estimateFromNenshu,
  GRADE_OPTIONS,
  halfLabel,
  hantei,
  KUBUN_LABELS,
  santeiKijungaku,
  SCHOOL_LABELS,
  SCHOOL_YEARS,
  SETTI_LABELS,
  type Asset,
  type Child,
  type School,
  type Setti,
} from '@/lib/shugaku-shien';

const fmtYen = (yen: number) => `${yen.toLocaleString('ja-JP')}円`;
const num = (s: string) => {
  const v = Number(s);
  return Number.isFinite(v) && v > 0 ? v : 0;
};

type ChoseiMode = 'city' | 'combined' | 'none';

interface Person {
  kazeiHyojun: string;
  chosei: string;
  choseiGaku: string;
  choseiMode: ChoseiMode;
  seirei: boolean;
  hikazei: boolean;
  /** 「欄が無い」ときの概算に使う扶養 */
  spouse: boolean;
  fuyoGeneral: string;
  fuyoSpecific: string;
}

const emptyPerson = (): Person => ({
  kazeiHyojun: '',
  chosei: '',
  choseiGaku: '',
  choseiMode: 'city',
  seirei: false,
  hikazei: false,
  spouse: false,
  fuyoGeneral: '0',
  fuyoSpecific: '1',
});

interface ChildRow {
  label: string;
  grade: number;
  leaveYear: string;
}

/** 1人分の支給額算定基準額と、結果に出す注記 */
function personAmount(p: Person): { amount: number; note: string | null } {
  const kazeiHyojun = num(p.kazeiHyojun);
  let chosei = num(p.chosei);
  let note: string | null = null;
  if (p.choseiMode === 'combined') {
    chosei = choseiCityFromCombined(chosei, p.seirei);
    note = `調整控除額は合計の欄から市町村民税の分（× ${p.seirei ? '4/5' : '3/5'}）＝${fmtYen(chosei)}に割り戻しました`;
  } else if (p.choseiMode === 'none') {
    chosei = estimateChoseiCity({
      kazeiHyojun,
      seireiShitei: p.seirei,
      spouse: p.spouse,
      fuyoGeneral: num(p.fuyoGeneral),
      fuyoSpecific: num(p.fuyoSpecific),
    });
    note = `調整控除額は概算（${fmtYen(chosei)}）です`;
  }
  const amount = santeiKijungaku({
    kazeiHyojun,
    chosei,
    choseiGaku: num(p.choseiGaku),
    seireiShitei: p.seirei,
    hikazei: p.hikazei,
  });
  return { amount, note };
}

function PersonFields({
  idx,
  p,
  onChange,
}: {
  idx: number;
  p: Person;
  onChange: (next: Person) => void;
}) {
  const set = (patch: Partial<Person>) => onChange({ ...p, ...patch });
  const id = (k: string) => `p${idx}-${k}`;
  return (
    <>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400, marginBottom: 10 }}>
        <input
          type="checkbox"
          checked={p.hikazei}
          onChange={(e) => set({ hikazei: e.target.checked })}
          style={{ width: 'auto' }}
        />
        <span>市町村民税の所得割が非課税（「所得割額」が 0 円）</span>
      </label>
      {!p.hikazei && (
        <>
          <div className="field-row">
            <div className="field">
              <label htmlFor={id('kazei')}>課税標準額（円）</label>
              <input
                id={id('kazei')}
                type="number"
                inputMode="numeric"
                min={0}
                step={1000}
                value={p.kazeiHyojun}
                placeholder="例：2500000"
                onChange={(e) => set({ kazeiHyojun: e.target.value })}
                onBlur={() => trackToolUse('shugaku-shien', 'input-kazei-hyojun')}
              />
            </div>
            {p.choseiMode !== 'none' && (
              <div className="field">
                <label htmlFor={id('chosei')}>
                  {p.choseiMode === 'combined' ? '調整控除額（市県民税の合計の欄）（円）' : '市町村民税の調整控除額（円）'}
                </label>
                <input
                  id={id('chosei')}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={100}
                  value={p.chosei}
                  placeholder="例：1500"
                  onChange={(e) => set({ chosei: e.target.value })}
                  onBlur={() => trackToolUse('shugaku-shien', 'input-chosei')}
                />
              </div>
            )}
            <div className="field">
              <label htmlFor={id('choseigaku')}>調整額（あれば・円）</label>
              <input
                id={id('choseigaku')}
                type="number"
                inputMode="numeric"
                min={0}
                step={100}
                value={p.choseiGaku}
                onChange={(e) => set({ choseiGaku: e.target.value })}
              />
            </div>
          </div>
          <div className="field">
            <span className="field-label">調整控除額の欄</span>
            <div className="field-row">
              {(
                [
                  ['city', '市町村民税の分がある'],
                  ['combined', '合計の欄しか無い'],
                  ['none', '欄が無い'],
                ] as const
              ).map(([m, label]) => (
                <label key={m} style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}>
                  <input
                    type="radio"
                    name={id('chosei-mode')}
                    checked={p.choseiMode === m}
                    onChange={() => set({ choseiMode: m })}
                    style={{ width: 'auto' }}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <p className="hint">
              入れるのは<strong>市町村民税（市区町村民税）の分だけ</strong>です。
              <strong>道府県民税（都民税）の分は入れないでください</strong>（足すと基準額が小さく出て、実際より有利な区分に見えます）。
              「市県民税」などの合計で1欄しか無いときは「合計の欄しか無い」を選ぶと、市町村民税の分に割り戻します。
            </p>
          </div>
          {p.choseiMode === 'none' && (
            <div className="field">
              <span className="field-label">調整控除額の概算に使う扶養</span>
              <div className="field-row">
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}>
                  <input
                    type="checkbox"
                    checked={p.spouse}
                    onChange={(e) => set({ spouse: e.target.checked })}
                    style={{ width: 'auto' }}
                  />
                  <span>配偶者控除あり</span>
                </label>
                <label>
                  19〜22歳の扶養（人）
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={10}
                    value={p.fuyoSpecific}
                    onChange={(e) => set({ fuyoSpecific: e.target.value })}
                  />
                </label>
                <label>
                  16〜18歳・23歳以上の扶養（人）
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={10}
                    value={p.fuyoGeneral}
                    onChange={(e) => set({ fuyoGeneral: e.target.value })}
                  />
                </label>
              </div>
            </div>
          )}
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}>
            <input
              type="checkbox"
              checked={p.seirei}
              onChange={(e) => set({ seirei: e.target.checked })}
              style={{ width: 'auto' }}
            />
            <span>政令指定都市に住んでいる（その年の1月1日時点）</span>
          </label>
        </>
      )}
    </>
  );
}

/** 欄名だけを並べた模式図（特定の自治体の様式は写さない） */
function FormDiagram() {
  const row = (label: string, mark: 'yes' | 'no' | 'plain') => (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        padding: '4px 8px',
        borderBottom: '1px solid var(--border)',
        background: mark === 'yes' ? 'var(--accent-soft)' : undefined,
        fontWeight: mark === 'yes' ? 700 : 400,
      }}
    >
      <span>{label}</span>
      <span>{mark === 'yes' ? '← 入れる' : mark === 'no' ? '入れない' : '［◯円］'}</span>
    </div>
  );
  return (
    <div
      aria-label="課税証明書・住民税決定通知書の欄名の模式図"
      style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', fontSize: 'var(--fs-xs)', margin: '8px 0' }}
    >
      {row('総所得金額等', 'plain')}
      {row('所得控除額合計', 'plain')}
      {row('課税標準額（課税総所得金額等）', 'yes')}
      {row('調整控除額　市町村民税', 'yes')}
      {row('調整控除額　道府県民税（都民税）', 'no')}
      {row('税額控除額（住宅ローン・寄附金）', 'no')}
      {row('所得割額', 'plain')}
    </div>
  );
}

export default function Calculator() {
  const [persons, setPersons] = useState<Person[]>([emptyPerson(), emptyPerson()]);
  const [student, setStudent] = useState<Person>({ ...emptyPerson(), hikazei: true });
  const [school, setSchool] = useState<School>('daigaku');
  const [setti, setSetti] = useState<Setti>('shiritsu');
  const [jitaku, setJitaku] = useState(true);
  const [seiho, setSeiho] = useState(false);
  const [rikoNo, setRikoNo] = useState(false);
  const [asset, setAsset] = useState<Asset>('under5000man');
  const [enrollYear, setEnrollYear] = useState(() => String(defaultEnrollYear(new Date())));
  const [tashiSimple, setTashiSimple] = useState(false);
  const [children, setChildren] = useState<ChildRow[]>([]);
  // 年収の近道
  const [salary, setSalary] = useState('');
  const [nenshuNote, setNenshuNote] = useState<string | null>(null);

  const ey = Math.floor(num(enrollYear)) || defaultEnrollYear(new Date());
  const years = SCHOOL_YEARS[school];

  const p1 = personAmount(persons[0]);
  const p2 = personAmount(persons[1]);
  const ps = personAmount(student);
  const entered = persons[0].hikazei || num(persons[0].kazeiHyojun) > 0;
  const total = p1.amount + p2.amount + ps.amount;
  const notes = [p1.note && `生計維持者1：${p1.note}`, p2.note && `生計維持者2：${p2.note}`].filter(Boolean) as string[];

  const childList: Child[] = children
    .map((c) => ({ label: c.label, leaveYear: Math.floor(num(c.leaveYear)) }))
    .filter((c) => c.leaveYear > 0);
  const useChildren = childList.length > 0;

  const r = hantei({
    total,
    school,
    setti,
    jitaku,
    seiho,
    rikoNo,
    asset,
    enrollYear: ey,
    tashi: useChildren ? childList : tashiSimple,
  });

  const updatePerson = (i: number, next: Person) => setPersons((ps) => ps.map((p, j) => (j === i ? next : p)));

  const addChild = () => {
    const n = children.length;
    const grade = n === 0 ? 13 : n === 1 ? 16 : 10;
    const label = n === 0 ? '本人' : `子${n + 1}`;
    setChildren([...children, { label, grade, leaveYear: String(defaultLeaveYear(grade, ey)) }]);
    trackToolUse('shugaku-shien', 'add-child');
  };

  const applyNenshu = () => {
    const e = estimateFromNenshu({
      salary: num(salary) * 10_000,
      seireiShitei: persons[0].seirei,
      spouse: true,
      fuyoGeneral: 0,
      fuyoSpecific: 1,
    });
    updatePerson(0, {
      ...persons[0],
      hikazei: e.hikazei,
      kazeiHyojun: String(e.kazeiHyojun),
      chosei: String(e.chosei),
      choseiMode: 'city',
    });
    setNenshuNote(e.note);
    trackToolUse('shugaku-shien', 'estimate-nenshu');
  };

  const firstKubunLabel =
    r.first.kubun === 'k4' ? `第IV区分（${r.first.k4Type === 'tashi' ? '多子世帯' : '私立理工農系'}）` : KUBUN_LABELS[r.first.kubun];

  return (
    <div className="card">
      <h2 style={{ marginTop: 0, fontSize: 'var(--fs-md)' }}>生計維持者1（父母のどちらか）</h2>
      <FormDiagram />
      <PersonFields
        idx={0}
        p={persons[0]}
        onChange={(p) => {
          updatePerson(0, p);
          setNenshuNote(null);
        }}
      />

      <details style={{ marginTop: 12 }}>
        <summary>数字が手元に無い：年収から目安を出す</summary>
        <div className="field" style={{ marginTop: 8 }}>
          <label htmlFor="salary">生計維持者1の給与収入（万円・額面）</label>
          <div className="field-row">
            <input
              id="salary"
              type="number"
              inputMode="numeric"
              min={0}
              step={10}
              value={salary}
              placeholder="例：600"
              onChange={(e) => setSalary(e.target.value)}
            />
            <button type="button" onClick={applyNenshu}>
              課税標準額を概算して入れる
            </button>
          </div>
          <p className="hint">
            配偶者控除あり・19〜22歳の子1人（進学する本人）として、住民税計算機と同じ式で概算します。
          </p>
        </div>
      </details>

      <details style={{ marginTop: 12 }}>
        <summary>生計維持者2（共働き・収入のある父母のもう一方）</summary>
        <div style={{ marginTop: 8 }}>
          <PersonFields idx={1} p={persons[1]} onChange={(p) => updatePerson(1, p)} />
        </div>
      </details>

      <details style={{ marginTop: 12 }}>
        <summary>学生本人に収入がある（アルバイトで住民税がかかっている）</summary>
        <div style={{ marginTop: 8 }}>
          <PersonFields idx={2} p={student} onChange={setStudent} />
        </div>
      </details>

      <h2 style={{ fontSize: 'var(--fs-md)' }}>進学先</h2>
      <div className="field-row">
        <div className="field">
          <label htmlFor="school">学校</label>
          <select
            id="school"
            value={school}
            onChange={(e) => {
              setSchool(e.target.value as School);
              trackToolUse('shugaku-shien', 'select-school');
            }}
          >
            {(Object.keys(SCHOOL_LABELS) as School[]).map((s) => (
              <option key={s} value={s}>
                {SCHOOL_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="setti">設置者</label>
          <select id="setti" value={setti} onChange={(e) => setSetti(e.target.value as Setti)}>
            {(Object.keys(SETTI_LABELS) as Setti[]).map((s) => (
              <option key={s} value={s}>
                {SETTI_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="jitaku">通学</label>
          <select id="jitaku" value={jitaku ? 'jitaku' : 'jitakugai'} onChange={(e) => setJitaku(e.target.value === 'jitaku')}>
            <option value="jitaku">自宅から通う</option>
            <option value="jitakugai">自宅外（ひとり暮らし・寮）</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="enroll">入学年度</label>
          <input
            id="enroll"
            type="number"
            inputMode="numeric"
            min={2020}
            max={2100}
            value={enrollYear}
            onChange={(e) => setEnrollYear(e.target.value)}
          />
        </div>
      </div>
      <div className="field">
        {setti === 'shiritsu' && (
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}>
            <input type="checkbox" checked={rikoNo} onChange={(e) => setRikoNo(e.target.checked)} style={{ width: 'auto' }} />
            <span>理学・工学・農学系の学部・学科（私立理工農系）</span>
          </label>
        )}
        {jitaku && school !== 'kosen' && (
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}>
            <input type="checkbox" checked={seiho} onChange={(e) => setSeiho(e.target.checked)} style={{ width: 'auto' }} />
            <span>生活保護世帯と同居している・児童養護施設等から通学する</span>
          </label>
        )}
      </div>
      <div className="field">
        <label htmlFor="asset">資産（学生本人＋生計維持者の預貯金・有価証券などの合計。不動産は含めない）</label>
        <select id="asset" value={asset} onChange={(e) => setAsset(e.target.value as Asset)}>
          <option value="under5000man">5,000万円未満</option>
          <option value="under3oku">5,000万円以上 3億円未満</option>
          <option value="over">3億円以上</option>
        </select>
      </div>

      <details style={{ marginTop: 12 }}>
        <summary>多子世帯（生計維持者が扶養する子が3人以上）</summary>
        <div style={{ marginTop: 8 }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}>
            <input
              type="checkbox"
              checked={tashiSimple}
              disabled={useChildren}
              onChange={(e) => {
                setTashiSimple(e.target.checked);
                trackToolUse('shugaku-shien', 'toggle-tashi');
              }}
              style={{ width: 'auto' }}
            />
            <span>いま扶養している子が3人以上（在学中ずっと変わらない）</span>
          </label>
          <p className="hint">
            上の子が就職などで扶養を外れる予定があるときは、下に子どもを並べてください。半期ごとに判定します。
            「扶養を外れる年」は<strong>その年の12月31日にはもう扶養でない最初の年</strong>（就職した年の年末にはもう扶養ではない、が目安）。
            既定は4年制大学を3月に卒業して4月に就職する年です。
          </p>
          {children.map((c, i) => (
            <div className="field-row" key={i} style={{ marginBottom: 8 }}>
              <label>
                名前
                <input
                  value={c.label}
                  onChange={(e) => setChildren(children.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                />
              </label>
              <label>
                {ey}年度の学年
                <select
                  value={c.grade}
                  onChange={(e) => {
                    const grade = Number(e.target.value);
                    setChildren(
                      children.map((x, j) => (j === i ? { ...x, grade, leaveYear: String(defaultLeaveYear(grade, ey)) } : x)),
                    );
                  }}
                >
                  {GRADE_OPTIONS.map((g) => (
                    <option key={g.value} value={g.value}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                扶養を外れる年
                <input
                  type="number"
                  inputMode="numeric"
                  value={c.leaveYear}
                  onChange={(e) => setChildren(children.map((x, j) => (j === i ? { ...x, leaveYear: e.target.value } : x)))}
                />
              </label>
              <button type="button" onClick={() => setChildren(children.filter((_, j) => j !== i))}>
                削除
              </button>
            </div>
          ))}
          <button type="button" onClick={addChild}>
            子どもを足す（本人も含めて）
          </button>
          <p className="hint">
            住民税の情報にまだ載っていない新生児などは、申告で扶養する子に足せる場合があります（学校の窓口で確認してください）。
          </p>
        </div>
      </details>

      {entered ? (
        <>
          <div className="panel" aria-live="polite">
            <div className="metric">
              <span className="value" style={{ fontSize: 'var(--fs-lg)' }}>
                {firstKubunLabel}
              </span>
              <span className="label">（支給額算定基準額の合計 {fmtYen(total)}）</span>
            </div>
            <p className="hint" style={{ marginTop: 4 }}>
              判定は目安です。採用は日本学生支援機構と学校が決めます。
            </p>
            {nenshuNote && (
              <p className="hint" style={{ fontWeight: 700 }}>
                年収からの{nenshuNote}。
              </p>
            )}
            {notes.map((n) => (
              <p className="hint" key={n}>
                {n}。
              </p>
            ))}
            {r.margin && r.margin.yen > 0 && (
              <p className="hint">
                あと {fmtYen(r.margin.yen)} で{KUBUN_LABELS[r.margin.next]}
                {r.margin.next === 'k4' ? '（多子世帯・私立理工農系でなければ対象外）' : ''}。
              </p>
            )}
            {r.assetOver && (
              <p className="hint">資産が5,000万円以上のため、多子世帯の減免（3億円未満）のほかは対象外です。</p>
            )}
          </div>

          <div className="panel quiet">
            <dl className="kv">
              <div>
                <dt>授業料の減免（年額・上限）</dt>
                <dd>{fmtYen(r.genmen.jugyo)}</dd>
              </div>
              <div>
                <dt>入学金の減免（上限）</dt>
                <dd>{fmtYen(r.genmen.nyugaku)}</dd>
              </div>
              <div>
                <dt>給付型奨学金（月額）</dt>
                <dd>{fmtYen(r.kyufuMonthly)}</dd>
              </div>
              <div>
                <dt>給付型奨学金（年額）</dt>
                <dd>{fmtYen(r.kyufuMonthly * 12)}</dd>
              </div>
              <div>
                <dt>{years}年間の合計</dt>
                <dd>{fmtYen(r.total.sum)}</dd>
              </div>
            </dl>
            <p className="hint" style={{ marginTop: 8 }}>
              内訳：授業料 {fmtYen(r.total.jugyo)} ＋ 入学金 {fmtYen(r.total.nyugaku)} ＋ 給付 {fmtYen(r.total.kyufu)}。
              減免は上限額で、学校の授業料がこれより安ければ授業料の額までです。
              {r.first.kubun === 'k4' && r.first.k4Type === 'rikoNo' &&
                ' 私立理工農系の第IV区分は授業料のうち文系との差額だけが減免の対象で（表示は上限の目安）、入学金と給付型奨学金はありません。'}
            </p>
          </div>

          {(useChildren || tashiSimple) && (
            <div className="panel quiet">
              <p style={{ margin: '0 0 8px', fontWeight: 700 }}>多子世帯の半期ごとの判定</p>
              {r.lost && (
                <p className="hint" style={{ color: 'var(--danger-fg)', fontWeight: 700 }}>
                  {r.lost.infoYear}年12月31日の扶養＝{r.lost.fuyoCount}人 → {halfLabel(r.lost)}から多子世帯の対象外
                  （上の子が扶養を外れた年：{r.lost.infoYear}年／反映される月：{r.lost.half === 'second' ? `${r.lost.schoolYear}年10月` : `${r.lost.schoolYear}年4月`}）
                </p>
              )}
              <div style={{ overflowX: 'auto' }}>
                <table>
                  <thead>
                    <tr>
                      <th>学年・半期</th>
                      <th>使う12/31</th>
                      <th>多子</th>
                      <th>区分</th>
                      <th>授業料減免</th>
                      <th>給付</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.halves.map((h) => (
                      <tr
                        key={`${h.schoolYear}-${h.half}`}
                        style={!h.tashi ? { background: 'var(--danger-soft)' } : undefined}
                      >
                        <td style={{ textAlign: 'left' }}>
                          {h.grade}年 {h.half === 'first' ? '4〜9月' : '10〜3月'}
                          <br />
                          <span className="hint">{halfLabel(h)}</span>
                        </td>
                        <td>
                          {h.infoYear}年（{h.fuyoCount}人）
                        </td>
                        <td>{h.tashi ? '○' : '×'}</td>
                        <td>{h.kubun === 'k4' ? '第IV区分' : KUBUN_LABELS[h.kubun].replace('（授業料・入学金の減免のみ）', '')}</td>
                        <td>{fmtYen(h.jugyo)}</td>
                        <td>{fmtYen(h.kyufu)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="hint">
                多子世帯かどうかは12月31日時点の扶養で決まり、その翌年の10月から1年間効きます（4〜9月は前々年、10〜3月は前年の12/31）。
                上の子が4月に就職しても、その年度にすぐ外れるわけではありません。
              </p>
            </div>
          )}

          <div className="panel quiet">
            <p style={{ margin: '0 0 6px', fontWeight: 700 }}>次にすること</p>
            <ul style={{ margin: 0, paddingLeft: '1.2em' }}>
              <li>
                申込み：高校3年の春・秋に高校で<strong>予約採用</strong>、入学後の4月に大学等で<strong>在学採用</strong>（日本学生支援機構の給付奨学金）。
                授業料・入学金の減免は入学した学校に申し込みます
              </li>
              <li>成績・出席の学業要件、在留資格、学校が対象機関かどうかは、このツールでは判定していません</li>
            </ul>
          </div>
        </>
      ) : (
        <p className="hint" style={{ marginTop: 16 }}>
          生計維持者1の「課税標準額」を入れる（または「所得割が非課税」にチェックする）と、区分と金額が出ます。
        </p>
      )}

      <p className="hint" style={{ marginTop: 12 }}>
        数字は{DATA_NENDO}の日本学生支援機構・文部科学省の公表値です。
      </p>
    </div>
  );
}
