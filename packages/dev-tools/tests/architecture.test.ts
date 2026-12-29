/** 構成の決まり（src/architecture）。小さなプロジェクトで、破った所だけを知らせるか */
import { expect, test } from 'bun:test';

import {
  budgetProblems,
  cycleProblems,
  layerProblems,
  placeProblems,
} from '../src/architecture/rules';
import { found, project } from './architectureProject';

test('実行時に残る import を別名も通して読み、型だけの import は分けて持つ', async () => {
  const graph = await project({
    'src/a.tsx': `import type { T } from './types';
import { type U, b } from '#internal/b';
import './a.css';
import { join } from 'node:path';
import react from 'react';
// Bun.file is only named in a comment
export const a = async (t: T, u: U) => [b, join, react, <i />, await import('./lazy'), t, u];`,
    'src/b.ts': 'export const b = typeof Bun === "undefined" ? 1 : Bun.version; export type U = 1;',
    'src/types.ts': 'export type T = 1;',
    'src/lazy.ts': 'export {};',
    'src/a.css': 'a { color: red }',
  });
  expect(graph.get('src/a.tsx')).toEqual({
    edges: [
      { to: 'src/b.ts', spec: '#internal/b', dynamic: false },
      { to: 'src/a.css', spec: './a.css', dynamic: false },
      { to: 'src/lazy.ts', spec: './lazy', dynamic: true },
    ],
    externals: ['node:path', 'react'],
    types: { edges: [{ to: 'src/types.ts', spec: './types', dynamic: false }], externals: [] },
    usesBun: false,
  });
  expect(graph.get('src/b.ts')?.usesBun).toBe(true);
  expect([...graph.keys()]).toEqual(['src/a.tsx', 'src/b.ts', 'src/lazy.ts', 'src/types.ts']);
});

test('cycles: 輪を見つける。import() と型だけの import は輪に数えない', async () => {
  const graph = await project({
    'src/a.ts': "import { b } from './b'; export const a = () => b;",
    'src/b.ts': "import { c } from './c'; export const b = () => c;",
    'src/c.ts': "import { a } from './a'; export const c = () => a;",
    'src/d.ts': "import type { E } from './e'; export const d = (e: E) => e;",
    'src/e.ts': "import { d } from './d'; export type E = 1; export const e = d;",
    'src/f.ts': "import { g } from './g'; export const f = g;",
    'src/g.ts': "export const g = () => import('./f');",
  });
  expect(found(cycleProblems(graph, []))).toEqual(['src/a.ts ⇄ src/b.ts ⇄ src/c.ts']);
  expect(cycleProblems(graph, ['src/c.ts -> src/a.ts'])).toEqual([]);
  expect(found(cycleProblems(graph, ['src/c.ts -> src/a.ts', 'src/x.ts -> src/y.ts']))).toEqual([
    'src/x.ts -> src/y.ts',
  ]);
});

test('layers: 前に書いたフォルダだけを import する', async () => {
  const graph = await project({
    'src/csf/read.ts': "import '../guards'; import '../story/run';",
    'src/story/run.ts':
      "import '../csf/read'; import '../client/manager/ui'; import '../client/channel';",
    'src/client/channel.ts': 'export {};',
    'src/client/manager/ui.ts':
      "import '../channel'; export const lazy = () => import('../../tools/t');",
    'src/tools/t.ts': "import '../story/run';",
    'src/guards.ts': "import './tools/t';",
  });
  const layers = { base: 'src', nested: ['client'], known: [] };
  const order = ['csf', 'client', 'story', 'client/manager', 'tools'];
  expect(found(layerProblems(graph, { ...layers, order }))).toEqual([
    'csf -> story（src/csf/read.ts -> src/story/run.ts）',
    'story -> client/manager（src/story/run.ts -> src/client/manager/ui.ts）',
  ]);
  const known = ['csf -> story', 'story -> client/manager', 'csf -> tools'];
  expect(found(layerProblems(graph, { ...layers, order, known }))).toEqual(['csf -> tools']);
  // a folder that is not in the order, and a name in the order that has no files
  expect(
    found(layerProblems(graph, { ...layers, order: ['old', 'csf', 'client', 'story', 'tools'] })),
  ).toEqual([
    'src/client/manager/ が層の並びに無い',
    'src/old/ はもう無い',
    'csf -> story（src/csf/read.ts -> src/story/run.ts）',
  ]);
});

test('layers: 分け合うファイルは下からも読め、入口のファイルは上を読める', async () => {
  const graph = await project({
    'src/csf/read.ts': "import '../addons/themes/shared'; import '../addons/themes/panel';",
    'src/addons/themes/shared.ts': 'export {};',
    'src/addons/themes/panel.ts': 'export {};',
    'src/vite/worker.ts': "import '../config/load';",
    'src/vite/plugin.ts': "import '../config/load'; import './used';",
    'src/vite/used.ts': 'export {};',
    'src/config/load.ts': 'export {};',
  });
  const layers = {
    base: 'src',
    nested: [],
    order: ['csf', 'vite', 'config', 'addons'],
    known: [],
    shared: ['src/addons/*/shared.ts'],
  };
  expect(found(layerProblems(graph, { ...layers, entries: ['src/vite/worker.ts'] }))).toEqual([
    'csf -> addons（src/csf/read.ts -> src/addons/themes/panel.ts）',
    'vite -> config（src/vite/plugin.ts -> src/config/load.ts）',
  ]);
  // an entry that is gone, and one that something imports
  const entries = ['src/vite/gone.ts', 'src/vite/used.ts'];
  expect(found(layerProblems(graph, { ...layers, entries })).slice(2)).toEqual([
    'src/vite/gone.ts はもう無い',
    'src/vite/used.ts は入口なのに import されている',
  ]);
});

test('folders: ファイルの数の上限と、もう要らない天井', () => {
  const files = [
    'src/a.ts',
    'src/b.ts',
    'src/c.ts',
    'src/x/a.ts',
    'src/x/b.ts',
    'tests/a.ts',
    'top.ts',
  ];
  const budgets = { base: ['src', 'src/**'], max: 2, over: {} };
  expect(found(budgetProblems(files, budgets))).toEqual(['src/ に 3 ファイル（上限 2）']);
  expect(budgetProblems(files, { ...budgets, over: { src: 3 } })).toEqual([]);
  expect(found(budgetProblems(files, { ...budgets, over: { src: 3, 'src/x': 9 } }))).toEqual([
    'src/x/ はもう 2 ファイル以下（上限 9 は要らない）',
  ]);
});

test('places: 置いてはいけない場所のファイルを、決まりと一緒に知らせる', () => {
  const places = [{ files: ['tests/*.test.{ts,tsx}'], why: 'into a topic folder' }];
  const files = ['tests/a.test.ts', 'tests/dom.ts', 'tests/dev/b.test.ts', 'tests/c.test.tsx'];
  expect(placeProblems(files, places)).toEqual([
    { rule: 'places', message: 'tests/a.test.ts\n    into a topic folder' },
    { rule: 'places', message: 'tests/c.test.tsx\n    into a topic folder' },
  ]);
});

test('文字列とコメントの中の import は、型だけの import に数えない', async () => {
  const graph = await project({
    'src/a.ts': "// import type { A } from 'one';\nexport const s = \"import type B from 'two'\";",
  });
  expect(graph.get('src/a.ts')?.types).toEqual({ edges: [], externals: [] });
});
