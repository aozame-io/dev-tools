/** crate が要る道具（OS のライブラリーなど）が、手元にあるか */
import { relative } from 'node:path';

export type Env = Readonly<Record<string, string | undefined>>;

/** この道具が要る crate。手元に無ければ CI に任せる */
export type Need = {
  /** crate（かワークスペース）の Cargo.toml。根からの glob */
  manifests: string[];
  /** 確かめるコマンド。0 で終われば、ある */
  command: string[];
  /** この OS でだけ確かめる（`linux` など）。ほかの OS では、あるとみなす */
  platform?: string;
  /** 無いときに出す理由 */
  why: string;
};

/** 要る道具が手元に無ければ、その理由。CI では無くても飛ばさない（だれも見ないままになる） */
export async function lacks(
  root: string,
  manifest: string,
  needs: readonly Need[],
  env: Env,
): Promise<string | undefined> {
  if (env['CI'] !== undefined) return undefined;
  const file = relative(root, manifest).replaceAll('\\', '/');
  // oxlint-disable-next-line no-restricted-syntax -- 無いものが 1 つ見つかったら抜ける
  for (const need of needs) {
    if (need.platform !== undefined && need.platform !== process.platform) continue;
    if (!need.manifests.some((pattern) => new Bun.Glob(pattern).match(file))) continue;
    const [program = ''] = need.command;
    if (Bun.which(program, { PATH: env['PATH'] ?? '' }) === null) return need.why;
    const child = Bun.spawn(need.command, {
      cwd: root,
      env,
      stdio: ['ignore', 'ignore', 'ignore'],
    });
    // oxlint-disable-next-line no-await-in-loop -- 一瞬で終わる
    if ((await child.exited) !== 0) return need.why;
  }
  return undefined;
}
