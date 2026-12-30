/** src/rust/files.ts と rust/rules: 落ちる例と通る例 */
import { expect, test } from 'bun:test';
import { join } from 'node:path';

import { type FILE_RULES, fileProblems } from '../src/rust/files';

const found = (text: string): string[] =>
  fileProblems(text).map(({ rule, line }) => `${rule}:${line}`);

test.each<[(typeof FILE_RULES)[number], string, string[]]>([
  ['long-file', '//\n'.repeat(301), ['long-file:301']],
  ['derive-order', '#[derive(Debug, Clone)]\nstruct A;\n', ['derive-order:1']],
  [
    'derive-order',
    '//\n#[derive(\n    b::Debug,\n    a::Eq,\n    Clone,\n)]\n',
    ['derive-order:2'],
  ],
  ['long-comment', `//\n    /// ${'あ'.repeat(140)}\n`, ['long-comment:2']],
  ['blank-line', 'fn a() {\n}\nfn b() {}\n', ['blank-line:3']],
  ['blank-line', 'mod a;\nuse b::c;\n', ['blank-line:2']],
  ['blank-line', 'use a::b;\npub(crate) async fn c() {}\n', ['blank-line:2']],
  ['blank-line', 'use a::b;\n/// 説明\n#[must_use]\nfn c() {}\n', ['blank-line:4']],
])('%s: 落ちる例 %#', (_, text, expected) => {
  expect(found(text)).toEqual(expected);
});

test.each([
  '//\n'.repeat(300),
  '#[derive(Clone, z::Debug, a::Serialize)]\nstruct A;\n',
  `// ${'あ'.repeat(137)}\nconst A: &str = "${'あ'.repeat(200)}";\n`,
  'mod a;\nmod b;\n\nuse c::d;\n\n/// 説明\n#[must_use]\nfn e() {}\n\nimpl A {}\n',
])('通る例 %#', (text) => {
  expect(found(text)).toEqual([]);
});

test('ast-grep のルールには、1 つずつ試験がある（ast-grep test は、試験の無いルールを黙って通す）', async () => {
  const names = async (folder: string, end: string): Promise<string[]> => {
    const files = await Array.fromAsync(
      new Bun.Glob(`*${end}`).scan(join(import.meta.dir, '../rust', folder)),
    );
    return files.map((file) => file.slice(0, -end.length)).toSorted();
  };
  const rules = await names('rules', '.yml');
  expect(rules.length).toBeGreaterThan(0);
  expect(await names('tests', '-test.yml')).toEqual(rules);
});
