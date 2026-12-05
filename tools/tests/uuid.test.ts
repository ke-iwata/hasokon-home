import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DISPLAY,
  NAMESPACES,
  TIME_LEAK_NOTE,
  UlidGenerator,
  V7Generator,
  bytesToUlid,
  bytesToUuid,
  clampCount,
  copyText,
  formatJst,
  formatUtc,
  formatValue,
  generate,
  mysqlExpr,
  mysqlHex,
  parse,
  parseMany,
  ulidToBytes,
  uuidToBytes,
  v4CollisionProbability,
  versionLabel,
  type ParsedId,
  type RandomFill,
} from '@/lib/uuid';

// 仕様: docs/features/uuid-seisei.md の「確かめること」

/** 決まった値で埋める乱数 */
const fill =
  (v: number): RandomFill =>
  (b) => {
    b.fill(v);
  };

/** 再現できる擬似乱数（テスト専用。xorshift） */
function seeded(seed = 1): RandomFill {
  let s = seed >>> 0 || 1;
  return (b) => {
    for (let i = 0; i < b.length; i++) {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      b[i] = s & 0xff;
    }
  };
}

function ok(text: string): ParsedId {
  const r = parse(text);
  if (!r.ok) throw new Error(`parse failed: ${r.reason}`);
  return r;
}

const RFC_TIME = Date.UTC(2022, 1, 22, 19, 22, 22);

describe('RFC 9562 付録のテストベクタ', () => {
  it('v1：版・変種・時刻（2022-02-22 19:22:22 UTC）', () => {
    const p = ok('C232AB00-9414-11EC-B3C8-9F6BDECED846');
    expect(p.version).toBe(1);
    expect(p.variant).toBe('rfc');
    expect(p.timeMs).toBe(RFC_TIME);
    expect(p.timeSource).toBe('v1');
  });

  it('v3：DNS ＋ www.example.com', () => {
    const p = ok('5df41881-3aed-3515-88a7-2f4a814cf09e');
    expect(p.version).toBe(3);
    expect(p.timeMs).toBeNull();
    const g = generate('v3', 1, 0, fill(0), { namespace: NAMESPACES.dns, name: 'www.example.com' });
    expect(g.ok && g.values).toEqual(['5df41881-3aed-3515-88a7-2f4a814cf09e']);
  });

  it('v4', () => {
    const p = ok('919108f7-52d1-4320-9bac-f847db4148a8');
    expect(p.version).toBe(4);
    expect(p.timeMs).toBeNull();
    expect(p.notes).not.toContain(TIME_LEAK_NOTE);
  });

  it('v5：DNS ＋ www.example.com が既知の値になる', () => {
    const g = generate('v5', 10, 0, fill(0), { namespace: NAMESPACES.dns, name: 'www.example.com' });
    expect(g.ok && g.values).toEqual(['2ed6657d-e927-568b-95e1-2665a8aea6a2']);
    expect(ok('2ed6657d-e927-568b-95e1-2665a8aea6a2').version).toBe(5);
  });

  it('v6：v1 と同じ時刻', () => {
    const p = ok('1EC9414C-232A-6B00-B3C8-9F6BDECED846');
    expect(p.version).toBe(6);
    expect(p.timeMs).toBe(RFC_TIME);
  });

  it('v7：017F22E2-79B0-7CC3-98C4-DC0C0C07398F → 2022-02-23 04:22:22 JST', () => {
    const p = ok('017F22E2-79B0-7CC3-98C4-DC0C0C07398F');
    expect(p.version).toBe(7);
    expect(p.timeMs).toBe(RFC_TIME);
    expect(formatJst(p.timeMs as number)).toBe('2022-02-23 04:22:22.000');
    expect(formatUtc(p.timeMs as number)).toBe('2022-02-22 19:22:22.000');
    expect(p.notes).toContain(TIME_LEAK_NOTE);
  });

  it('v8：版だけ読み、時刻は出さない', () => {
    const p = ok('2489E9AD-2EE2-8E00-8EC9-32D5F69181C0');
    expect(p.version).toBe(8);
    expect(p.timeMs).toBeNull();
  });

  it('Nil・Max', () => {
    const nil = ok('00000000-0000-0000-0000-000000000000');
    expect(nil.special).toBe('nil');
    expect(nil.notes).toEqual([]);
    expect(versionLabel(nil)).toContain('Nil');
    const max = ok('FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF');
    expect(max.special).toBe('max');
    expect(max.notes).toEqual([]);
  });
});

describe('ULID', () => {
  it('仕様の例 01ARZ3NDEKTSV4RRFFQ69G5FAV の時刻', () => {
    const p = ok('01ARZ3NDEKTSV4RRFFQ69G5FAV');
    expect(p.format).toBe('ulid');
    // 先頭 10 文字 01ARZ3NDEK を Crockford Base32 で読んだミリ秒（2016-07-30T23:54:10.259Z）
    expect(p.timeMs).toBe(1469922850259);
    expect(formatUtc(p.timeMs as number)).toBe("2016-07-30 23:54:10.259");
    expect(p.notes).toContain(TIME_LEAK_NOTE);
  });

  it('小文字も読む', () => {
    expect(ok('01arz3ndektsv4rrffq69g5fav').ulid).toBe('01ARZ3NDEKTSV4RRFFQ69G5FAV');
  });

  it('ULID ⇔ UUID の往復で値が変わらない', () => {
    const rand = seeded(7);
    for (let i = 0; i < 200; i++) {
      const b = new Uint8Array(16);
      rand(b);
      const ulid = bytesToUlid(b);
      expect(ulid).toHaveLength(26);
      expect(bytesToUuid(ulidToBytes(ulid) as Uint8Array)).toBe(bytesToUuid(b));
      expect(ok(bytesToUuid(b)).ulid).toBe(ulid);
      expect(ok(ulid).uuid).toBe(bytesToUuid(b));
    }
  });

  it('v7 の UUID を ULID にしても時刻は同じ', () => {
    const v7 = ok('017F22E2-79B0-7CC3-98C4-DC0C0C07398F');
    expect(ok(v7.ulid).timeMs).toBe(RFC_TIME);
  });

  it('1 文字目が 8 以上は 128 ビットを超えるので理由つきで返す', () => {
    const r = parse('8ZZZZZZZZZZZZZZZZZZZZZZZZZ');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain('1 文字目');
  });

  it('乱数部を上端（全ビット 1）に固定して 2 個作ると、2 個目の時刻が +1ms になる', () => {
    const now = 1_700_000_000_000;
    const g = generate('ulid', 2, now, fill(0xff));
    expect(g.ok).toBe(true);
    if (!g.ok) return;
    const [a, b] = g.values.map((v) => ok(v));
    expect(a.timeMs).toBe(now);
    expect(b.timeMs).toBe(now + 1);
    expect(g.values[0] < g.values[1]).toBe(true);
  });

  it('同じミリ秒は乱数部 +1（単調増加）', () => {
    const gen = new UlidGenerator();
    const rand = seeded(3);
    const vals = Array.from({ length: 1000 }, () => bytesToUlid(gen.next(1000, rand)));
    for (let i = 1; i < vals.length; i++) expect(vals[i] > vals[i - 1]).toBe(true);
  });
});

describe('v7 の生成（RFC 9562 6.2 Method 1）', () => {
  const now = 1_764_806_400_000;

  function run(rand: RandomFill, n: number, clock: () => number = () => now): string[] {
    const gen = new V7Generator();
    return Array.from({ length: n }, () => bytesToUuid(gen.next(clock(), rand)));
  }

  function assertSortedUnique(vals: string[]) {
    expect(new Set(vals).size).toBe(vals.length);
    for (let i = 1; i < vals.length; i++) expect(vals[i] > vals[i - 1]).toBe(true);
    for (const v of vals) {
      const p = ok(v);
      expect(p.version).toBe(7);
      expect(p.variant).toBe('rfc');
    }
  }

  it('同じ now で 5,000 個作って全部が昇順・重複なし（乱数を固定）', () => {
    const vals = run(seeded(11), 5000);
    assertSortedUnique(vals);
    // カウンタのあふれで時刻が先に進む
    expect(ok(vals[vals.length - 1]).timeMs).toBeGreaterThan(now);
  });

  it('始点を最大値 2047 に固定しても昇順・重複なし', () => {
    // 0xff で埋めると 11 ビットの始点は 2047、rand_b も全部 1
    const vals = run(fill(0xff), 5000);
    assertSortedUnique(vals);
    // 2047〜4095 の 2,049 個で 1 ミリ秒を使い切り、次のミリ秒へ
    expect(ok(vals[2048]).timeMs).toBe(now);
    expect(ok(vals[2049]).timeMs).toBe(now + 1);
  });

  it('始点を 0 に固定しても昇順・重複なし', () => {
    assertSortedUnique(run(fill(0), 5000));
  });

  it('ミリ秒の最初の 1 個はカウンタの最上位ビットが必ず 0', () => {
    for (let seed = 1; seed < 200; seed++) {
      const gen = new V7Generator();
      const b = gen.next(now + seed, seeded(seed));
      expect(b[6] & 0x08).toBe(0);
    }
    const b = new V7Generator().next(now, fill(0xff));
    expect(b[6] & 0x0f).toBe(0x07);
  });

  it('時計が戻っても前回の時刻を使い続けて単調増加', () => {
    const times = [now, now + 5, now + 2, now + 1, now + 6];
    let i = 0;
    const vals = run(seeded(5), times.length, () => times[i++]);
    assertSortedUnique(vals);
    expect(ok(vals[2]).timeMs).toBe(now + 5);
  });

  it('先頭 48 ビットが now（ミリ秒）', () => {
    const g = generate('v7', 1, now, seeded(1));
    expect(g.ok && ok(g.values[0]).timeMs).toBe(now);
  });

  it('画面で作り手を使い回すと、ボタンを押し直しても単調増加', () => {
    const gens = { v7: new V7Generator(), ulid: new UlidGenerator() };
    const a = generate('v7', 3, now, seeded(1), { generators: gens });
    const b = generate('v7', 3, now, seeded(2), { generators: gens });
    if (!a.ok || !b.ok) throw new Error();
    assertSortedUnique([...a.values, ...b.values]);
  });
});

describe('v4 の生成', () => {
  it('版 4・変種 RFC', () => {
    const g = generate('v4', 100, 0, seeded(9));
    if (!g.ok) throw new Error();
    expect(g.values).toHaveLength(100);
    for (const v of g.values) {
      const p = ok(v);
      expect(p.version).toBe(4);
      expect(p.variant).toBe('rfc');
    }
  });

  it('個数は 1〜1,000 に収める', () => {
    expect(clampCount(0)).toBe(1);
    expect(clampCount(5000)).toBe(1000);
    expect(clampCount(Number.NaN)).toBe(1);
    const g = generate('v4', 5000, 0, seeded(1));
    expect(g.ok && g.values).toHaveLength(1000);
  });

  it('衝突確率の目安：10 億個で約 10⁻¹⁹', () => {
    const p = v4CollisionProbability(1e9);
    expect(p).toBeGreaterThan(5e-20);
    expect(p).toBeLessThan(2e-19);
  });
});

describe('v3・v5', () => {
  it('名前空間が UUID でなければ理由を返す', () => {
    const g = generate('v5', 1, 0, fill(0), { namespace: 'abc', name: 'x' });
    expect(g.ok).toBe(false);
  });

  it('日本語の名前は UTF-8 で扱い、同じ入力なら同じ値', () => {
    const a = generate('v5', 1, 0, fill(0), { namespace: NAMESPACES.url, name: 'https://hasokon.com/日本語' });
    const b = generate('v5', 1, 0, fill(1), { namespace: NAMESPACES.url, name: 'https://hasokon.com/日本語' });
    expect(a).toEqual(b);
  });
});

describe('MySQL 用の形（版で出し分ける）', () => {
  const V7 = '017f22e2-79b0-7cc3-98c4-dc0c0c07398f';
  const V1 = 'c232ab00-9414-11ec-b3c8-9f6bdeced846';

  it("v7 の X'…' はハイフンを除いただけの並び（入れ替えない）", () => {
    expect(mysqlHex(V7)).toBe(`X'${V7.replace(/-/g, '').toUpperCase()}'`);
  });

  it('v7 には swap_flag を付けない', () => {
    expect(mysqlExpr(V7)).toBe(`UUID_TO_BIN('${V7}')`);
    expect(mysqlExpr('919108f7-52d1-4320-9bac-f847db4148a8')).not.toContain(', 1');
  });

  it('v1 のときだけ UUID_TO_BIN(…, 1)', () => {
    expect(mysqlExpr(V1)).toBe(`UUID_TO_BIN('${V1}', 1)`);
    expect(copyText([V1, V7], 'mysql')).toBe(`UUID_TO_BIN('${V1}', 1),\nUUID_TO_BIN('${V7}')`);
  });

  it('解析の入れ替えた並びは v1 だけ（time-high・time-mid・time-low の順）', () => {
    expect(ok(V1).mysqlSwapped).toBe('11EC9414C232AB00B3C89F6BDECED846');
    expect(ok(V7).mysqlSwapped).toBeNull();
  });
});

describe('Base64', () => {
  it('base64url・パディングなしの 22 文字（+ / = を含まない）。標準は 24 文字', () => {
    const rand = seeded(42);
    for (let i = 0; i < 300; i++) {
      const b = new Uint8Array(16);
      rand(b);
      const p = ok(bytesToUuid(b));
      expect(p.base64url).toHaveLength(22);
      expect(p.base64url).not.toMatch(/[+/=]/);
      expect(p.base64).toHaveLength(24);
      expect(p.base64.endsWith('==')).toBe(true);
    }
  });

  it('Max の base64url', () => {
    expect(ok('ffffffff-ffff-ffff-ffff-ffffffffffff').base64url).toBe('_____________________w');
  });
});

describe('表記とコピーの形', () => {
  const vals = ['017f22e2-79b0-7cc3-98c4-dc0c0c07398f', '919108f7-52d1-4320-9bac-f847db4148a8'];

  it('大文字・ハイフンなし・{}・urn:uuid:', () => {
    const v = vals[0];
    expect(formatValue(v, { upper: true, hyphens: true, braces: false, urn: false })).toBe(v.toUpperCase());
    expect(formatValue(v, { upper: false, hyphens: false, braces: false, urn: false })).toBe(v.replace(/-/g, ''));
    expect(formatValue(v, { upper: false, hyphens: true, braces: true, urn: false })).toBe(`{${v}}`);
    expect(formatValue(v, { upper: false, hyphens: true, braces: false, urn: true })).toBe(`urn:uuid:${v}`);
  });

  it('1 行ずつ・JSON 配列・IN 句・VALUES・PostgreSQL', () => {
    expect(copyText(vals, 'lines')).toBe(vals.join('\n'));
    expect(JSON.parse(copyText(vals, 'json'))).toEqual(vals);
    expect(copyText(vals, 'sql-in')).toBe(`IN ('${vals[0]}', '${vals[1]}')`);
    expect(copyText(vals, 'sql-values')).toBe(`VALUES\n  ('${vals[0]}'),\n  ('${vals[1]}')`);
    expect(copyText(vals, 'pg')).toBe(`'${vals[0]}'::uuid,\n'${vals[1]}'::uuid`);
  });

  it('ULID は何も指定しなければ大文字（ULID 仕様の正規の形）。小文字は ulidLower のときだけ', () => {
    const g = generate('ulid', 3, 1_700_000_000_000, seeded(4));
    if (!g.ok) throw new Error();
    for (const v of g.values) expect(v).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    // UUID の「大文字」を外していても ULID は大文字のまま
    const lower = { ...DEFAULT_DISPLAY, upper: false };
    expect(copyText(g.values, 'lines', lower)).toBe(g.values.join('\n'));
    expect(JSON.parse(copyText(g.values, 'json'))).toEqual(g.values);
    expect(copyText(g.values, 'sql-in')).toBe(`IN (${g.values.map((v) => `'${v}'`).join(', ')})`);
    expect(copyText(g.values, 'lines', { ...DEFAULT_DISPLAY, ulidLower: true })).toBe(g.values.join('\n').toLowerCase());
  });

  it('urn:uuid: は {} もハイフンなしも受け付けず、RFC 9562 の形（ハイフンありの 36 文字）にする', () => {
    const v = '017f22e2-79b0-7cc3-98c4-dc0c0c07398f';
    const urnRe = /^urn:uuid:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
    for (const upper of [false, true]) {
      for (const hyphens of [false, true]) {
        for (const braces of [false, true]) {
          const out = formatValue(v, { upper, hyphens, braces, urn: true });
          expect(out).toMatch(urnRe);
          expect(out).not.toContain('{');
        }
      }
    }
    expect(formatValue(v, { upper: true, hyphens: false, braces: true, urn: true })).toBe(`urn:uuid:${v.toUpperCase()}`);
    // 解析に戻しても同じ値
    expect(ok(formatValue(v, { upper: false, hyphens: true, braces: true, urn: true })).uuid).toBe(v);
  });

  it("ULID は PostgreSQL では UUID に直し、MySQL では X'…'", () => {
    const ulid = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
    const uuid = bytesToUuid(ulidToBytes(ulid) as Uint8Array);
    expect(copyText([ulid], 'pg')).toBe(`'${uuid}'::uuid`);
    expect(copyText([ulid], 'mysql')).toBe(`X'${uuid.replace(/-/g, '').toUpperCase()}'`);
  });
});

describe('解析の入力の許し方と理由', () => {
  it('前後の空白・{}・urn:uuid:・大文字・ハイフンなしを許す', () => {
    const want = '017f22e2-79b0-7cc3-98c4-dc0c0c07398f';
    for (const t of [
      `  ${want.toUpperCase()}  `,
      `{${want}}`,
      `urn:uuid:${want}`,
      `URN:UUID:{${want}}`,
      want.replace(/-/g, ''),
    ]) {
      expect(ok(t).uuid).toBe(want);
    }
  });

  it('例外を投げずに位置つきの理由を返す', () => {
    const cases: [string, string][] = [
      ['017f22e2-79b0-7cc3-98c4-dc0c0c07398', '長さ'],
      ['017f22e2-79b0-7cc3-98c4-dc0c0c07398g', '36 文字目'],
      ['017f22e2_79b0-7cc3-98c4-dc0c0c07398f', '9 文字目'],
      ['01ARZ3NDEKTSV4RRFFQ69G5FAU', '26 文字目'],
      ['', '空'],
      ['hello', '長さ'],
    ];
    for (const [t, want] of cases) {
      const r = parse(t);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toContain(want);
    }
  });

  it('変種：NCS・Microsoft・予約', () => {
    expect(ok('00000000-0000-1000-0000-000000000001').variant).toBe('ncs');
    const ms = ok('00112233-4455-6677-c899-aabbccddeeff');
    expect(ms.variant).toBe('microsoft');
    expect(ms.version).toBeNull();
    expect(ms.guidSwapped).toBe('33221100-5544-7766-c899-aabbccddeeff');
    expect(ok('00000000-0000-1000-e000-000000000001').variant).toBe('reserved');
  });
});

describe('注意の出し分け', () => {
  it('v1 の MAC アドレス：multicast ビットで乱数か出し分ける', () => {
    const real = ok('c232ab00-9414-11ec-b3c8-9e6bdeced846');
    expect(real.node).toEqual({ value: '9e6bdeced846', random: false });
    expect(real.notes.some((n) => n.includes('MAC アドレスが入ることがあります'))).toBe(true);
    const rnd = ok('c232ab00-9414-11ec-b3c8-9f6bdeced846');
    expect(rnd.node?.random).toBe(true);
    expect(rnd.notes.some((n) => n.includes('乱数で埋めたもの'))).toBe(true);
  });

  it('時刻を持つ版だけ、未来・1990 年より前に注意を出す', () => {
    // v7 で時刻 0（1970 年）
    const old = ok('00000000-0000-7000-8000-000000000000');
    expect(old.notes.some((n) => n.includes('1990 年より前'))).toBe(true);
    // 未来（nowMs を渡したときだけ）
    const future = parse('017F22E2-79B0-7CC3-98C4-DC0C0C07398F', RFC_TIME - 86_400_000);
    expect(future.ok && future.notes.some((n) => n.includes('未来'))).toBe(true);
    expect(ok('017F22E2-79B0-7CC3-98C4-DC0C0C07398F').notes.some((n) => n.includes('未来'))).toBe(false);
    // v4・Nil・Max には出さない
    for (const t of ['919108f7-52d1-4320-9bac-f847db4148a8', '00000000-0000-0000-0000-000000000000', 'ffffffff-ffff-ffff-ffff-ffffffffffff']) {
      expect(ok(t).notes.some((n) => n.includes('時刻ではない'))).toBe(false);
    }
  });
});

describe('複数貼ったとき', () => {
  it('時刻の順と文字列の順が一致するか', () => {
    const g = generate('v7', 5, 1_700_000_000_000, seeded(1));
    if (!g.ok) throw new Error();
    const r = parseMany([...g.values].reverse().join('\n'));
    expect(r.items).toHaveLength(5);
    expect(r.sameOrder).toBe(true);

    // v1 は文字列の順が時刻の順にならない（time-low が先頭）
    const v1a = 'c232ab00-9414-11ec-b3c8-9f6bdeced846'; // 2022-02-22
    const v1b = '0000ab00-9414-11ec-b3c8-9f6bdeced846'; // time_low が小さい＝同じ日の少し前
    const v1c = 'ffffab00-9413-11ec-b3c8-9f6bdeced846'; // time_mid が小さい＝もっと前
    expect(parseMany([v1a, v1b, v1c].join('\n')).sameOrder).toBe(false);
  });

  it('時刻を持つ値が 1 つ以下なら比べない', () => {
    expect(parseMany('919108f7-52d1-4320-9bac-f847db4148a8\n2ed6657d-e927-568b-95e1-2665a8aea6a2').sameOrder).toBeNull();
  });

  it('重複した行を返す（空行は飛ばす）', () => {
    const v = '919108f7-52d1-4320-9bac-f847db4148a8';
    const r = parseMany(`${v}\n\n2ed6657d-e927-568b-95e1-2665a8aea6a2\n${v.toUpperCase()}\nxyz`);
    expect(r.items).toHaveLength(4);
    expect(r.duplicates).toEqual([0, 2]);
    expect(r.items[3].ok).toBe(false);
  });
});

describe('ソースの約束', () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const lib = readFileSync(`${root}lib/uuid.ts`, 'utf8');
  const ui = readFileSync(`${root}app/uuid/Calculator.tsx`, 'utf8');

  it('生成に Math.random を使っていない', () => {
    expect(lib).not.toMatch(/Math\.random/);
    expect(ui).not.toMatch(/Math\.random/);
    expect(ui).toMatch(/crypto\.getRandomValues/);
  });

  it('入力・結果を保存しない・URL に載せない', () => {
    expect(ui).not.toMatch(/localStorage|sessionStorage|indexedDB|history\.(push|replace)State|location\.(hash|search)\s*=/);
  });

  it('uuidToBytes は形が違えば null', () => {
    expect(uuidToBytes('xyz')).toBeNull();
  });
});
