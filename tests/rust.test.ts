/** npm に出す形に固めた @aozame/dev-tools の `dev-tools rust` を、本物の rustfmt・clippy・ast-grep で動かす */
import { afterAll, beforeAll, expect, test } from 'bun:test';

import { type App, appWith } from './app';

let app: App;
const tool = (...args: string[]): ReturnType<App['run']> =>
  app.run('bun', 'node_modules/@aozame/dev-tools/dist/cli.js', ...args);

beforeAll(async () => {
  app = await appWith('dev-tools');
});
afterAll(() => app.remove());

test('rust。固めたパッケージの中の設定で、本物の rustfmt と clippy が動く', async () => {
  await app.installRust();
  await app.write(
    'crate/Cargo.toml',
    '[package]\nname = "a"\nversion = "0.0.0"\nedition = "2024"\n',
  );
  // edition 2015 では async のブロックが読めない。共通の rustfmt.toml が渡っていれば通る
  await app.write('crate/src/lib.rs', 'pub fn a() {\n    drop(async { 1 });\n}\n');
  await app.run('cargo', 'generate-lockfile', '--manifest-path', 'crate/Cargo.toml');
  expect(await tool('rust', 'fmt:check')).toMatchObject({ code: 0 });
  expect(await tool('rust', 'lint')).toMatchObject({ code: 0 });
  // 桁が落ちる `as` は、clippy の既定では通る
  await app.write('crate/src/lib.rs', '#[must_use]\npub fn a(x: u64) -> u32 {\n  x as u32\n}\n');
  const format = await tool('rust', 'fmt:check');
  expect(format.code).toBe(1);
  expect(format.out).toContain('Diff in');
  const lint = await tool('rust', 'lint');
  expect(lint.code).not.toBe(0);
  expect(lint.out).toContain('may truncate the value');
}, 180_000);

test('rust。strict と fmtToolchain で、本物の道具が厳しい決まりを見つける', async () => {
  await app.installRust();
  await app.write(
    'dev-tools.config.ts',
    "export default { rust: { strict: true, fmtToolchain: 'nightly-2026-11-20' } };\n",
  );
  await app.write(
    'crate/Cargo.toml',
    '[package]\nname = "a"\nversion = "0.0.0"\nedition = "2024"\n',
  );
  await app.run('cargo', 'generate-lockfile', '--manifest-path', 'crate/Cargo.toml');
  // 試験の中の unwrap は、共通の clippy.toml が渡っているときだけ通る
  await app.write(
    'crate/src/lib.rs',
    '//! a\n\n#[cfg(test)]\nmod tests;\n\n/// a\n#[must_use]\npub fn a() -> u8 {\n    1\n}\n',
  );
  await app.write(
    'crate/src/tests.rs',
    '#[test]\nfn one() {\n    assert_eq!(u8::try_from(1_u16).unwrap(), super::a());\n}\n',
  );
  const checks = ['fmt:check', 'lint', 'style', 'files'];
  const passed = await Promise.all(checks.map((task) => tool('rust', task)));
  expect(passed.map(({ code, out }) => (code === 0 ? '' : out))).toEqual(['', '', '', '']);

  const wrong = `//! a
use std::io::Read;
use std::fs::File;
/// a
pub fn a(x: Option<u8>) {
    println!("{}", x.unwrap());
}
#[cfg(not(windows))]
mod tests { }
`;
  await app.write('crate/src/lib.rs', wrong + '//\n'.repeat(300));
  const [format, lint, style, files] = await Promise.all(checks.map((task) => tool('rust', task)));
  expect(format?.out).toContain('Diff in');
  expect(lint?.out).toContain('used `unwrap()` on an `Option` value');
  expect(lint?.out).toContain('use of `println!`');
  expect(style?.out).toContain('cfg-windows');
  expect(style?.out).toContain('inline-mod');
  expect(files?.out).toContain('（long-file）');
  expect([format, lint, style, files].map((one) => one?.code === 0)).not.toContain(true);
}, 180_000);
