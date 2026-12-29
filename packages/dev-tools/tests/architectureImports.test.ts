/** import してよい相手の決まり（src/architecture/imports.ts） */
import { expect, test } from 'bun:test';

import { browserProblems, forbiddenProblems, onlyProblems } from '../src/architecture/imports';
import { found, project } from './architectureProject';

test('browser: ブラウザーのコードから、いくつ挟んでも Node や Bun を使うファイルに届かない', async () => {
  const graph = await project({
    'src/client/main.ts': "import '../shared';",
    'src/shared.ts': "import './disk'; import './bunny';",
    'src/disk.ts': "import { readFile } from 'node:fs/promises'; export { readFile };",
    'src/bunny.ts': 'export const text = Bun.file("a").text();',
    'src/dev/server.ts': "import 'node:http'; import './disk';",
  });
  const roots = ['src/client/**'];
  expect(found(browserProblems(graph, { roots, known: [] })).toSorted()).toEqual([
    'src/bunny.ts <- src/shared.ts <- src/client/main.ts',
    'src/disk.ts <- src/shared.ts <- src/client/main.ts',
  ]);
  const known = ['src/disk.ts <- src/shared.ts <- src/client/main.ts', 'src/gone.ts <- src/a.ts'];
  expect(found(browserProblems(graph, { roots, known }))).toEqual([
    'src/bunny.ts <- src/shared.ts <- src/client/main.ts',
    'src/gone.ts <- src/a.ts',
  ]);
});

test('forbidden: フォルダの向き、サーバー側だけ、入口からなら通す', async () => {
  const graph = await project({
    'src/client/preview/p.ts': "import '../manager/m'; import '../shared';",
    'src/client/manager/m.ts': 'export {};',
    'src/client/shared.ts': 'export {};',
    'src/build.ts': "import 'node:fs'; import './client/shared';",
    'src/pure.ts': "import './client/shared';",
    'src/api.ts': 'export {};',
    'packages/x/a.ts': "import '#internal/api'; import '../../src/api';",
  });
  const rule = { why: 'why', known: [] };
  const preview = {
    ...rule,
    name: 'a',
    from: ['src/client/preview/**'],
    to: ['src/client/manager/**'],
  };
  expect(forbiddenProblems(graph, [preview])).toEqual([
    { rule: 'a', message: 'src/client/preview/p.ts -> src/client/manager/m.ts\n    why' },
  ]);
  const server = { ...rule, name: 'b', from: ['src/**'], to: ['src/client/**'], fromServer: true };
  expect(found(forbiddenProblems(graph, [server]))).toEqual([
    'src/build.ts -> src/client/shared.ts',
  ]);
  const entry = { ...rule, name: 'c', from: ['packages/**'], to: ['src/**'], allowSpec: /^#/u };
  expect(found(forbiddenProblems(graph, [entry]))).toEqual(['packages/x/a.ts -> src/api.ts']);
  const except = { ...server, fromServer: false, exceptFrom: ['src/client/**', 'src/pure.ts'] };
  expect(found(forbiddenProblems(graph, [except]))).toEqual([
    'src/build.ts -> src/client/shared.ts',
  ]);
  const entries = { ...server, fromServer: false, exceptTo: ['src/client/shared.ts'] };
  expect(found(forbiddenProblems(graph, [entries]))).toEqual([
    'src/client/preview/p.ts -> src/client/manager/m.ts',
  ]);
  // a listed place passes, and a listed place that is gone is reported
  const known = ['src/client/preview/p.ts -> src/client/manager/m.ts', 'src/old.ts -> src/gone.ts'];
  expect(found(forbiddenProblems(graph, [{ ...preview, known }]))).toEqual([
    'src/old.ts -> src/gone.ts',
  ]);
});

test('only: 書いたファイルとパッケージのほかは読まない。型だけの import も見る', async () => {
  const graph = await project({
    'src/core/a.ts':
      "import './b'; import { x } from '../ui/u'; import { m } from 'math/tex'; export const a = [x, m];",
    'src/core/b.ts':
      "import type { T } from 'react';\nexport type { U } from '../ui/u';\nexport type B = T;",
    'src/core/skip.ts': "import 'react';",
    'src/ui/u.ts': 'export const x = 1; export type U = 1;',
  });
  const rule = {
    name: 'core',
    why: 'why',
    from: ['src/core/**'],
    exceptFrom: ['src/core/skip.ts'],
    files: ['src/core/**'],
  };
  expect(found(onlyProblems(graph, [rule])).toSorted()).toEqual([
    'src/core/a.ts -> math/tex',
    'src/core/a.ts -> src/ui/u.ts',
    'src/core/b.ts -> react',
    'src/core/b.ts -> src/ui/u.ts',
  ]);
  const open = { ...rule, files: ['src/**'], packages: ['math', 'react'] };
  expect(onlyProblems(graph, [open])).toEqual([]);
  expect(found(onlyProblems(graph, [{ ...rule, types: false }])).toSorted()).toEqual([
    'src/core/a.ts -> math/tex',
    'src/core/a.ts -> src/ui/u.ts',
  ]);
});

test('only: パッケージは、名前が同じものとその中のファイルだけを通す', async () => {
  const graph = await project({
    'src/a.ts':
      "import 'node:fs/promises'; import '@acme/x/y'; import 'react-dom'; import './gone'; import 'react/jsx-runtime';",
  });
  const rule = { name: 'a', why: 'why', from: ['src/**'], files: [] };
  const packages = ['node:*', '@acme/*', 'react'];
  expect(found(onlyProblems(graph, [{ ...rule, packages }]))).toEqual([
    'src/a.ts -> react-dom',
    'src/a.ts -> ./gone',
  ]);
});

test('only・forbidden: 同じパッケージの入口を分けて、通す・禁じる', async () => {
  const graph = await project({
    'src/server.ts': "import 'hono'; import 'hono/client'; import 'hono/jsx/dom'; import 'honey';",
    'src/client.ts': "import 'hono/client';",
  });
  const rule = { name: 'a', why: 'why' };
  const only = { ...rule, from: ['src/server.ts'], files: [], packages: ['hono', 'honey'] };
  expect(onlyProblems(graph, [only])).toEqual([]);
  expect(found(onlyProblems(graph, [{ ...only, exceptPackages: ['hono/client'] }]))).toEqual([
    'src/server.ts -> hono/client',
  ]);
  expect(found(onlyProblems(graph, [{ ...only, exceptPackages: ['hono/*'] }]))).toEqual([
    'src/server.ts -> hono/client',
    'src/server.ts -> hono/jsx/dom',
  ]);
  const forbidden = { ...rule, from: ['src/*'], packages: ['hono'] };
  expect(found(forbiddenProblems(graph, [forbidden]))).toEqual([
    'src/client.ts -> hono/client',
    'src/server.ts -> hono',
    'src/server.ts -> hono/client',
    'src/server.ts -> hono/jsx/dom',
  ]);
  const except = { ...forbidden, exceptPackages: ['hono/client', 'hono/jsx'] };
  expect(found(forbiddenProblems(graph, [except]))).toEqual(['src/server.ts -> hono']);
  expect(() => forbiddenProblems(graph, [{ ...rule, from: ['src/*'] }])).toThrow('packages');
});

test('from と roots の、どのファイルにも合わない glob を知らせる', async () => {
  const graph = await project({ 'src/a.ts': 'export {};' });
  const dead = 'from の src/ui/** に合うファイルが無い';
  const rule = { name: 'a', why: 'why', from: ['src/a.ts', 'src/ui/**'] };
  expect(found(forbiddenProblems(graph, [{ ...rule, to: ['src/gone/**'] }]))).toEqual([dead]);
  expect(found(onlyProblems(graph, [{ ...rule, files: [] }]))).toEqual([dead]);
  expect(found(browserProblems(graph, { roots: ['src/client/**'] }))).toEqual([
    'roots の src/client/** に合うファイルが無い',
  ]);
});

test('forbidden の indirect: いくつ挟んでも届かない。一番短い道を、import ごとに 1 回だけ出す', async () => {
  const graph = await project({
    'src/ui/a.ts': "import '../mid/x'; import '../mid/y';",
    'src/ui/b.ts': "import './a'; import '../db/open';",
    'src/mid/x.ts': "import './y'; import './x2';",
    'src/mid/x2.ts': "import './x'; import 'pg/pool';",
    'src/mid/y.ts': "import '../db/query'; export const lazy = () => import('../db/types');",
    'src/db/open.ts': 'export {};',
    'src/db/query.ts': "import './open'; import 'pg';",
    'src/db/types.ts': "import './more';",
    'src/db/more.ts': 'export {};',
  });
  const rule = { name: 'ui-db', why: 'why', from: ['src/ui/**'], to: ['src/db/**'] };
  expect(found(forbiddenProblems(graph, [rule]))).toEqual(['src/ui/b.ts -> src/db/open.ts']);
  const indirect = { ...rule, indirect: true };
  const chain = 'src/ui/a.ts -> src/mid/y.ts -> src/db/query.ts';
  expect(found(forbiddenProblems(graph, [indirect]))).toEqual([
    'src/ui/b.ts -> src/db/open.ts',
    chain,
    'src/ui/a.ts -> src/mid/y.ts -> src/db/types.ts',
  ]);
  // 通してよい入口も、その先は辿る
  const exceptTo = ['src/db/{types,open,query}.ts'];
  expect(found(forbiddenProblems(graph, [{ ...indirect, exceptTo }]))).toEqual([
    'src/ui/a.ts -> src/mid/y.ts -> src/db/types.ts -> src/db/more.ts',
  ]);
  const known = [chain, 'src/ui/a.ts -> src/gone.ts'];
  expect(found(forbiddenProblems(graph, [{ ...indirect, known }]))).toEqual([
    'src/ui/b.ts -> src/db/open.ts',
    'src/ui/a.ts -> src/mid/y.ts -> src/db/types.ts',
    'src/ui/a.ts -> src/gone.ts',
  ]);
  const packages = { ...rule, to: [], packages: ['pg'], indirect: true };
  expect(found(forbiddenProblems(graph, [packages])).toSorted()).toEqual([
    'src/ui/a.ts -> src/mid/x.ts -> src/mid/x2.ts -> pg/pool',
    'src/ui/a.ts -> src/mid/y.ts -> src/db/query.ts -> pg',
  ]);
});
