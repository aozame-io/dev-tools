import type { DevToolsConfig } from './packages/dev-tools/src';

const TOOLS = 'packages/dev-tools/src';

export default {
  architecture: {
    code: [`${TOOLS}/**/*.ts`],
    cycles: true,
    only: [
      {
        name: 'commands',
        why: 'コマンドは Bun だけで動かす。使う側に、使わない道具（stylelint など）を入れさせない',
        from: [`${TOOLS}/**`],
        exceptFrom: [`${TOOLS}/{tokenRules,markdownLinks,markdownText}.ts`, `${TOOLS}/film/**`],
        files: [`${TOOLS}/**`],
        packages: ['node:*'],
      },
      {
        name: 'plugins',
        why: 'Stylelint と markdownlint は Node でも動く。Bun でしか動かないコマンドのファイルを読まない',
        from: [`${TOOLS}/{tokenRules,markdownLinks,markdownText}.ts`],
        files: [],
        packages: ['node:*', 'stylelint', 'postcss', 'markdownlint'],
      },
      {
        name: 'film',
        why: 'デモの動画の道具は、別の入口にする。検査だけ使う側に、録画や声の道具を入れさせない',
        from: [`${TOOLS}/film/**`],
        files: [`${TOOLS}/film/**`],
        packages: ['node:*', '@playwright/test', 'chibi-runtime', 'subset-font'],
      },
      {
        name: 'film-page',
        why: 'ブラウザーに文字で渡して動かすので、ほかのファイルを読めない',
        from: [`${TOOLS}/film/page/**`],
        files: [],
        packages: [],
      },
    ],
  },
  conventions: {
    license: 'MIT',
    ruleTests: [
      {
        files: [`${TOOLS}/{tokenRules,markdownLinks,markdownText}.ts`],
        tests: ['packages/dev-tools/tests/*.test.ts'],
      },
      { files: ['packages/dev-tools/jsxRules.js'], tests: ['tests/oxlint.test.ts'] },
    ],
  },
  coverage: {
    files: ['packages/dev-tools/src/**/*.ts'],
    except: [
      // 別のプロセスかスレッドで動くので数えられない。tests/tools.test.ts が、固めたものを動かして確かめる
      'packages/dev-tools/src/cli.ts',
      'packages/dev-tools/src/film/voiceWorker.ts',
      // ブラウザーの中で動くので数えられない。tests/film が、足した書体と矢印を画面で確かめる
      'packages/dev-tools/src/film/page/*.ts',
      // 道具を並べるだけで、型の宣言しか無い
      'packages/dev-tools/src/film/subset-font.d.ts',
    ],
  },
} satisfies DevToolsConfig;
