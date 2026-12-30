/**
 * `dev-tools rust <fmt | fmt:check | lint | style | files | test>`: リポジトリの Rust を整形・検査・試験する。
 * Rust のファイルが無ければ何もせず、何も入れない。最初の `.rs` か `Cargo.toml` を置いた時点で全部が効く。
 */
import { dirname, join, relative, resolve } from 'node:path';

import { FILE_RULES, fileProblems } from './rust/files';
import { STRICT_LINTS } from './rust/lints';
import { type Env, type Need, lacks } from './rust/needs';

export type Rust = {
  /** 既定に足す clippy の決まり。既定のものは外せない */
  lints?: string[];
  /** `lint` に、共通の厳しい決まり（src/rust/lints.ts）と clippy.toml を足す */
  strict?: boolean;
  /** 厳しい決まり・`style`・`files` のうち、外すものとその理由 */
  off?: Record<string, string>;
  /** 整形に使う nightly（`nightly-2026-11-20` など）。書くと、nightly だけの決まりも効く */
  fmtToolchain?: string;
  /** `files` の、1 ファイルの行数の上限。書かなければ 300 */
  maxLines?: number;
  needs?: Need[];
};

/** このパッケージの根。`src/` で動かしても、固めた `dist/` で動かしても、1 つ上にある */
const PACKAGE = resolve(import.meta.dir, '..');
/** 選んで使う厳しい決まりのファイル（clippy.toml・nightly の rustfmt.toml・ast-grep のルール） */
const STRICT = join(PACKAGE, 'rust');

/**
 * clippy の既定のほかに落とすもの（パッケージの clippy.args。1 行に 1 つ）。各 Cargo.toml の `[lints]` ではなく
 * ここで渡すので、新しい crate が書き忘れることは無い。
 */
async function sharedLints(): Promise<string[]> {
  const text = await Bun.file(join(PACKAGE, 'clippy.args')).text();
  return text.split('\n').filter((line) => line !== '');
}

/** rustfmt に渡す設定。根に自分の設定を置いたリポジトリでは、それを rustfmt が読む */
async function formatConfig(root: string, isNightly: boolean): Promise<string[]> {
  const own = await Promise.all(
    ['rustfmt.toml', '.rustfmt.toml'].map((name) => Bun.file(join(root, name)).exists()),
  );
  return own.includes(true)
    ? []
    : ['--config-path', join(isNightly ? STRICT : PACKAGE, 'rustfmt.toml')];
}

/** 整形のコマンドの頭。nightly は整形だけに使い、組み立てと検査は rust-toolchain.toml の版でする */
async function formatter(
  run: (command: readonly string[]) => Promise<void>,
  toolchain: string | undefined,
): Promise<string[]> {
  if (toolchain === undefined) {
    await run(['rustup', 'toolchain', 'install']);
    return ['rustfmt'];
  }
  // 日付の無い nightly は、入れた日で中身が変わり、手元と CI で違う形になる
  if (!/^nightly-\d{4}-\d{2}-\d{2}$/u.test(toolchain))
    throw new StopError(`fmtToolchain は nightly-2026-11-20 のように日付まで書く: ${toolchain}`);
  const parts = ['--profile', 'minimal', '--component', 'rustfmt'];
  await run(['rustup', 'toolchain', 'install', toolchain, ...parts]);
  return ['rustup', 'run', toolchain, 'rustfmt'];
}

/** `off` に書いた名前。どの決まりでもない名前と、理由の無いものは落とす（外したつもりで、外れていない） */
async function turnedOff(off: Readonly<Record<string, string>>): Promise<Set<string>> {
  const rules = await Array.fromAsync(new Bun.Glob('*.yml').scan(join(STRICT, 'rules')));
  const known = new Set<string>([
    ...STRICT_LINTS,
    ...FILE_RULES,
    ...rules.map((file) => file.replace(/\.yml$/u, '')),
    // ast-grep が自分で足す。使う側だけのルールの ast-grep-ignore も「要らない」と言うので、外せるようにする
    'unused-suppression',
  ]);
  const unknown = Object.keys(off).filter((name) => !known.has(name));
  if (unknown.length > 0) throw new StopError(`off に無い決まりがあります: ${unknown.join(', ')}`);
  const silent = Object.keys(off).filter((name) => off[name]?.trim() === '');
  if (silent.length > 0) throw new StopError(`off に理由を書いてください: ${silent.join(', ')}`);
  return new Set(Object.keys(off));
}

/** `Cargo.lock` は、コミットしてあって最新であること（CI の bun.lock と同じ） */
const EVERYTHING = ['--workspace', '--all-features', '--locked'];

const TASKS = ['fmt', 'fmt:check', 'lint', 'style', 'files', 'test'];

/** 途中で止める。`code` は、落ちたコマンドの終了コード */
class StopError extends Error {
  override name = 'StopError';
  readonly code: number;
  constructor(message: string, code = 1) {
    super(message);
    this.code = code;
  }
}

/** リポジトリのファイル。git に足していないものも入り、.gitignore のものは入らない */
async function listed(root: string, patterns: readonly string[]): Promise<string[]> {
  const list = await Bun.$`git ls-files -z --cached --others --exclude-standard -- ${patterns}`
    .cwd(root)
    .text();
  // 消したがまだコミットしていないファイルも、一覧には残っている
  const files = list.split('\0').filter((file) => file !== '');
  const there = await Promise.all(files.map((file) => Bun.file(`${root}/${file}`).exists()));
  return files.filter((_, index) => there[index] === true);
}

/** 同じフォルダか、その中。Windows では区切りが違うので、文字のまま比べない */
const isWithin = (inner: string, outer: string): boolean =>
  !relative(outer, inner).startsWith('..');

/**
 * clippy に渡す環境。clippy は crate から上へ clippy.toml を探し、`CLIPPY_CONF_DIR` があるとそこしか見ないので、
 * リポジトリの clippy.toml が届くワークスペースには渡さない。
 */
async function clippyEnv(root: string, manifest: string): Promise<Env> {
  const own = await listed(
    root,
    ['clippy.toml', '.clippy.toml'].flatMap((name) => [name, `**/${name}`]),
  );
  const folder = dirname(manifest);
  const reached = own
    .map((file) => dirname(resolve(root, file)))
    .some((where) => isWithin(folder, where) || isWithin(where, folder));
  return reached ? {} : { CLIPPY_CONF_DIR: STRICT };
}

/** 書き方の決まり（rust/rules）。文の形だけを見るので、ほかの OS だけのコードも見る */
async function style(
  run: (command: readonly string[]) => Promise<void>,
  sources: readonly string[],
  off: ReadonlySet<string>,
  env: Env,
): Promise<void> {
  if (Bun.which('ast-grep', { PATH: env['PATH'] ?? '' }) === null)
    throw new StopError(
      'ast-grep が要ります（https://ast-grep.github.io）。mise.toml の [tools] に版を書いてください',
    );
  const config = ['-c', join(STRICT, 'sgconfig.yml')];
  // 使う側の ast-grep の版でも、ルールが見つけるはずのものを見つけるか
  await run(['ast-grep', 'test', ...config, '--skip-snapshot-tests']);
  const rules = [...off].map((name) => `--off=${name}`);
  await run(['ast-grep', 'scan', ...config, '--error', ...rules, ...sources]);
}

/** ファイルの決まり（rust/files.ts） */
async function shape(
  root: string,
  sources: readonly string[],
  off: ReadonlySet<string>,
  maxLines: number | undefined,
): Promise<void> {
  const found = await Promise.all(
    sources.map(async (file) =>
      fileProblems(await Bun.file(join(root, file)).text(), maxLines)
        .filter(({ rule }) => !off.has(rule))
        .map(({ rule, line, message }) => `${file}:${line} ${message}（${rule}）`),
    ),
  );
  const problems = found.flat();
  if (problems.length > 0) throw new StopError(`${problems.length} 件\n${problems.join('\n')}`);
}

/** フォルダか、その上のどこかに Cargo.toml がある */
function inCrate(folder: string, crates: ReadonlySet<string>): boolean {
  return crates.has(folder) || (folder !== '.' && inCrate(dirname(folder), crates));
}

async function check(root: string, task: string, config: Rust, env: Env): Promise<void> {
  const run = async (command: readonly string[], more: Env = {}): Promise<void> => {
    const code = await Bun.spawn([...command], {
      cwd: root,
      env: { ...env, ...more },
      stdio: ['ignore', 'inherit', 'inherit'],
    }).exited;
    if (code !== 0) throw new StopError('', code);
  };

  if (!TASKS.includes(task))
    throw new StopError(`使い方: dev-tools rust <${TASKS.join(' | ')}>`, 2);
  const off = await turnedOff(config.off ?? {});
  const files = await listed(root, ['*.rs', 'Cargo.toml', '**/Cargo.toml']);
  if (files.length === 0) return;

  const sources = files.filter((file) => file.endsWith('.rs'));
  const manifests = files.filter((file) => !file.endsWith('.rs'));
  const crates = new Set(manifests.map((manifest) => dirname(manifest)));
  // cargo が読まないファイルは、検査も試験も黙って抜ける
  const outside = sources.filter((file) => !inCrate(dirname(file), crates));
  if (outside.length > 0)
    throw new StopError(`Cargo.toml の無い所に .rs があります: ${outside.join(', ')}`);

  if (task === 'style') {
    if (sources.length > 0) await style(run, sources, off, env);
    return;
  }
  if (task === 'files') {
    await shape(root, sources, off, config.maxLines);
    return;
  }

  if (Bun.which('rustup', { PATH: env['PATH'] ?? '' }) === null)
    throw new StopError(
      'rustup が要ります（https://rustup.rs）。版と道具は rust-toolchain.toml から入ります',
    );

  if (task === 'fmt' || task === 'fmt:check') {
    // `cargo fmt` は mod で辿れるファイルしか見ないので、一覧を渡す
    const only = task === 'fmt:check' ? ['--check'] : [];
    const rustfmt = await formatter(run, config.fmtToolchain);
    const settings = await formatConfig(root, config.fmtToolchain !== undefined);
    if (sources.length > 0) await run([...rustfmt, ...only, ...settings, ...sources]);
    return;
  }
  await run(['rustup', 'toolchain', 'install']);

  /** ワークスペースごとに 1 つの Cargo.toml（crate がいくつあっても） */
  const roots = await Promise.all(
    manifests.map(async (manifest) => {
      const found =
        await Bun.$`cargo locate-project --workspace --message-format plain --manifest-path ${manifest}`
          .cwd(root)
          .env({ ...env })
          .text();
      return found.trim();
    }),
  );
  const isStrict = config.strict === true;
  const added = [
    ...(isStrict ? STRICT_LINTS.filter((name) => !off.has(name)) : []),
    ...(config.lints ?? []),
  ];
  const lints = [...(await sharedLints()), ...added.map((name) => `--deny=${name}`)];
  // oxlint-disable-next-line no-restricted-syntax -- 順に: cargo は 1 つで全部のコアを使う。落ちたら抜ける
  for (const manifest of [...new Set(roots)].toSorted()) {
    // oxlint-disable-next-line no-await-in-loop -- 一瞬で終わる
    const missing = await lacks(root, manifest, config.needs ?? [], env);
    if (missing !== undefined) {
      console.warn(`rust: ${missing}ので ${manifest} は CI に任せます`);
      continue;
    }
    const where = ['--manifest-path', manifest, ...EVERYTHING];
    const command =
      task === 'lint' ? ['clippy', ...where, '--all-targets', '--', ...lints] : ['test', ...where];
    // oxlint-disable-next-line no-await-in-loop -- 順に: cargo は 1 つで全部のコアを使う
    await run(['cargo', ...command], isStrict ? await clippyEnv(root, manifest) : {});
  }
}

/** 終了コードを返す */
export async function rust(
  root: string,
  task: string,
  config: Rust = {},
  env: Env = process.env,
): Promise<number> {
  try {
    await check(root, task, config, env);
    return 0;
  } catch (error) {
    if (!(error instanceof StopError)) throw error;
    if (error.message !== '') console.error(`rust: ${error.message}`);
    return error.code;
  }
}
