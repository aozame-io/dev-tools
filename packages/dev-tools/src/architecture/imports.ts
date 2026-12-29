/** import してよい相手の決まり（`browser`・`forbidden`・`only`） */
import type { Graph } from './graph';
import { againstKnown, CONFIG, matches, type Problem } from './problems';
import type { Browser, Forbidden, Only } from './types';

/** Node か Bun でしか動かない（`node:*`・`bun`・`Bun.*` を使う） */
function isServer(graph: Graph, file: string): boolean {
  const module = graph.get(file);
  if (module === undefined) return false;
  return module.usesBun || module.externals.some((spec) => /^(?:node:|bun:|bun$)/u.test(spec));
}

/** ブラウザーで動く入口（`roots`）から辿れるファイルは、Node や Bun の API を使わない */
export function browserProblems(graph: Graph, browser: Browser): Problem[] {
  const cameFrom = new Map<string, string | undefined>();
  const queue = [...graph.keys()].filter((file) => matches(file, browser.roots));
  queue.forEach((root) => {
    cameFrom.set(root, undefined);
  });
  // oxlint-disable-next-line no-restricted-syntax -- 辿るうちに行き先が増える。再帰だと、長い import の列で呼び出しが深くなる
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    const found = (graph.get(file)?.edges ?? []).filter(({ to }) => !cameFrom.has(to));
    const from = file;
    found.forEach(({ to }) => {
      cameFrom.set(to, from);
    });
    queue.push(...new Set(found.map(({ to }) => to)));
  }
  const found = [...cameFrom.keys()]
    .filter((file) => isServer(graph, file))
    .map((file) => {
      const chain = [file];
      // oxlint-disable-next-line no-restricted-syntax -- 入口まで遡る。長さは辿るまで分からない
      for (let at = cameFrom.get(file); at !== undefined; at = cameFrom.get(at)) chain.push(at);
      return chain.join(' <- ');
    });
  return [
    ...deadPatterns(graph, 'browser', 'roots', browser.roots),
    ...againstKnown(
      'browser',
      'ブラウザーで動くコードから辿れるファイルは、node:*・bun・Bun.* を使わない。サーバー側の処理は別のファイルに分ける',
      found,
      browser.known,
    ),
  ];
}

/** 指定子が `packages` のどれか（かその中のファイル）を指している */
function isFrom(spec: string, packages: readonly string[]): boolean {
  const parts = spec.split('/');
  return parts.some((_, at) => matches(parts.slice(0, at + 1).join('/'), packages));
}

/** どのファイルにも合わない glob。書き間違いや、もう無い場所は、決まりを黙って効かなくする */
function deadPatterns(graph: Graph, rule: string, key: string, patterns: readonly string[]) {
  const files = [...graph.keys()];
  return patterns
    .filter((pattern) => !files.some((file) => matches(file, [pattern])))
    .map((pattern) => ({
      rule,
      message: `${key} の ${pattern} に合うファイルが無い\n    ${CONFIG} の書き間違いを直すか、もう無い場所なら消す`,
    }));
}

/** 決まりが見始めるファイル */
const startsOf = (graph: Graph, rule: Forbidden | Only): string[] =>
  [...graph.keys()].filter(
    (file) => matches(file, rule.from) && !matches(file, rule.exceptFrom ?? []),
  );

/** `rule` が禁じている、`file` に直に書いた import の行き先 */
function banned(graph: Graph, file: string, rule: Forbidden): string[] {
  const { edges = [], externals = [] } = graph.get(file) ?? {};
  return [
    ...edges
      .filter(({ to }) => matches(to, rule.to ?? []) && !matches(to, rule.exceptTo ?? []))
      .filter(({ spec }) => rule.allowSpec?.test(spec) !== true)
      .map(({ to }) => to),
    ...externals.filter(
      (spec) => isFrom(spec, rule.packages ?? []) && !isFrom(spec, rule.exceptPackages ?? []),
    ),
  ];
}

/** `starts` から import で辿れるファイルと、そこまでの一番短い道。`stop` のファイルから先は辿らない */
function pathsFrom(
  graph: Graph,
  starts: readonly string[],
  stop: (file: string) => boolean,
): Map<string, string[]> {
  const paths = new Map(starts.map((file) => [file, [file]]));
  // Map の forEach は、回っているあいだに足したものも、足した順に回る（近い順に辿れる）
  paths.forEach((path, file) => {
    graph.get(file)?.edges.forEach(({ to }) => {
      if (graph.has(to) && !paths.has(to) && !stop(to)) paths.set(to, [...path, to]);
    });
  });
  return paths;
}

export function forbiddenProblems(graph: Graph, rules: readonly Forbidden[]): Problem[] {
  return rules.flatMap((rule) => {
    if (rule.to === undefined && rule.packages === undefined)
      throw new Error(`architecture.forbidden の ${rule.name} に、to も packages も無い`);
    const starts = startsOf(graph, rule).filter(
      (file) => rule.fromServer !== true || isServer(graph, file),
    );
    // 禁じた所に着いたら、その中の import までは並べない
    const isTarget = (file: string): boolean =>
      matches(file, rule.to ?? []) && !matches(file, rule.exceptTo ?? []);
    const paths =
      rule.indirect === true
        ? pathsFrom(graph, starts, isTarget)
        : new Map(starts.map((file) => [file, [file]]));
    const found = [...paths].flatMap(([file, path]) =>
      banned(graph, file, rule).map((to) => [...path, to].join(' -> ')),
    );
    return [
      ...deadPatterns(graph, rule.name, 'from', rule.from),
      ...againstKnown(rule.name, rule.why, found, rule.known),
    ];
  });
}

/** `from` のファイルが import してよいのは、`files` のファイルと `packages` のパッケージだけ */
export function onlyProblems(graph: Graph, rules: readonly Only[]): Problem[] {
  return rules.flatMap((rule) => {
    const found = startsOf(graph, rule).flatMap((file) => {
      const none = { edges: [], externals: [] };
      const direct = graph.get(file) ?? none;
      const typed = rule.types === false ? none : (graph.get(file)?.types ?? none);
      return [
        ...[...direct.edges, ...typed.edges]
          .map(({ to }) => to)
          .filter((to) => !matches(to, rule.files)),
        ...[...direct.externals, ...typed.externals].filter(
          (spec) => !isFrom(spec, rule.packages ?? []) || isFrom(spec, rule.exceptPackages ?? []),
        ),
      ].map((to) => `${file} -> ${to}`);
    });
    return [
      ...deadPatterns(graph, rule.name, 'from', rule.from),
      ...againstKnown(rule.name, rule.why, found, rule.known),
    ];
  });
}
