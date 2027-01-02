import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FAN_MAX, FAN_MIN, fanPx, freecellStackMarginTop, INDEX_VISIBLE } from '@/lib/freecell-layout';

// docs/features/freecell-hikui-gamen.md の「テスト」
describe('fanPx（場札の帯を表示領域の高さで詰める）', () => {
  it('1366×657・いまの配置（上端 485）・7枚 → 24', () => {
    expect(fanPx(657, 485, 7)).toBe(24);
    // 受け入れ基準の式を満たす
    expect(485 + 24 * 6 + INDEX_VISIBLE).toBeLessThanOrEqual(657);
  });

  it('1366×657・導入文の移動と1行化のあと（上端 386）・7枚 → 28（上限。詰めない）', () => {
    expect(fanPx(657, 386, 7)).toBe(28);
  });

  it('1280×593・上端 485・7枚 → 18（下限。14 を 18 に止める）', () => {
    expect(fanPx(593, 485, 7)).toBe(18);
  });

  it('1920×937・上端 485・7枚 → 28（いまと同じ）', () => {
    expect(fanPx(937, 485, 7)).toBe(28);
  });

  it('手を進めて13枚になった列 → 20', () => {
    expect(fanPx(657, 386, 13)).toBe(20);
  });

  it('枚数が1以下なら割り算をせず 28', () => {
    expect(fanPx(657, 386, 1)).toBe(FAN_MAX);
    expect(fanPx(657, 386, 0)).toBe(FAN_MAX);
    expect(fanPx(100, 900, 1)).toBe(FAN_MAX);
  });

  it('どんな入力でも 18〜28 に収まる', () => {
    for (const h of [300, 593, 657, 690, 730, 937, 2000]) {
      for (const top of [0, 200, 386, 485, 900]) {
        for (let d = 1; d <= 19; d++) {
          const f = fanPx(h, top, d);
          expect(f).toBeGreaterThanOrEqual(FAN_MIN);
          expect(f).toBeLessThanOrEqual(FAN_MAX);
          expect(Number.isInteger(f)).toBe(true);
        }
      }
    }
  });
});

describe('freecellStackMarginTop', () => {
  it('1枚目は重ねない', () => {
    expect(freecellStackMarginTop(0, 24)).toBeUndefined();
  });

  it('2枚目からは、共通の -106% より詰めるときだけ詰める（スマホの見た目は変わらない）', () => {
    expect(freecellStackMarginTop(1, 24)).toBe('min(-106%, calc(24px - 140%))');
    expect(freecellStackMarginTop(5, 18)).toBe('min(-106%, calc(18px - 140%))');
  });
});

describe('フリーセルの画面（低い画面の並び）', () => {
  const root = join(__dirname, '..');
  const game = readFileSync(join(root, 'app/freecell/Game.tsx'), 'utf8');
  const page = readFileSync(join(root, 'app/freecell/page.tsx'), 'utf8');
  const css = readFileSync(join(root, 'app/globals.css'), 'utf8');

  it('共通の stackMargin() を使わず、フリーセル専用の重なりを使う（クロンダイク・スパイダーは変えない）', () => {
    expect(game).not.toMatch(/[{,]\s*stackMargin\s*[,}]/);
    expect(game).not.toMatch(/style=\{stackMargin\(/);
    expect(game).toContain('freecellStackMargin(i, fan)');
  });

  it('導入文は1回だけ置き、.fc-page で盤と一緒に囲む（隠しテキストで2回置かない）', () => {
    expect(page.match(/className="lead"/g)).toHaveLength(1);
    const wrap = page.indexOf('className="fc-page"');
    expect(wrap).toBeGreaterThan(-1);
    expect(page.indexOf('className="lead"')).toBeGreaterThan(wrap);
    expect(page.indexOf('<Game />')).toBeGreaterThan(page.indexOf('className="lead"'));
  });

  it('低い画面だけ、導入文を order で盤の下へ回し、上の行を1行にまとめる', () => {
    const start = css.indexOf('@media (min-width: 900px) and (max-height: 800px)');
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf('\n}\n', start));
    expect(block).toMatch(/\.fc-page\s*\{[^}]*flex-direction:\s*column/);
    expect(block).toMatch(/\.fc-page > \.lead\s*\{[^}]*order:\s*1/);
    expect(block).toMatch(/\.fc-head\s*\{[^}]*display:\s*grid/);
    // 案内の行の高さ固定（3em）を上書きしない
    const hint = block.match(/\.fc-head > \.hint-row\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(hint).not.toMatch(/height/);
  });

  it('低い画面では案内の中のボタンを1行（1.5em）に収まるよう詰める（2行目で下が切れない）', () => {
    const start = css.indexOf('@media (min-width: 900px) and (max-height: 800px)');
    const block = css.slice(start, css.indexOf('\n}\n', start));
    const btn = block.match(/\.fc-head > \.hint-row \.fc-inline-btn\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(btn).toMatch(/padding:\s*0 /);
    const lh = Number(btn.match(/line-height:\s*([\d.]+)/)?.[1]);
    // 文字の高さ × line-height + 上下の枠線 1px×2 が、行の高さ 1.5em を超えない
    expect(lh).toBeLessThanOrEqual(1.3);
  });

  it('帯の測り直しはリサイズのときだけ（scroll では測らない）', () => {
    expect(game).toContain("addEventListener('resize'");
    expect(game).not.toContain("addEventListener('scroll'");
  });
});
