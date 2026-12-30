/**
 * ファイルを動かしたあとの、リポジトリ中の書き直し（`dev-tools move`）。
 *
 * 直すのは 2 種類。
 * - **相対の指定子と別名（`#internal/...` など。設定の `aliases`）**: import・`ownPath()`・`mock.module()`・Markdown のリンクなど、文字列で書いた
 *   行き先。動かしたファイルを指すものと、動かしたファイルの中に書いてあるものを、新しい場所から見た形に直す
 * - **根からのパス**（`src/views/list.ts`）: package.json の exports、knip や lint の設定、ワークフロー、コメントや
 *   ドキュメントに書いたもの。拡張子まで書いてあるものだけ直す
 *
 * `'./'` や `'..'` のように点だけの文字列は、URL の頭や文字の比較にも使う。import の行き先か、`import.meta` と組み合わせた
 * パスだと分かるときだけ直す。
 *
 * glob（`src/*\/index.ts`）と、組み立てて作るパスは直せない。動かしたあとの検査で見つける。
 */
import { posix } from 'node:path';

const { dirname, join, normalize, relative } = posix;

/** 指定子で省ける語尾。前のものから試す */
const SUFFIXES = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '/index.ts', '/index.tsx', '/index.js'];
const CODE = /\.(?:[cm]?[jt]sx?|svelte|vue|astro|mdx)$/u;
const MARKDOWN = /\.mdx?$/u;
/** Markdown のリンクと画像の行き先 */
const LINK = /\]\((?<spec>\.{0,2}\/?[^)\s#?]+)(?=[)#?\s])/gu;

export type Moves = Map<string, string>;
/** 語尾を省いたパスに合うファイルの語尾。無ければ undefined。`folder` なら、フォルダの index だけを見る */
type SuffixOf = (base: string, folder: boolean) => string | undefined;
/** 別名の頭 → 指しているフォルダ（`{ '#internal/': 'src/' }`） */
export type Aliases = Readonly<Record<string, string>>;

/** import 以外で書き直した行 */
export type Rewritten = { file: string; line: number; before: string; after: string };
type Context = {
  tracked: ReadonlySet<string>;
  moves: Moves;
  aliases: Aliases;
  suffixOf: SuffixOf;
};

/** 点だけの指定子（`.`・`../`・`../..`） */
const DOTS = /^\.{1,2}(?:\/\.{1,2})*\/?$/u;
/** フォルダを指すと分かる指定子（`..`・`./views/`） */
const FOLDER = /(?:^|\/)\.{0,2}$/u;
/** 文字列のすぐ前がこれなら、import の行き先 */
const MODULE =
  /(?:\b(?:from|import)|\b(?:import|require|require\.resolve|import\.meta\.resolve|mock\.module|(?:vi|jest)\.mock)\s*\()\s*$/u;
/** 文字列のすぐ前がこれなら、このファイルのフォルダから見たパス */
const FROM_HERE = /(?:\bimport\.meta\.dir(?:name)?|\b__dirname)\s*,\s*$/u;

type Use = 'module' | 'path' | 'url' | 'link' | 'other';

/** 見つけた文字列が、何に使われているか */
function useOf(text: string, match: RegExpExecArray): Use {
  if (match[0].startsWith(']')) return 'link';
  const before = text.slice(Math.max(0, match.index - 80), match.index);
  if (MODULE.test(before)) return 'module';
  if (FROM_HERE.test(before)) return 'path';
  const after = text.slice(match.index + match[0].length, match.index + match[0].length + 80);
  return /\bnew URL\(\s*$/u.test(before) && /^\s*,\s*import\.meta\.url\b/u.test(after)
    ? 'url'
    : 'other';
}

/** 引用符の中の、相対の指定子か別名 */
const literal = (aliases: Aliases): RegExp => {
  const heads = [String.raw`\.{1,2}\/`, ...Object.keys(aliases).map((head) => RegExp.escape(head))];
  return new RegExp(
    `(?<quote>['"\`])(?<spec>(?:${heads.join('|')})[^'"\`\\n$\\\\]*|\\.{1,2})\\k<quote>`,
    'gu',
  );
};
const aliasOf = (spec: string, aliases: Aliases): [string, string] | undefined =>
  Object.entries(aliases).find(([head]) => spec.startsWith(head));

/** `spec` が指していたファイル（動かす前の場所）と、省いていた語尾 */
function oldTarget(
  spec: string,
  from: string,
  { aliases, suffixOf }: Context,
): { file: string; suffix: string } | undefined {
  const alias = aliasOf(spec, aliases);
  const base =
    alias === undefined
      ? normalize(join(dirname(from), spec))
      : join(alias[1], spec.slice(alias[0].length));
  if (base.startsWith('..')) return undefined;
  const suffix = suffixOf(base, FOLDER.test(spec));
  return suffix === undefined ? undefined : { file: normalize(base + suffix), suffix };
}

/** `from` から見た `to`。いつも `.` で始める */
function relativeSpec(from: string, to: string): string {
  const rel = relative(dirname(from), to);
  if (rel === '') return '.';
  return /^\.\.(?:\/|$)/u.test(rel) ? rel : `./${rel}`;
}

/** `to` を、`from` から見た指定子で書く */
function specifier(
  spec: string,
  from: string,
  to: string,
  suffix: string,
  aliases: Aliases,
): string {
  // 根の index.ts も `/index.ts` で終わると見る
  const isShort = suffix !== '' && `/${to}`.endsWith(suffix);
  const short = isShort ? `/${to}`.slice(1, -suffix.length) : to;
  const alias = aliasOf(spec, aliases);
  if (alias !== undefined) {
    const [head, folder] = alias;
    return short.startsWith(folder) ? head + short.slice(folder.length) : spec;
  }
  if (!/^\.{1,2}(?:\/|$)/u.test(spec)) return relative(dirname(from), short);
  return relativeSpec(from, short) + (isShort && spec.endsWith('/') ? '/' : '');
}

/** 点だけで書いたフォルダを、動かしたファイルから見た形に直す。フォルダの中身がみな動いたら、行き先が決まらないので触らない */
function folderSpec(
  spec: string,
  use: Use,
  oldFile: string,
  { moves, tracked }: Context,
): string | undefined {
  const newFile = moves.get(oldFile);
  const folder = normalize(join(dirname(oldFile), spec, '.')).replace(/\/$/u, '');
  if (newFile === undefined || folder.startsWith('..')) return undefined;
  const stays = [...tracked].some(
    (file) => !moves.has(file) && (folder === '.' || file.startsWith(`${folder}/`)),
  );
  const next = relativeSpec(newFile, folder);
  if (!stays || next === relativeSpec(oldFile, folder)) return undefined;
  // URL は、最後の `/` が無いとフォルダと見なされない
  return spec.endsWith('/') || use === 'url' ? `${next}/` : next;
}

/** 新しい指定子。直さないなら undefined */
function nextSpec(spec: string, use: Use, oldFile: string, context: Context): string | undefined {
  const { moves, aliases } = context;
  if (DOTS.test(spec) && use !== 'module')
    return use === 'other' ? undefined : folderSpec(spec, use, oldFile, context);
  const newFile = moves.get(oldFile) ?? oldFile;
  const target = oldTarget(spec, oldFile, context);
  if (target === undefined) return undefined;
  const moved = moves.get(target.file);
  // 動かしていないファイルどうしは触らない。別名は、行き先が動いたときだけ変わる
  if (moved === undefined && (newFile === oldFile || aliasOf(spec, aliases) !== undefined))
    return undefined;
  return specifier(spec, newFile, moved ?? target.file, target.suffix, aliases);
}

function rewriteSpecs(
  text: string,
  pattern: RegExp,
  oldFile: string,
  context: Context,
  wanted: (use: Use) => boolean,
): string {
  let out = '';
  let end = 0;
  text.matchAll(pattern).forEach((match) => {
    const spec = match.groups?.['spec'] ?? '';
    const use = useOf(text, match);
    const next = wanted(use) ? nextSpec(spec, use, oldFile, context) : undefined;
    if (next === undefined) return;
    out += text.slice(end, match.index) + match[0].replace(spec, () => next);
    end = match.index + match[0].length;
  });
  return out + text.slice(end);
}

/** 根からのパス（`src/a.ts`）を、新しい場所に書き換える */
function rewritePaths(text: string, moves: Moves): string {
  let out = text;
  moves.forEach((to, from) => {
    if (!out.includes(from)) return;
    const escaped = from.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
    // `packages/ui/src/a.ts` の中の `src/a.ts` は別のファイル。`./src/a.ts` は根からのパス
    const path = new RegExp(
      String.raw`(?<![\w/.-]|[\w.-]\./)(?<dot>\./)?${escaped}(?![\w-])`,
      'gu',
    );
    out = out.replaceAll(path, (_whole: string, dot: string | undefined) => (dot ?? '') + to);
  });
  return out;
}

/** 2 つの中身で違う行。書き直しは行の数を変えない */
function linesBetween(file: string, text: string, imports: string, next: string): Rewritten[] {
  if (imports === next) return [];
  const before = text.split('\n');
  const onlyImports = imports.split('\n');
  return next
    .split('\n')
    .flatMap((after, at) =>
      after === onlyImports[at] ? [] : [{ file, line: at + 1, before: before[at] ?? '', after }],
    );
}

/**
 * 動かしたあとの中身。`files` は動かす前の場所 → 中身（文字で読めるファイルだけ）、`tracked` は git が持つ全ファイル。
 * `onDisk` は、git が無視しているもの（`vendor/` など）も含めて、そのファイルが今あるか。動かしたファイルからの import を直すのに要る。
 * `changed` は、中身が変わったファイルだけ（動かす前の場所 → 新しい中身）。`others` は、import 以外で書き直した行。
 */
export function rewriteAll(
  files: Map<string, string>,
  tracked: Set<string>,
  moves: Moves,
  aliases: Aliases = {},
  onDisk: (file: string) => boolean = () => false,
): { changed: Map<string, string>; others: Rewritten[] } {
  // git が持つものを先に見る。同じ名前で作り出したファイル（ビルドの結果など）を、元のファイルと取り違えない
  const suffixOf: SuffixOf = (base, folder) => {
    const suffixes = folder ? SUFFIXES.filter((one) => one.startsWith('/')) : SUFFIXES;
    return (
      suffixes.find((one) => tracked.has(normalize(base + one))) ??
      suffixes.find((one) => onDisk(normalize(base + one)))
    );
  };
  const context: Context = { tracked, moves, aliases, suffixOf };
  const pattern = literal(aliases);
  const changed = new Map<string, string>();
  const others: Rewritten[] = [];
  files.forEach((text, file) => {
    const code = (wanted: (use: Use) => boolean): string =>
      CODE.test(file) ? rewriteSpecs(text, pattern, file, context, wanted) : text;
    let next = code(() => true);
    if (MARKDOWN.test(file)) next = rewriteSpecs(next, LINK, file, context, () => true);
    next = rewritePaths(next, moves);
    if (next === text) return;
    changed.set(file, next);
    others.push(
      ...linesBetween(
        file,
        text,
        code((use) => use === 'module'),
        next,
      ),
    );
  });
  return { changed, others };
}

/** フォルダごと動かす指定を、ファイルごとの指定に広げる */
export function expandMoves(pairs: [string, string][], tracked: Set<string>): Moves {
  const moves: Moves = new Map();
  pairs.forEach(([from, to]) => {
    const source = normalize(from).replace(/\/$/u, '');
    const target = normalize(to).replace(/\/$/u, '');
    if (tracked.has(source)) {
      moves.set(source, target);
      return;
    }
    const inside = [...tracked].filter((file) => file.startsWith(`${source}/`));
    if (inside.length === 0)
      throw new Error(`${from}: git が持っているファイルでもフォルダでもない`);
    inside.forEach((file) => {
      moves.set(file, target + file.slice(source.length));
    });
  });
  moves.forEach((to, from) => {
    if (tracked.has(to) && !moves.has(to))
      throw new Error(`${from} → ${to}: 行き先にもうファイルがある`);
  });
  return moves;
}
