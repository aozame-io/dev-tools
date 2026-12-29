/** 共通の決まりの試験で使う、決まりを全部守ったリポジトリ */
import { checkConventions } from '../src/conventions/check';
import type { Conventions } from '../src/conventions/types';
import { project } from './project';

const PACKAGE = {
  license: 'MIT',
  packageManager: 'bun@1.5.0',
  devDependencies: { '@types/bun': '1.5.0', lefthook: '2.3.3' },
};
export const GOOD = {
  LICENSE: 'MIT License\n\nCopyright (c) 2026 someone\n',
  'package.json': JSON.stringify(PACKAGE),
  'lefthook.yml': 'pre-commit:\n',
  '.oxlintrc.json':
    '{ // 共通の決まり\n "extends": ["./node_modules/@aozame/dev-tools/oxlint.json"] }',
  'mise.toml':
    '[tools]\nbun = "1.5.0"\n[tasks.fmt]\nrun = ["bun fmt ."]\n[tasks]\nlint = "bun lint"\n',
};

export async function repo(files: Record<string, string>): Promise<string> {
  const root = await project({ ...GOOD, ...files });
  await Bun.$`git init --quiet`.cwd(root);
  return root;
}
/** 破った所を `決まり ファイル 名前` で並べる */
export async function broken(
  files: Record<string, string>,
  config?: Conventions,
  latest?: string,
): Promise<string[]> {
  const problems = await checkConventions(await repo(files), config, latest);
  return problems.map(({ rule, file, name }) => [rule, file, name ?? ''].join(' ').trim());
}
export const manifest = (more: object): string => JSON.stringify({ ...PACKAGE, ...more });
