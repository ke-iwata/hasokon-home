import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  autoWidth,
  bitOp,
  bitsToFloat,
  byteOrder,
  columnBlocks,
  decomposeFloat,
  fitsWidth,
  foldRows,
  formatBinaryFraction,
  fourBases,
  fractionToBinary,
  fromTwosComplement,
  multiplicativeOrderOf2,
  negationSteps,
  numberBits,
  parseDecimal,
  parseInput,
  parseShiftAmount,
  powerOfTwoNote,
  rationalToDecimal,
  stepsDivide,
  stepsFraction,
  stepsHex,
  stepsWeights,
  toBase,
  toFloatBits,
  toTwosComplement,
  widthView,
  type IntegerInput,
} from '@/lib/shinsu';
import { tools } from '@/lib/registry';

// 仕様: docs/features/shinsu-henkan.md の「テスト」

function int(text: string, base: Parameters<typeof parseInput>[1] = 'auto'): IntegerInput {
  const r = parseInput(text, base);
  if (r.kind !== 'integer') throw new Error(`integer expected for ${text}: ${JSON.stringify(r, (_, v) => (typeof v === 'bigint' ? String(v) : v))}`);
  return r;
}

describe('基本の変換', () => {
  it('255 → 0xFF・0b1111_1111・0o377', () => {
    const v = int('255').value;
    expect(toBase(v, 16)).toBe('FF');
    expect(toBase(v, 2)).toBe('11111111');
    expect(toBase(v, 8)).toBe('377');
    expect(int('0xFF').value).toBe(255n);
    expect(int('0b1111_1111').value).toBe(255n);
    expect(int('0o377').value).toBe(255n);
  });

  it('区切り（4 ビット・1 バイト・3 桁）', () => {
    const b = fourBases(0x1fbn, true);
    expect(b[2]).toBe('0001 1111 1011');
    expect(b[16]).toBe('01 FB');
    expect(fourBases(1234567n, true)[10]).toBe('1,234,567');
    expect(fourBases(1234567n, false)[10]).toBe('1234567');
  });

  it('zz（36 進）→ 1295', () => {
    expect(int('zz', 36).value).toBe(1295n);
    expect(toBase(1295n, 36)).toBe('ZZ');
  });

  it('2^64−1 → 0xFFFFFFFFFFFFFFFF（BigInt で桁が落ちない）', () => {
    expect(toBase(int('18446744073709551615').value, 16)).toBe('FFFFFFFFFFFFFFFF');
    // 64 ビットを超えても落ちない
    expect(toBase(int('0x1' + '0'.repeat(40)).value, 2)).toBe('1' + '0'.repeat(160));
  });

  it('空白・_・, は区切りとして無視する', () => {
    expect(int('0xFF FF').value).toBe(0xffffn);
    expect(int('1,000').value).toBe(1000n);
  });

  it('2 のべき乗との位置', () => {
    expect(powerOfTwoNote(255n)).toBe('(2⁸−1) です');
    expect(powerOfTwoNote(256n)).toBe('2⁸ です');
    expect(powerOfTwoNote(200n)).toContain('2⁷（128）と 2⁸（256）の間');
  });

  it('負の数の表記は先頭に -', () => {
    expect(toBase(-5n, 2)).toBe('-101');
  });
});

describe('自動判定', () => {
  it('1010b → 2 進の 10', () => {
    const r = int('1010b');
    expect(r.value).toBe(10n);
    expect(r.base).toBe(2);
  });

  it('1Fb → 16 進の 0x1FB（警告つき）', () => {
    const r = int('1Fb');
    expect(r.value).toBe(0x1fbn);
    expect(r.base).toBe(16);
    expect(r.warnings.join()).toContain('0x');
  });

  it('1Fh・#1F は 16 進。# は色の書き方の印つき', () => {
    expect(int('1Fh').value).toBe(31n);
    const c = int('#1F');
    expect(c.value).toBe(31n);
    expect(c.colorLike).toBe(true);
  });

  it('-0x80 → −128・-0b101 → −5', () => {
    expect(int('-0x80').value).toBe(-128n);
    expect(int('-0b101').value).toBe(-5n);
  });

  it('017 は 10 進の 17 として読み、警告に「8 進のつもりなら 0o」を含む', () => {
    const r = int('017');
    expect(r.value).toBe(17n);
    expect(r.base).toBe(10);
    expect(r.warnings.join()).toContain('0o');
  });

  it('1010 は 10 進で、切り替えの候補に 2 進を含む', () => {
    const r = int('1010');
    expect(r.value).toBe(1010n);
    expect(r.base).toBe(10);
    expect(r.alternatives).toContain(2);
    expect(int('1010', 2).value).toBe(10n);
  });

  it('基数に 16 進を選ぶと、1E08 のような「数字E数字」も 16 進の数字として読む（#569 のレビュー）', () => {
    expect(int('1E08', 16).value).toBe(7688n);
    expect(int('2e5', 16).value).toBe(0x2e5n);
    expect(int('4328E3342224570', 16).value).toBe(0x4328e3342224570n);
    // 小数点を含むものは 16 進では受けない（小数は 10 進で、の案内）
    expect(parseInput('1.5', 16).kind).toBe('error');
  });

  it('自動で「数字E数字」を指数として読んだときは、16 進の可能性を添える', () => {
    const r = int('1E08');
    expect(r.value).toBe(100000000n);
    expect(r.warnings.join()).toContain('0x');
    // 符号つきの指数・小数点つきは指数表記とはっきりしているので添えない
    expect(int('1e+5').warnings).toEqual([]);
  });

  it('全角で打っても読める', () => {
    expect(int('０ｘＦＦ').value).toBe(255n);
  });

  it('読めないものは止める', () => {
    expect(parseInput('').kind).toBe('error');
    expect(parseInput('0b102').kind).toBe('error');
    expect(parseInput('xyz').kind).toBe('error');
    expect(parseInput('12', 2).kind).toBe('error');
    expect(parseInput('0.5', 16).kind).toBe('error');
  });

  it('小数・特別な値', () => {
    const f = parseInput('-12.375');
    expect(f.kind).toBe('fraction');
    if (f.kind === 'fraction') {
      expect(f.numerator).toBe(-99n);
      expect(f.denominator).toBe(8n);
    }
    expect(parseInput('NaN').kind).toBe('special');
    expect(parseInput('-Infinity')).toMatchObject({ kind: 'special', name: '-Infinity' });
    expect(int('-0').negativeZero).toBe(true);
    expect(int('12.0').value).toBe(12n);
  });

  it('parseDecimal は Number を通さず分数にする', () => {
    expect(parseDecimal('0.1')).toEqual({ numerator: 1n, denominator: 10n, negative: false });
    expect(parseDecimal('1.5e-3')).toEqual({ numerator: 3n, denominator: 2000n, negative: false });
    expect(parseDecimal('1e99999')).toBeNull();
  });
});

describe('ビット幅と2の補数', () => {
  it('8 ビットで −1・−128・127', () => {
    expect(toTwosComplement(-1n, 8)).toBe('11111111');
    expect(toTwosComplement(-128n, 8)).toBe('10000000');
    expect(toTwosComplement(127n, 8)).toBe('01111111');
  });

  it('−129 は 8 ビットの範囲外', () => {
    expect(toTwosComplement(-129n, 8)).toBeNull();
    expect(fitsWidth(-129n, 8)).toBe(false);
  });

  it('0xFF を符号つき 8 ビットで読むと −1', () => {
    expect(fromTwosComplement('11111111', 8)).toBe(-1n);
    const v = widthView(0xffn, 8);
    expect(v.fits).toBe(true);
    if (v.fits) {
      expect(v.unsigned).toBe(255n);
      expect(v.signed).toBe(-1n);
    }
  });

  it('−5 の途中式：0000 0101 → 反転 1111 1010 → ＋1 → 1111 1011', () => {
    expect(negationSteps(-5n, 8)).toEqual({ absolute: '00000101', inverted: '11111010', result: '11111011' });
    expect(negationSteps(5n, 8)).toBeNull();
  });

  it('範囲外は止めずに言い、入る幅を添える（−200 は 16 ビットなら 1111 1111 0011 1000）', () => {
    const v = widthView(-200n, 8);
    expect(v.fits).toBe(false);
    if (!v.fits) {
      expect(v.message).toBe('−200 は 8 ビットの符号つき（−128〜127）に入りません。');
      expect(v.suggestion).toEqual({ width: 16, bits: '1111111100111000' });
    }
  });

  it('自動の幅は入るいちばん小さい幅', () => {
    expect(autoWidth(255n)).toBe(8);
    expect(autoWidth(256n)).toBe(16);
    expect(autoWidth(-129n)).toBe(16);
    expect(autoWidth(2n ** 64n)).toBeNull();
  });

  it('バイト順', () => {
    expect(byteOrder(toTwosComplement(0x12345678n, 32)!)).toEqual({ big: ['12', '34', '56', '78'], little: ['78', '56', '34', '12'] });
  });
});

describe('ビット演算', () => {
  it('0b1100 AND 0b1010 = 0b1000・XOR = 0b0110', () => {
    expect(bitOp(0b1100n, 0b1010n, 'and', 8).unsigned).toBe(0b1000n);
    expect(bitOp(0b1100n, 0b1010n, 'xor', 8).unsigned).toBe(0b0110n);
    expect(bitOp(0b1100n, 0b1010n, 'or', 8).unsigned).toBe(0b1110n);
  });

  it('8 ビットで NOT 0 = 255', () => {
    const r = bitOp(0n, 0n, 'not', autoWidth(0n)!);
    expect(r.width).toBe(8);
    expect(r.unsigned).toBe(255n);
  });

  it('-8 >> 1 = -4（8 ビット）', () => {
    expect(bitOp(-8n, 1n, 'shr', 8).signed).toBe(-4n);
  });

  it('32 ビットで -8 >>> 28 = 15', () => {
    expect(bitOp(-8n, 28n, 'ushr', 32).unsigned).toBe(15n);
  });

  it('0x1FF AND 1 は自動で 16 ビット', () => {
    const w = autoWidth(0x1ffn, 1n)!;
    expect(w).toBe(16);
    expect(bitOp(0x1ffn, 1n, 'and', w).result).toBe('0000000000000001');
  });

  it('8 ビットで 9 ビット左シフトすると 0 と案内する', () => {
    const r = bitOp(0xffn, 9n, 'shl', 8);
    expect(r.unsigned).toBe(0n);
    expect(r.notes.join()).toContain('全部はみ出して 0');
  });

  it('左シフトではみ出たビットを返す', () => {
    const r = bitOp(0b11000001n, 2n, 'shl', 8);
    expect(r.result).toBe('00000100');
    expect(r.overflow).toEqual({ side: 'left', bits: '11' });
  });

  it('シフト量は 10 進の 0 以上の整数だけ', () => {
    expect(parseShiftAmount('9')).toEqual({ ok: true, value: 9 });
    expect(parseShiftAmount('0b11')).toMatchObject({ ok: false, message: 'シフト量は 10 進の数で入れてください（例：2）' });
    expect(parseShiftAmount('-1')).toMatchObject({ ok: false, message: 'シフト量に負は使えません' });
  });

  it('筆算の段は 16 ビットごと（64 ビットで 4 段、各段のビット位置つき）', () => {
    const blocks = columnBlocks(64, 16);
    expect(blocks.map((b) => [b.hi, b.lo])).toEqual([[63, 48], [47, 32], [31, 16], [15, 0]]);
    expect(columnBlocks(8, 16)).toEqual([{ hi: 7, lo: 0, start: 0, end: 8 }]);
  });
});

describe('小数の 2 進数', () => {
  it('0.5 → 0.1（有限）', () => {
    const f = fractionToBinary(1n, 2n);
    expect(f.finite).toBe(true);
    expect(`${f.integerBits}.${f.digits}`).toBe('0.1');
  });

  it('0.375 → 0.011', () => {
    expect(fractionToBinary(3n, 8n).digits).toBe('011');
  });

  it('0.1 → 循環節 0011（小数第2位から）', () => {
    const f = fractionToBinary(1n, 10n);
    expect(f.finite).toBe(false);
    expect(f.cycle).toBe('0011');
    expect(f.repeatStart).toBe(1);
    expect(formatBinaryFraction(f).text).toBe('0.0 0011 0011 …');
  });

  it('0.3 の循環節も 4 桁', () => {
    expect(fractionToBinary(3n, 10n).repeatLength).toBe(4);
  });

  it('0.001 の循環節は 100 桁。表示は 64 桁で、注記つき', () => {
    const f = fractionToBinary(1n, 1000n);
    expect(f.repeatLength).toBe(100);
    expect(f.digits.length).toBe(64);
    expect(f.truncated).toBe(true);
    expect(formatBinaryFraction(f).note).toContain('循環節は 100 桁');
    expect(formatBinaryFraction(f).note).toContain('先頭 64 桁');
  });

  it('位数の計算：5^b は 4・5^(b−1)、ほかは数えて求める', () => {
    expect(multiplicativeOrderOf2(5n)).toBe(4);
    expect(multiplicativeOrderOf2(125n)).toBe(100);
    expect(multiplicativeOrderOf2(7n)).toBe(3);
  });

  it('整数部つき（12.375 → 1100.011）', () => {
    const f = fractionToBinary(99n, 8n);
    expect(formatBinaryFraction(f, true).text).toBe('−1100.011');
  });
});

describe('IEEE 754', () => {
  it('0.1 単精度 → 0x3DCCCCCD・倍精度 → 0x3FB999999999999A', () => {
    expect(toFloatBits('0.1', 32)!.hex).toBe('3DCCCCCD');
    expect(toFloatBits('0.1', 64)!.hex).toBe('3FB999999999999A');
  });

  it('0.5 単精度 → 0x3F000000・-0 → 0x80000000', () => {
    expect(toFloatBits('0.5', 32)!.hex).toBe('3F000000');
    const z = toFloatBits('-0', 32)!;
    expect(z.hex).toBe('80000000');
    expect(z.name).toBe('−0');
  });

  it('0x7F800000 → Infinity', () => {
    const f = bitsToFloat('0x7F800000', 32)!;
    expect(f.kind).toBe('infinity');
    expect(f.jsValue).toBe(Infinity);
    expect(bitsToFloat('7FC00000', 32)!.kind).toBe('nan');
    expect(toFloatBits('NaN', 64)!.kind).toBe('nan');
    expect(toFloatBits('-Infinity', 32)!.hex).toBe('FF800000');
  });

  it('格納値（厳密）：単精度 0.1・倍精度 0.1', () => {
    expect(toFloatBits('0.1', 32)!.stored).toBe('0.100000001490116119384765625');
    expect(toFloatBits('0.1', 64)!.stored).toBe('0.1000000000000000055511151231257827021181583404541015625');
  });

  it('誤差は格納値 − 入力を分数で', () => {
    expect(toFloatBits('0.1', 32)!.error).toBe('0.000000001490116119384765625');
    const half = toFloatBits('0.5', 32)!;
    expect(half.exact).toBe(true);
    expect(half.error).toBe('0');
  });

  it('二重丸め：1.0000001788139343 の単精度は 0x3F800001（0x3F800002 にならない）', () => {
    expect(toFloatBits('1.0000001788139343', 32)!.hex).toBe('3F800001');
  });

  it('倍精度は Number(s) と一致する', () => {
    const samples = [
      '0.1', '0.2', '0.3', '1', '-12.375', '3.141592653589793', '1e308', '1.7976931348623157e308', '2e308',
      '5e-324', '2.5e-324', '1e-400', '2.2250738585072014e-308', '123456789012345678901234567890', '0.000001',
      '9007199254740993', '1.0000001788139343', '6.02214076e23',
    ];
    for (const s of samples) {
      const expected = numberBits(Number(s)).toString(16).toUpperCase().padStart(16, '0');
      expect(toFloatBits(s, 64)!.hex, s).toBe(expected);
    }
  });

  it('非正規化数は名前を添える', () => {
    const f = toFloatBits('1e-45', 32)!;
    expect(f.kind).toBe('subnormal');
    expect(f.hex).toBe('00000001');
    expect(f.stored).toMatch(/^0\.0{44}14012984643/);
  });

  it('単精度の範囲を超えると Infinity', () => {
    expect(toFloatBits('1e39', 32)!.kind).toBe('infinity');
  });

  it('16 進から戻す：0x3DCCCCCD は 0.1 に近い値', () => {
    const f = bitsToFloat('3DCC CCCD', 32)!;
    expect(f.stored).toBe('0.100000001490116119384765625');
    expect(f.sign).toBe(0);
    expect(f.exponentBits).toBe('01111011');
    expect(f.exponent).toBe(-4);
    expect(bitsToFloat('xyz', 32)).toBeNull();
    expect(bitsToFloat('123456789', 32)).toBeNull();
  });

  it('0.1 + 0.2 の倍精度の結果は 0.3 の格納値と違う', () => {
    const sum = decomposeFloat(numberBits(0.1 + 0.2), 64);
    expect(sum.hex).not.toBe(toFloatBits('0.3', 64)!.hex);
    expect(sum.stored.startsWith('0.3000000000000000444')).toBe(true);
  });

  it('rationalToDecimal は分母が 2・5 だけなら厳密、それ以外は打ち切り', () => {
    expect(rationalToDecimal(1n, 8n)).toBe('0.125');
    expect(rationalToDecimal(-3n, 4n)).toBe('-0.75');
    expect(rationalToDecimal(1n, 3n, 5)).toBe('0.33333…');
  });
});

describe('途中式', () => {
  it('2 で割った余りを下から読む', () => {
    const rows = stepsDivide(13n);
    expect(rows.map((r) => r.remainder)).toEqual([1, 0, 1, 1]);
    expect(rows.map((r) => r.remainder).reverse().join('')).toBe('1101');
  });

  it('重みをかけて足す', () => {
    const { rows, total } = stepsWeights(0b1010n);
    expect(rows.map((r) => r.term)).toEqual([8n, 0n, 2n, 0n]);
    expect(total).toBe(10n);
  });

  it('4 ビットずつ区切って読む', () => {
    expect(stepsHex(0x1fbn).map((r) => r.hex).join('')).toBe('1FB');
    expect(stepsHex(0x1fbn)[0].bits).toBe('0001');
  });

  it('小数：2 をかけて整数部を上から読む（循環を見つけたら止める）', () => {
    const s = stepsFraction(1n, 10n);
    expect(s.rows.map((r) => r.digit).join('')).toBe('00011');
    expect(s.rows[0]).toMatchObject({ value: '0.1', doubled: '0.2', digit: 0 });
    expect(s.rows[1].cycleStart).toBe(true);
    expect(s.repeated).toBe(true);
  });

  it('12 行を超える表は先頭 8 行と末尾 2 行だけ', () => {
    const rows = stepsDivide(0xffffn);
    expect(rows.length).toBe(16);
    const f = foldRows(rows);
    expect(f.head.length).toBe(8);
    expect(f.tail.length).toBe(2);
    expect(f.hidden.length).toBe(6);
    expect(foldRows([1, 2, 3]).hidden).toEqual([]);
  });
});

describe('registry とページ', () => {
  const entry = tools.find((t) => t.slug === 'shinsu-henkan');

  it('registry に計算・変換として入っていて、related は開発者向けの道具', () => {
    expect(entry).toBeDefined();
    expect(entry!.category).toBe('計算・変換');
    expect(entry!.related).toEqual(['subnet', 'color-code', 'base64', 'hash-keisan', 'unix-jikan']);
  });

  const page = readFileSync(fileURLToPath(new URL('../app/shinsu-henkan/page.tsx', import.meta.url)), 'utf8');
  const calc = readFileSync(fileURLToPath(new URL('../app/shinsu-henkan/Calculator.tsx', import.meta.url)), 'utf8');

  it('page の metadata に robots: robotsFor(shinsu-henkan)', () => {
    expect(page).toContain("robots: robotsFor('shinsu-henkan')");
  });

  it('共有 URL を作らない（入力値を URL に載せない）', () => {
    expect(calc).not.toMatch(/history\.(replaceState|pushState)|searchParams|location\.search/);
  });

  it('tool_use の action は仕様書の種類だけ（入力値を送らない）', () => {
    const allowed = new Set([
      'convert', 'select-width', 'bitop-and', 'bitop-or', 'bitop-xor', 'bitop-not', 'bitop-shl', 'bitop-shr', 'bitop-ushr',
      'float-32', 'float-64', 'copy', 'print',
    ]);
    const literals = [...calc.matchAll(/(?:track|trackToolUse\(SLUG,)\s*\(?\s*'([^']+)'/g)].map((m) => m[1]);
    const mapped = [...calc.matchAll(/'(bitop-[a-z]+|float-\d+)'/g)].map((m) => m[1]);
    expect(literals.length).toBeGreaterThan(0);
    for (const a of [...literals, ...mapped]) expect(allowed.has(a), a).toBe(true);
    expect(calc).not.toMatch(/trackToolUse\([^)]*`/);
  });

  it('過去問の転載・「公式」と誤認させる書き方をしない', () => {
    expect(page).not.toMatch(/過去問|公式サイト|対策講座/);
  });
});
