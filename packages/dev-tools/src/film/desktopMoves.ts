/** デスクトップ（desktop.ts）のマウスとキーの動きを、xdotool の引数にする。 */
export type Place = { x: number; y: number };

/** `from` から `to` まで、出だしと止まり際をゆっくりにして動かす xdotool の引数 */
export function slide(from: Place, to: Place): string[] {
  const steps = 24;
  return Array.from({ length: steps }, (_, index) => {
    const part = (index + 1) / steps;
    const eased = part * part * (3 - 2 * part);
    const at = (start: number, end: number): string =>
      String(Math.round(start + (end - start) * eased));
    return ['mousemove', at(from.x, to.x), at(from.y, to.y), 'sleep', '0.016'];
  }).flat();
}

/** 日本語の字は、打つたびにキーへ割り当て直す。すぐに次へ移るか終わると、字が落ちる */
export const typing = (text: string): string[] =>
  Array.from(new Intl.Segmenter().segment(text), ({ segment }) => [
    'type',
    '--args',
    '1',
    segment,
    'sleep',
    '0.12',
  ]).flat();
