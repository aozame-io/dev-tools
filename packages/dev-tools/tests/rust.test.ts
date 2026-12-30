/**
 * src/rust.ts: Rust が無ければ何もせず、あれば全部のファイルとワークスペースを見る。
 * `rustup`・`rustfmt`・`cargo` は、呼ばれ方を書き残すだけの代役。Rust を入れなくても試せる。
 */
import { expect, test } from 'bun:test';
import { chmod, rm } from 'node:fs/promises';
import { delimiter, join, resolve } from 'node:path';

import { STRICT_LINTS } from '../src/index';
import { type Rust, rust as run } from '../src/rust';
import { project } from './project';

/** `files` のある git のリポジトリ（まだどれも add していない） */
async function repository(files: Readonly<Record<string, string>>): Promise<string> {
  const root = await project(files);
  await Bun.$`git init -q`.cwd(root);
  // cargo locate-project は、1 つのワークスペースの crate と同じく、一番上の Cargo.toml を答える
  const answer = `[ "$1" = locate-project ] && echo "${root}/Cargo.toml" && exit 0`;
  const stub = (name: string): string =>
    `#!/bin/sh\n${answer}\necho "\${CLIPPY_CONF_DIR:+CLIPPY_CONF_DIR=$CLIPPY_CONF_DIR }${name} $*" >> "${root}/.git/calls"\n[ "$FAILS" != "${name} $1" ]\n`;
  await Promise.all(
    ['rustup', 'rustfmt', 'cargo', 'pkg-config', 'ast-grep'].map(async (name) => {
      const path = join(root, '.git/stubs', name);
      await Bun.write(path, stub(name));
      await chmod(path, 0o755);
    }),
  );
  return root;
}

type Result = { code: number; calls: string[] };

async function rust(
  root: string,
  task: string,
  { fails = '', ci, config }: { fails?: string; ci?: string; config?: Rust } = {},
): Promise<Result> {
  const { CI: _ci, ...env } = process.env;
  const code = await run(root, task, config, {
    ...env,
    ...(ci === undefined ? {} : { CI: ci }),
    FAILS: fails,
    PATH: `${join(root, '.git/stubs')}${delimiter}${env['PATH'] ?? ''}`,
  });
  const log = Bun.file(join(root, '.git/calls'));
  const text = (await log.exists()) ? await log.text() : '';
  return { code, calls: text.split('\n').filter((line) => line !== '') };
}

const SHARED = resolve(import.meta.dir, '..');
const CRATES = {
  'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\n',
  'crates/a/Cargo.toml': '[package]\nname = "a"\n',
  'crates/a/src/lib.rs': '',
  'crates/a/src/unused.rs': '',
};

test.each(['fmt', 'fmt:check', 'lint', 'test'])(
  '%s は、Rust が無ければ何も呼ばない',
  async (task) => {
    const root = await repository({ 'src/a.ts': '' });
    expect(await rust(root, task)).toEqual({ code: 0, calls: [] });
  },
);

test('整形は、どの mod からも辿れないファイルも見る', async () => {
  const { code, calls } = await rust(await repository(CRATES), 'fmt:check');
  expect(code).toBe(0);
  expect(calls).toEqual([
    'rustup toolchain install',
    `rustfmt --check --config-path ${SHARED}/rustfmt.toml crates/a/src/lib.rs crates/a/src/unused.rs`,
  ]);
});

test.each(['rustfmt.toml', '.rustfmt.toml'])(
  '根に %s があれば、共通の設定を渡さない',
  async (own) => {
    const root = await repository({ ...CRATES, [own]: 'max_width = 80\n' });
    const { calls } = await rust(root, 'fmt');
    expect(calls.at(-1)).toBe('rustfmt crates/a/src/lib.rs crates/a/src/unused.rs');
  },
);

test('ワークスペースごとに 1 回、警告もエラーとして検査し、試験する', async () => {
  const root = await repository(CRATES);
  await rust(root, 'lint');
  const { calls } = await rust(root, 'test');
  const cargo = calls.filter((call) => call.startsWith('cargo '));
  expect(cargo).toHaveLength(2);
  expect(cargo[0]).toStartWith(`cargo clippy --manifest-path ${root}/Cargo.toml --workspace`);
  expect(cargo[0]).toContain('--all-targets -- --deny=warnings --deny=clippy::pedantic ');
  expect(cargo[1]).toBe(
    `cargo test --manifest-path ${root}/Cargo.toml --workspace --all-features --locked`,
  );
});

test.each([
  ['fmt:check', 'rustfmt --check'],
  ['lint', 'cargo clippy'],
  ['test', 'cargo test'],
])('%s は、道具が落ちれば落ちる', async (task, fails) => {
  const { code } = await rust(await repository(CRATES), task, { fails });
  expect(code).toBe(1);
});

test('Cargo.toml の無い所の .rs は、cargo が読まないので落とす', async () => {
  const root = await repository({ ...CRATES, 'Cargo.toml': '', 'tools/x.rs': '' });
  await rm(join(root, 'Cargo.toml'));
  const { code, calls } = await rust(root, 'lint');
  expect(code).toBe(1);
  expect(calls).toEqual([]);
});

test('設定の lints は、既定の決まりに足される', async () => {
  const { calls } = await rust(await repository(CRATES), 'lint', {
    config: { lints: ['clippy::unwrap_used'] },
  });
  expect(calls.at(-1)).toContain('--deny=warnings ');
  expect(calls.at(-1)).toEndWith(' --deny=clippy::unwrap_used');
});

test('strict は、厳しい決まりと共通の clippy.toml を足す。off に書いたものは外す', async () => {
  const lint = async (config: Rust): Promise<string> => {
    const { code, calls } = await rust(await repository(CRATES), 'lint', { config });
    expect(code).toBe(0);
    return calls.at(-1) ?? '';
  };
  const usual = await lint({ off: { 'clippy::exit': '理由' } });
  expect(usual).toStartWith('cargo clippy ');
  expect(usual).not.toContain('--deny=clippy::unwrap_used');
  const strict = await lint({ strict: true, off: { 'clippy::exit': '理由' }, lints: ['x'] });
  expect(strict).toStartWith(`CLIPPY_CONF_DIR=${SHARED}/rust cargo clippy `);
  expect(strict).toContain(' --deny=clippy::pedantic ');
  expect(strict).toContain(' --deny=clippy::unwrap_used ');
  expect(strict).not.toContain('--deny=clippy::exit');
  expect(strict).toEndWith(' --deny=x');
});

test.each(['clippy.toml', '.clippy.toml', 'crates/a/clippy.toml'])(
  '%s があれば、strict でも共通の clippy.toml を渡さない',
  async (own) => {
    const root = await repository({ ...CRATES, [own]: '' });
    const { calls } = await rust(root, 'lint', { config: { strict: true } });
    expect(calls.at(-1)).toStartWith('cargo clippy ');
  },
);

test('STRICT_LINTS をパッケージの入口から読める。重なりは無い', () => {
  expect(STRICT_LINTS).toContain('clippy::unwrap_used');
  expect(new Set(STRICT_LINTS).size).toBe(STRICT_LINTS.length);
});

test('fmtToolchain を書くと、その nightly と、nightly 用の設定で整形する', async () => {
  const config = { fmtToolchain: 'nightly-2026-11-20' };
  const { calls } = await rust(await repository(CRATES), 'fmt:check', { config });
  expect(calls).toEqual([
    'rustup toolchain install nightly-2026-11-20 --profile minimal --component rustfmt',
    `rustup run nightly-2026-11-20 rustfmt --check --config-path ${SHARED}/rust/rustfmt.toml crates/a/src/lib.rs crates/a/src/unused.rs`,
  ]);
  const moving = await rust(await repository(CRATES), 'fmt', {
    config: { fmtToolchain: 'nightly' },
  });
  expect(moving).toEqual({ code: 1, calls: [] });
});

test('style は、ルールの試験をしてから、全部のファイルを見る', async () => {
  const config = { off: { 'vec-new': '理由', 'unused-suppression': '理由' } };
  const { code, calls } = await rust(await repository(CRATES), 'style', { config });
  expect(code).toBe(0);
  expect(calls).toEqual([
    `ast-grep test -c ${SHARED}/rust/sgconfig.yml --skip-snapshot-tests`,
    `ast-grep scan -c ${SHARED}/rust/sgconfig.yml --error --off=vec-new --off=unused-suppression crates/a/src/lib.rs crates/a/src/unused.rs`,
  ]);
  const failed = await rust(await repository(CRATES), 'style', { fails: 'ast-grep scan' });
  expect(failed.code).toBe(1);
});

test('style は、ast-grep が無ければ落ちる', async () => {
  const root = await repository(CRATES);
  const git = Bun.which('git') ?? '';
  await Bun.$`mkdir -p .git/only && ln -s ${git} .git/only/git`.cwd(root);
  expect(await run(root, 'style', {}, { PATH: join(root, '.git/only') })).toBe(1);
});

test('files は、行数の上限と off を設定で変えられる', async () => {
  const root = await repository({ ...CRATES, 'crates/a/src/lib.rs': '//\n'.repeat(301) });
  expect(await rust(root, 'files')).toMatchObject({ code: 1 });
  expect(await rust(root, 'files', { config: { maxLines: 301 } })).toMatchObject({ code: 0 });
  const off = { 'long-file': '理由' };
  expect(await rust(root, 'files', { config: { off } })).toMatchObject({ code: 0 });
});

test.each([{ 'clippy::exti': '理由' }, { 'clippy::exit': ' ' }])(
  'off に、無い決まりか空の理由を書くと落ちる: %p',
  async (off) => {
    expect(await rust(await repository(CRATES), 'lint', { config: { off } })).toEqual({
      code: 1,
      calls: [],
    });
  },
);

const NEEDS: Rust = {
  needs: [{ manifests: ['Cargo.toml'], command: ['pkg-config', '--exists', 'x'], why: 'x が無い' }],
};
const cargo = ({ calls }: Result): string[] => calls.filter((call) => call.startsWith('cargo '));

test('要る道具が手元に無い crate は飛ばすが、CI では飛ばさない', async () => {
  const missing = { config: NEEDS, fails: 'pkg-config --exists' };
  const local = await rust(await repository(CRATES), 'lint', missing);
  expect(local.code).toBe(0);
  expect(cargo(local)).toEqual([]);
  expect(
    cargo(await rust(await repository(CRATES), 'lint', { ...missing, ci: 'true' })),
  ).toHaveLength(1);
  // 整形は、道具が無くてもできる
  const { calls } = await rust(await repository(CRATES), 'fmt', missing);
  expect(calls.at(-1)).toStartWith('rustfmt ');
});

test('道具があるか、ほかの crate や OS の話なら、ふつうに検査する', async () => {
  const [need] = NEEDS.needs ?? [];
  if (need === undefined) throw new Error('unreachable');
  const checked = async (config: Rust, fails = ''): Promise<number> =>
    cargo(await rust(await repository(CRATES), 'lint', { config, fails })).length;
  expect(await checked(NEEDS)).toBe(1);
  const fails = 'pkg-config --exists';
  expect(await checked({ needs: [{ ...need, manifests: ['other/Cargo.toml'] }] }, fails)).toBe(1);
  expect(await checked({ needs: [{ ...need, platform: 'plan9' }] }, fails)).toBe(1);
  // コマンドそのものが入っていないのも、無いうち
  expect(await checked({ needs: [{ ...need, command: ['no-such-command'] }] })).toBe(0);
});

test('知らない仕事は、使い方を出して 2 で終わる', async () => {
  expect(await rust(await repository(CRATES), 'build')).toEqual({ code: 2, calls: [] });
});
