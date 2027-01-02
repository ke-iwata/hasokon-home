/**
 * フリーセルの場札の帯（1枚ぶんの重なりの見えている高さ）を、表示領域の高さから決める。
 * 仕様は docs/features/freecell-hikui-gamen.md の「3. 場札の帯を、表示領域の高さに合わせて詰める」。
 *
 * 受け入れ基準は「最も深い列の一番下の札の数字とマーク（札の上端から 24px）までが最初の画面に見える」。
 * 式：場札の上端 + 帯 × (枚数 - 1) + 24 ≤ 表示領域の高さ
 */

/** いまの帯（札の幅に対する -106% の重なりで、広い画面のときの値）。これより広げない */
export const FAN_MAX = 28;
/** これより詰めると札の左上の数字とマーク（約 16px）が読みにくい。収まらなくてもここで止める */
export const FAN_MIN = 18;
/** 一番下の札で見えていてほしい高さ（札の上端から数字とマークまで） */
export const INDEX_VISIBLE = 24;

/**
 * @param viewportHeight 表示領域の高さ（px）
 * @param tableauTop 場札の上端のページ上の位置（px。スクロールに依らない）
 * @param depth 最も深い列の枚数
 */
export function fanPx(viewportHeight: number, tableauTop: number, depth: number): number {
  if (depth <= 1) return FAN_MAX;
  const fit = Math.floor((viewportHeight - INDEX_VISIBLE - tableauTop) / (depth - 1));
  if (!Number.isFinite(fit)) return FAN_MAX;
  return Math.min(FAN_MAX, Math.max(FAN_MIN, fit));
}

/**
 * 場札の index 枚目の負のマージン。共通の stackMargin()（-106%）より詰めるときだけ詰める。
 * 札は幅 100%・縦横比 5:7 なので、札の高さは幅の 140%。帯を fan px にするには -(140% - fan px)。
 * 幅の狭いスマホでは -106% のほうが詰まっている（帯が 28px より細い）ので、
 * min() でいまの見た目のまま残る
 */
export function freecellStackMarginTop(index: number, fan: number): string | undefined {
  if (index === 0) return undefined;
  return `min(-106%, calc(${fan}px - 140%))`;
}
