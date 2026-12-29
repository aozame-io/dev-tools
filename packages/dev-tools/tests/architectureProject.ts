/** 構成の決まりの試験で使う、小さなプロジェクト */
import { type Graph, readGraph } from '../src/architecture/graph';
import type { Problem } from '../src/architecture/problems';
import { project as folder } from './project';

/** `files` でできたプロジェクトの import のグラフ */
export async function project(files: Record<string, string>): Promise<Graph> {
  const root = await folder({
    'package.json': JSON.stringify({ name: 'p', imports: { '#internal/*': './src/*' } }),
    ...files,
  });
  return readGraph(root, ['src/**/*.{ts,tsx}', 'packages/**/*.ts']);
}

/** The first line of each problem: what was found, without the advice. */
export const found = (problems: Problem[]): string[] =>
  problems.map((p) => p.message.split('\n')[0] ?? '');
