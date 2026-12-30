/**
 * `dev-tools rust files`: clippy にも rustfmt にも ast-grep にも書けない、Rust のファイルの決まり。
 *
 * - `long-file`: 長さは、TypeScript の max-lines と同じ 300 行まで（空行も説明も数える。`maxLines` で変える）
 * - `derive-order`: `#[derive(…)]` は名前の順。足すときに迷わず、差分も重なりにくい
 * - `long-comment`: コメントは 1 行 140 文字まで（rustfmt の `wrap_comments` は、日本語の行を空白で切ってしまう）
 * - `blank-line`: 関数・型・`impl` の前と、頭の `mod` のまとまりの後は、1 行空ける（`impl` の中は rustfmt が空ける）
 */
export const FILE_RULES = ['long-file', 'derive-order', 'long-comment', 'blank-line'] as const;

type FileRule = (typeof FILE_RULES)[number];

export type FileProblem = { rule: FileRule; line: number; message: string };

const MAX_LINES = 300;
const MAX_COMMENT = 140;

/** `serde::Serialize` は `Serialize` として並べる */
const nameOf = (path: string): string => path.replace(/^.*::/u, '');

function unsortedDerives(text: string): FileProblem[] {
  return [...text.matchAll(/#\[derive\((?<list>[^)]*)\)\]/gu)].flatMap((found) => {
    const names = (found.groups?.['list'] ?? '')
      .split(',')
      .map((one) => nameOf(one.trim()))
      .filter((one) => one !== '');
    const sorted = names.toSorted();
    if (names.join(' ') === sorted.join(' ')) return [];
    const line = [...text.slice(0, found.index).matchAll(/\n/gu)].length + 1;
    return [{ rule: 'derive-order', line, message: `derive は名前の順: ${sorted.join(', ')}` }];
  });
}

const BIG =
  /^(?:pub(?:\([^)]*\))? )?(?:(?:const|async|unsafe|extern "[^"]*") )*(?:fn|struct|enum|union|trait|impl|macro_rules!)\b/u;
/** 説明（`///`）と属性（`#[…]`）は、下のものに付く */
const isAbove = (line: string): boolean => /^(?:\/\/\/|#\[|\)\]| {4})/u.test(line);

function missingBlanks(lines: readonly string[]): FileProblem[] {
  /** 説明と属性を飛ばした、すぐ上の行 */
  let above = '';
  return lines.flatMap((line, at) => {
    const before = lines[at - 1] ?? '';
    const isClose =
      (before === '}' && line !== '') ||
      (/^(?:pub )?mod \w+;$/u.test(before) && /^(?:pub )?use /u.test(line)) ||
      (BIG.test(line) && above.endsWith(';'));
    if (!isAbove(line)) above = line;
    return isClose ? [{ rule: 'blank-line', line: at + 1, message: '前を 1 行空ける' }] : [];
  });
}

/** 1 つのファイルの違反 */
export function fileProblems(text: string, maxLines = MAX_LINES): FileProblem[] {
  const lines = text.split('\n');
  const count = lines.length - 1;
  const long: FileProblem[] =
    count > maxLines
      ? [{ rule: 'long-file', line: count, message: `${count} 行ある。${maxLines} 行までに分ける` }]
      : [];
  const comments = lines.flatMap((line, at): FileProblem[] =>
    /^\s*\/\//u.test(line) && line.length > MAX_COMMENT
      ? [{ rule: 'long-comment', line: at + 1, message: `コメントは 1 行 ${MAX_COMMENT} 文字まで` }]
      : [],
  );
  return [...long, ...unsortedDerives(text), ...comments, ...missingBlanks(lines)];
}
