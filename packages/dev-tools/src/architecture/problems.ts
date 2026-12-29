/** 構成の決まりどうしで使う、破った所の形と、`known` との照らし合わせ */

/** 知らせる文の中で、直す場所として指す設定 */
export const CONFIG = 'dev-tools.config.ts の architecture';

export type Problem = { rule: string; message: string };

const matchers = new Map<string, Bun.Glob>();
export function matches(file: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => {
    let glob = matchers.get(pattern);
    if (glob === undefined) {
      glob = new Bun.Glob(pattern);
      matchers.set(pattern, glob);
    }
    return glob.match(file);
  });
}

/** `known` と照らす。新しく破った所と、もう破っていないのに残っている `known` を返す */
export function againstKnown(
  rule: string,
  why: string,
  found: readonly string[],
  known: readonly string[] = [],
): Problem[] {
  const allowed = new Set(known);
  const seen = new Set(found);
  return [
    ...[...seen]
      .filter((item) => !allowed.has(item))
      .map((item) => ({ rule, message: `${item}\n    ${why}` })),
    ...known
      .filter((item) => !seen.has(item))
      .map((item) => ({
        rule,
        message: `${item}\n    もう破っていない。${CONFIG} の known から消す`,
      })),
  ];
}
