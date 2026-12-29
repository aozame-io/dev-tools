/** 共通の決まりのうち、ライセンス（src/conventions/packages.ts） */
import { expect, test } from 'bun:test';

import type { Exception } from '../src/conventions/types';
import { broken, GOOD, manifest } from './conventionsRepo';

test.each<[string, Record<string, string>, string[]]>([
  ['LICENSE が MIT でない', { LICENSE: 'Apache License' }, ['license LICENSE']],
  ['LICENSE が空', { LICENSE: '' }, ['license LICENSE']],
  [
    '根の license',
    { 'package.json': manifest({ private: true, license: undefined }) },
    ['license package.json'],
  ],
  [
    '出すパッケージに license が無く、出さないものが MIT でない',
    {
      'packages/a/package.json': '{}',
      'packages/b/package.json': '{ "private": true, "license": "ISC" }',
      'packages/c/package.json': '{ "private": true }',
    },
    ['license packages/a/package.json', 'license packages/b/package.json'],
  ],
  [
    'Cargo.toml',
    {
      'a/Cargo.toml': '[package]\nname = "a"\nlicense = "GPL-3.0"\n',
      'b/Cargo.toml': '[package]\nname = "b"\n',
      'c/Cargo.toml': '[package]\nname = "c"\npublish = false\n',
      'd/Cargo.toml': '[package]\nname = "d"\nlicense.workspace = true\n',
      'e/Cargo.toml': '[workspace]\nmembers = []\n',
      'f/Cargo.toml': '[workspace.package]\nlicense = "ISC"\n',
    },
    ['license a/Cargo.toml', 'license b/Cargo.toml', 'license f/Cargo.toml'],
  ],
])('license: %s', async (_what, files, expected) => {
  expect(await broken(files, { license: 'MIT' })).toEqual(expected);
  // 書かなければ見ない
  expect(await broken(files)).toEqual([]);
});

test('license: パッケージの LICENSE も見る', async () => {
  const mit = '{ "license": "MIT" }';
  const files = {
    'packages/a/package.json': mit,
    'packages/a/LICENSE': 'Apache License',
    // 固めるときに private を外して配るもの
    'packages/b/package.json': '{ "private": true, "license": "MIT" }',
    'packages/b/LICENSE.md': 'ISC License',
    'c/Cargo.toml': '[package]\nname = "c"\nlicense = "MIT"\n',
    'c/LICENSE': '',
    'd/Cargo.toml': '[package]\nname = "d"\nlicense.workspace = true\n',
    'd/LICENSE.txt': 'GPL',
    // ここから下は落ちない: 守っている、LICENSE が無い、中に含むほかのものの分、パッケージでない所
    'packages/ok/package.json': mit,
    'packages/ok/LICENSE': GOOD.LICENSE,
    'packages/none/package.json': mit,
    'packages/ok/LICENSE-UNICODE.txt': 'UNICODE LICENSE V3',
    'packages/ok/icons/LICENSE': 'Creative Commons',
  };
  expect(await broken(files, { license: 'MIT' })).toEqual([
    'license c/LICENSE',
    'license d/LICENSE.txt',
    'license packages/a/LICENSE',
    'license packages/b/LICENSE.md',
  ]);
  // LICENSE を置いたら配るつもりのもの。private でも package.json に license を書き、中身も MIT。
  // publish = false の crate は中身だけ見る
  const beside = {
    'a/package.json': '{ "private": true }',
    'a/LICENSE': GOOD.LICENSE,
    'b/package.json': '{ "private": true }',
    'b/LICENSE': 'ISC License',
    'c/Cargo.toml': '[package]\nname = "c"\npublish = false\n',
    'c/LICENSE': 'ISC License',
    'app/package.json': '{ "private": true }',
  };
  expect(await broken(beside, { license: 'MIT' })).toEqual([
    'license b/LICENSE',
    'license c/LICENSE',
    'license a/package.json',
    'license b/package.json',
  ]);
  // MIT でないと書いたパッケージは、package.json のほうだけを落とす（外すのも 1 か所で済む）
  const other = { 'x/package.json': '{ "license": "ISC" }', 'x/LICENSE': 'ISC License' };
  expect(await broken(other, { license: 'MIT' })).toEqual(['license x/package.json']);
});

test('license: 守っていれば通り、外した所と、書き間違いと、見ていないのに外した所', async () => {
  expect(await broken({}, { license: 'MIT' })).toEqual([]);
  const except: Exception[] = [{ rule: 'license', file: 'a/package.json', why: '見本' }];
  const files = { 'a/package.json': '{}' };
  expect(await broken(files, { license: 'MIT', except })).toEqual([]);
  await expect(broken(files, { except })).rejects.toThrow('conventions.license が無い');
  const wrong = { license: 'Apache-2.0' as 'MIT' };
  await expect(broken({}, wrong)).rejects.toThrow('書けるのは MIT だけ');
});
