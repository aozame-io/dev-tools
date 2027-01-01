# @aozame/dev-tools

What the repositories of [aozame-io](https://github.com/aozame-io) share for development, in three parts:

- [Settings](#settings) for lint, format, types, CSS, Markdown, unused code, dependency versions, secrets, git hooks and
  Rust
- [Checks and tools](#checks-and-tools) that find what those tools do not. The rules are here; the values (token names,
  layers, folders, limits) stay in your repository
- [Demo videos](#demo-videos) recorded from a script, with captions, a voice and fonts that do not depend on the machine

Install the tools that the settings are for yourself; they are optional peer dependencies, so a repository takes only
the ones it uses. The settings need nothing else. The `dev-tools` commands need [Bun](https://bun.com) 1.5 or later, and
their messages are in Japanese.

Neither Node nor the `typescript` package is needed. `bun lint`, `bun fmt` and `bun check` are built into Bun, and
`bun build --dts` writes declaration files. Run the tools that Bun has no equivalent for (Stylelint, markdownlint, knip,
syncpack, lefthook) with `bunx --bun`, or they look for Node first.

```sh
bun add --dev @aozame/dev-tools
```

## Settings

Each file below holds what is particular to your repository, and takes the rest from the package.

### oxlint (`bun lint`)

`.oxlintrc.json`. `ignorePatterns` and `reportUnusedDisableDirectives` are not inherited, so write them here. The
second one reports `oxlint-disable` comments that no longer disable anything; without it they stay, and nothing says so.

```json
{
  "extends": ["./node_modules/@aozame/dev-tools/oxlint.json"],
  "options": { "reportUnusedDisableDirectives": "error" },
  "ignorePatterns": ["dist"]
}
```

Loop statements (`for`, `for…of`, `for…in`, `while`, `do…while`) are errors; write `map`, `filter`, `find` and the
like. Where a loop is needed, for speed or to stop early, say why after `--`. A comment without a reason is an error
too.

```ts
// oxlint-disable-next-line no-restricted-syntax -- runs on every frame, and map would allocate an array each time
for (const point of points) draw(point);
```

An `await` in the loop is reported on its own line, so it needs its own comment:

```ts
// oxlint-disable-next-line no-restricted-syntax -- stops at the first that answers
for (const server of servers) {
  // oxlint-disable-next-line no-await-in-loop -- one at a time, see above
  if (await answers(server)) return server;
}
```

The two rules behind the ban on loops are
`no-restricted-syntax` and `bun/no-restricted-text`; setting either in your repository replaces the shared options
instead of adding to them.

In JSX, HTML given as a string (`innerHTML`, `srcDoc`), handlers written as a string, and elements and attributes that
HTML no longer has are errors. These are rules of our own with the prefix `jsx-safety/`, so adding a selector to
`no-restricted-syntax` does not remove them, and each can be turned off by its name.

With Preact or `hono/jsx`, turn on one more. Their `onChange` on a text field runs only when the field is left; React's
runs on every key, so it is off here:

```json
{
  "overrides": [
    { "files": ["src/**/*.tsx"], "rules": { "jsx-safety/text-field-on-input": "error" } }
  ]
}
```

Components of yours that are text fields are added by name:
`["error", { "components": ["TextField"] }]`.

Relative imports are written without an extension, because Bun resolves them. Code that Node runs as it is needs the
extension; turn that rule off for its folder only:

```json
{
  "overrides": [{ "files": ["packages/cli/**"], "rules": { "no-restricted-imports": "off" } }]
}
```

### oxfmt (`bun fmt`)

Formats TOML, YAML and Markdown too, not only code.

`oxfmt.config.ts`. A JSON config cannot do this: `extends` in `.oxfmtrc.json` is ignored without a word.

```ts
import shared from '@aozame/dev-tools/oxfmt';

export default { ...shared, ignorePatterns: ['dist'] };
```

### TypeScript (`bun check`)

`tsconfig.json`. Needs `@types/bun`.

```json
{
  "extends": "@aozame/dev-tools/tsconfig.json",
  "include": ["src", "tests", "*.ts"]
}
```

### Stylelint

`stylelint.config.ts`. Needs `stylelint-config-standard` and `stylelint-config-recess-order`. Spread it instead of
naming it in `extends`: Stylelint does not inherit the `report*` options and says nothing about it.

```ts
import shared from '@aozame/dev-tools/stylelint';

export default { ...shared, ignoreFiles: ['dist/**'] };
```

To add rules, write `rules: { ...shared.rules, … }`.

### markdownlint

`.markdownlint-cli2.mjs`.

```js
import config from '@aozame/dev-tools/markdownlint';

export default { globs: ['**/*.md'], gitignore: true, config };
```

For pages in Japanese or Chinese, add [`markdown-text`](#markdown-text).

### knip

`knip.ts`. All that is shared is that `bun lint` is not a missing command. Leave it out if your `package.json` has a
script named `lint`, or if nothing runs `bun lint`: knip then has nothing to ignore, and says so, which is an error
under `--treat-config-hints-as-errors`.

```ts
import shared from '@aozame/dev-tools/knip';

export default { ...shared, entry: ['src/index.ts'] };
```

### syncpack

`.syncpackrc.ts`.

```ts
export { default } from '@aozame/dev-tools/syncpack';
```

`dependencies` are written with `^`, so that whoever installs your package does not get a second copy of what they
already have. Nobody installs an app, so its versions can be exact too. Put a group in front, as the first that matches
wins:

```ts
import shared from '@aozame/dev-tools/syncpack';

export default {
  ...shared,
  semverGroups: [
    // Among packages that are published, name the app: packages: ['my-app']
    { label: 'Nobody installs the app', dependencyTypes: ['prod'], range: '' },
    ...shared.semverGroups,
  ],
};
```

### gitleaks

`.gitleaks.toml`. The path starts at the folder where gitleaks runs, so install the dependencies first. Without the
file gitleaks stops with an error; it does not pass.

```toml
[extend]
path = "node_modules/@aozame/dev-tools/gitleaks.toml"
```

### lefthook

`lefthook.yml`. The hooks call `mise run secrets:staged`, `mise run lint:staged` and `mise run check:push`, so your
`mise.toml` needs these tasks.

```yaml
extends:
  - node_modules/@aozame/dev-tools/lefthook.yml
```

### rustfmt

`rustfmt.toml` cannot read another file, so there is none in your repository; name the shared one in the command.
Passing the files finds those that no `mod` leads to, which `cargo fmt` skips.

```sh
rustfmt --check --config-path node_modules/@aozame/dev-tools/rustfmt.toml $(git ls-files '*.rs')
```

### clippy

`clippy.toml` cannot turn lints on or off, so they are given as arguments. Run it once for each Cargo workspace.

```sh
xargs cargo clippy --workspace --all-targets --all-features --locked -- < node_modules/@aozame/dev-tools/clippy.args
```

| Denied                                    | What it is for                                                          |
| ----------------------------------------- | ----------------------------------------------------------------------- |
| `warnings`                                | one warning fails the check, as with the other tools                    |
| `clippy::pedantic`                        | stricter than the defaults, such as numbers cut off by `as`             |
| `clippy::undocumented_unsafe_blocks`      | every `unsafe` block says why it is safe, in `// SAFETY:`               |
| `clippy::allow_attributes`                | `#[expect]` instead of `#[allow]`: it warns once it is no longer needed |
| `clippy::allow_attributes_without_reason` | an exception says why: `#[expect(clippy::…, reason = "…")]`             |

Keep to `xargs`. Two other ways can pass without checking anything: after `-- @clippy.args` cargo does not notice that
the file has changed, and lints in the `rustflags` of a cargo config are dropped when `RUSTFLAGS` is set.

## Checks and tools

|                                                       | What it finds                                                                     |
| ----------------------------------------------------- | --------------------------------------------------------------------------------- |
| [`dev-tools architecture`](#architecture)             | imports in the wrong direction, cycles, files in the wrong place, crowded folders |
| [`dev-tools conventions`](#conventions)               | what differs from the conventions of aozame-io: Bun, lefthook, no Node            |
| [`dev-tools coverage`](#coverage)                     | files below the minimum, and files that no test loads                             |
| [`dev-tools css-modules`](#css-modules)               | class names that do not exist, and classes that nothing reads                     |
| [`dev-tools rust`](#rust)                             | format, clippy, style and tests of all Rust code; does nothing without Rust       |
| [`@aozame/dev-tools/token-rules`](#token-rules)       | raw values where a design token belongs, unknown tokens, left and right           |
| [`@aozame/dev-tools/markdown-links`](#markdown-links) | relative links to files and headings that are not there                           |
| [`@aozame/dev-tools/markdown-text`](#markdown-text)   | bare URLs and vague link texts, also in Japanese and Chinese                      |
| [`dev-tools move`](#move)                             | (a tool) moves files and rewrites what points at them                             |
| [`dev-tools retry`](#retry)                           | (a tool) runs a command with a time limit, and again when it fails                |

The commands read `dev-tools.config.ts` in the folder where they run. A name that is not known is an error, so a
misspelled rule does not switch itself off.

```ts
import type { DevToolsConfig } from '@aozame/dev-tools';

export default {
  architecture: { code: ['src/**/*.ts'], cycles: true },
  coverage: { files: ['src/**/*.ts'] },
} satisfies DevToolsConfig;
```

### architecture

Follows the imports between your files. All paths are globs from the root. Leave out what you do not need.

```ts
architecture: {
  // The code to look at. Leave out tests and examples, which may read anything
  code: ['src/**/*.{ts,tsx}', 'packages/*/src/**/*.ts'],
  // Shown when a rule is broken
  doc: 'docs/ARCHITECTURE.md',
  // Nothing that these files reach may use node:*, bun or Bun.*
  browser: { roots: ['src/client/**'] },
  cycles: true,
  // A direction that is not allowed. exceptFrom, exceptTo, exceptPackages, fromServer and allowSpec make it narrower
  forbidden: [
    {
      name: 'core-addons',
      why: 'The core reads an addon only through its shared.ts',
      from: ['src/core/**'],
      to: ['src/addons/**'],
      exceptTo: ['src/addons/*/shared.ts'],
    },
    {
      name: 'screens-database',
      why: 'A screen asks the server. The database stays out of its bundle',
      from: ['src/screens/**'],
      to: ['src/database/**'],
      packages: ['hono'], // with all its entries
      exceptPackages: ['hono/client'], // but not this one
      indirect: true, // not through other files either
    },
  ],
  // The other way round: nothing but these files and packages. Type imports count too, unless types: false
  only: [
    {
      name: 'parser',
      why: 'It is used outside of this app, so it knows nothing of the rest',
      from: ['src/parser/**'],
      files: ['src/parser/**'],
      packages: ['node:*'], // exceptPackages takes entries out here too
    },
  ],
  // A folder of src/ imports only the folders before it
  layers: [{ base: 'src', order: ['base', 'parser', 'client', 'server'] }],
  // How many files a folder may hold, not counting the folders in it
  folders: [{ files: ['src/**/*'], base: ['src', 'src/**'], max: 40 }],
  places: [{ files: ['tests/*.test.ts'], why: 'Put it into the folder of its topic' }],
},
```

A glob in `from` or `roots` that no file matches is an error, as a misspelled one would switch its rule off. One in `to`
is not: it may keep a folder from coming back. `indirect` follows the files of `code` only, so a file left out there ends
the search.

Every rule takes `known`, a list of what breaks it today (`over` for `folders`). Write the first run into it, and the
rule stops anything new from the first day. An entry that is no longer broken is an error, so the list only gets shorter.

### conventions

What every repository of aozame-io agrees on. It reads the files that git sees, needs no settings, and changes nothing.

| Rule           | What it checks                                                                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `license`      | only with `license: 'MIT'` in the settings: `LICENSE` is MIT, in the root and next to every `package.json` and `Cargo.toml`, and so is their `license` |
| `dependencies` | no Node, TypeScript, ESLint, oxlint, Biome, Prettier, oxfmt, husky and the like, also under another name                                               |
| `node`         | no Node in `mise.toml`, and no `actions/setup-node`                                                                                                    |
| `bun-version`  | the version of Bun is exact, and the same in `package.json`, `mise.toml` and the workflows                                                             |
| `lint`         | `bun lint` runs with the [shared settings](#oxlint-bun-lint), and no other linter does                                                                 |
| `format`       | `bun fmt` runs, and no other formatter does                                                                                                            |
| `loops`        | the ban on loops is not switched off in `.oxlintrc.json`, nor broken without a reason in `oxlint-suppressions.json`                                    |
| `hooks`        | lefthook is installed and has settings, and husky and pre-commit are not there                                                                         |
| `rule-tests`   | the tests mention every lint rule of your own. They are not run, and nothing says that they are good                                                   |

In `license`, a `package.json` with `private: true` and no `LICENSE` next to it is one that you do not publish, and need
not say anything. With a `LICENSE` next to it, it has to say `"license": "MIT"`. A package that you do publish passes
without a `LICENSE` of its own, as long as its `license` says MIT.

`peerDependencies` are not looked at. Whether the version of Bun is the latest changes without any change of yours, so
only `dev-tools conventions --latest` looks at it (over the network). Run that on a schedule, not on every pull request.

```ts
conventions: {
  // Leave it out if yours is not MIT: licenses are not looked at then. No other value is known
  license: 'MIT',
  // Where the lint rules of your own are, one rule to a file with its name, and their tests
  ruleTests: [{ files: ['lint/rules/*.ts'], tests: ['tests/lint/**/*.test.ts'] }],
  except: [
    { rule: 'node', file: 'mise.toml', why: 'The package runs on Node for its users; test:install tries it' },
    // name narrows it to one dependency; file is a glob
    { rule: 'dependencies', file: 'site/package.json', name: 'typescript', why: 'Its props table reads the compiler API' },
  ],
},
```

An exception needs a reason, and is an error once nothing breaks the rule there.

### coverage

`bun test --coverage` counts only the files that a test loads. This lists all of yours, and fails when one is missing
from `coverage/lcov.info` or below the minimum. The tests themselves (`*.test.ts`, `*_spec.js` and the like) are not
counted. Set `coverageReporter = ["text", "lcov"]` in `bunfig.toml`.

```ts
coverage: {
  files: ['src/**/*.{ts,tsx}'],
  except: ['src/cli.ts'], // runs in another process
  min: 0.9, // lines and functions, for each file (default)
},
```

### css-modules

```ts
cssModules: {
  styles: ['src/**/*.module.css'],
  code: ['src/**/*.{ts,tsx}'],
  // file and name are globs. Without name, the whole file is left out
  except: [{ file: 'src/calendar.module.css', name: 'rdp-*', why: 'The date picker names them' }],
},
```

It sees `s['name']`, `s.name` and the start of ``s[`is-${tone}`]``. A class read in any other way counts as unused.
An exception needs a reason, and is an error once nothing differs there.

### rust

`dev-tools rust <fmt | fmt:check | lint | style | files | test>`. It uses the shared [`clippy.args`](#clippy),
and the shared [`rustfmt.toml`](#rustfmt) unless your root has its own. Works without settings.

```ts
rust: {
  strict: true, // the stricter lints, for `lint`
  fmtToolchain: 'nightly-2026-11-20', // the stricter format, for `fmt` and `fmt:check`
  maxLines: 300, // for `files`; this is the default
  off: { 'clippy::exit': 'The exit code is the answer of this program' }, // what you leave out, and why
  lints: ['clippy::float_cmp_const'], // on top of the ones that are always on
  // Crates that need something of the system. Without it they are left to CI, where they are never skipped
  needs: [
    {
      manifests: ['crates/tls/Cargo.toml'],
      platform: 'linux',
      command: ['pkg-config', '--exists', 'openssl'],
      why: 'libssl-dev が無い',
    },
  ],
},
```

The stricter rules are off until you ask for them, one by one:

|                | What it adds                                                                                                                  |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `strict`       | about 125 lints against panics, lost errors and two ways to write one thing, each [with its reason](./src/rust/lints.ts)      |
| `fmtToolchain` | sorted and merged imports, formatted code in comments, and more that only a nightly rustfmt can do. It only formats           |
| `rust style`   | [rules](./rust/rules) that clippy lacks, such as no `mod a { … }` and no `not(windows)`. Needs `ast-grep` in your `mise.toml` |
| `rust files`   | `long-file`, `derive-order`, `long-comment` (140 characters) and `blank-line`                                                 |

`off` takes the names of all of these except what `fmtToolchain` adds. An unknown name is an error, and so is a missing
reason. For one place, write `#[expect(clippy::…, reason = "…")]`, or `// ast-grep-ignore: <rule>` on the line before.
If you have ast-grep rules of your own, turn `unused-suppression` off here: it cannot know them.

- `strict` passes the shared `clippy.toml`, which lets tests panic. If your repository has its own, only that one counts:
  clippy cannot merge two, so start from [a copy](./rust/clippy.toml)
- The lints and the `clippy.toml` are for the Rust version in the
  [`rust-toolchain.toml`](https://github.com/aozame-io/dev-tools/blob/main/rust-toolchain.toml) of this repository. Another
  version can stop at a lint or a setting it does not know
- `wildcard_enum_match_arm` says nothing about a `match` that has an arm with `#[cfg]`
- To run clippy yourself, such as for another `--target`, `import { STRICT_LINTS } from '@aozame/dev-tools'`

### token-rules

Stylelint rules, in `stylelint.config.ts`; they can stand next to the [shared settings](#stylelint). The tokens come from the CSS that declares them, such as the one your design system ships.

```ts
import { fileURLToPath } from 'node:url';

import tokenRules from '@aozame/dev-tools/token-rules';

export default {
  plugins: tokenRules({
    namespace: 'acme',
    prefix: '--acme-',
    tokens: fileURLToPath(import.meta.resolve('@acme/ui/styles.css')),
    source: '--acme-base-', // raw values, not to be used directly
    // What may not be written as a value, and what to use instead. A kind you leave out is not checked
    use: { color: '--acme-*', space: '--acme-space-*', radius: '--acme-radius-*' },
  }),
  rules: {
    'acme/token-values': true,
    'acme/known-tokens': true,
    'acme/modules-only': true, // CSS Modules only, no :global
    'acme/both-directions': true, // no left and right, for languages written from right to left
  },
};
```

The kinds of `use`: `color`, `fontSize`, `font`, `fontWeight`, `fontFamily`, `space`, `radius`, `shadow`, `layer`, `motion`.

### markdown-links

In `.markdownlint-cli2.jsonc` (or `.mjs`). `folder_urls_in` is for pages that are served as a site, where `../page/` is
an address and not a folder.

```json
{
  "customRules": ["@aozame/dev-tools/markdown-links"],
  "config": { "relative-links": { "folder_urls_in": [".mdx"] } }
}
```

### markdown-text

Two rules in place of two of markdownlint's own, which misread text in Japanese and Chinese. Add them and turn the
others off:

```js
import shared from '@aozame/dev-tools/markdownlint';

export default {
  globs: ['**/*.md'],
  gitignore: true,
  customRules: ['@aozame/dev-tools/markdown-text'],
  config: { ...shared, 'no-bare-urls': false, 'descriptive-link-text': false },
};
```

| Rule        | In place of                     | What differs                                                                                                                                                                                      |
| ----------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bare-urls` | `no-bare-urls` (MD034)          | `--fix` ends the URL at a full-width mark: `<https://example.com/a>。`, not `<https://example.com/a。>`. Where a letter follows (`https://example.com/aを`), it reports and leaves the fix to you |
| `link-text` | `descriptive-link-text` (MD059) | `[HERE の地図](…)` is not read as “here”. `prohibited_texts` takes words such as `こちら`                                                                                                         |

With `customRules` for [links](#markdown-links) too, list both.

### move

`dev-tools move <from> <to>`, with `--dry` to only show what it would do and `--map <file.json>` for many. It moves with git and rewrites
imports, links and written paths. Globs and paths put together in code are not rewritten, so run your checks afterwards.

A string of only dots, such as `'./'` or `'..'`, is rewritten only in an import, or next to `import.meta.dir` or
`import.meta.url`. Every line rewritten outside an import is listed at the end; read them, because a string that looks
like a path may mean something else.

```ts
move: {
  aliases: { '#internal/': 'src/' }, // "#internal/*": "./src/*" in package.json
  except: ['vendor/**'],
},
```

### retry

`dev-tools retry <seconds> <tries> <command>`. At the time limit it stops everything the command has started, also what
runs under `sudo`. For steps of CI that fetch from elsewhere.

## Not shared

- `.editorconfig` has no way to read another file
- `rust-toolchain.toml` is read by rustup only from your own folders, and each repository moves to a new Rust by itself
- `mise.toml` installs Bun, and Bun installs this package, so its tool versions cannot come from here
- `osv-scanner.toml` lists only what one repository ignores

## Demo videos

`@aozame/dev-tools/film` records a page while a script moves the mouse and speaks. The script, the look of the titles and
captions, and the app you show stay in your repository. It runs in Bun only.

It uses these, and none of them comes with the package:

- `@playwright/test` 1.59 or later, and Chrome
- `ffmpeg`, from the `PATH` or given as `startRecording(page, { ffmpeg })`. It writes H.264, because the AV1 that
  Playwright writes by itself does not play in Safari on Macs before M3 and iPhones before 15 Pro
- `chibi-runtime`, only for the voice, which is Japanese. The first run fetches about 10 MB of models (Apache-2.0) from
  Hugging Face; the captions are not sent anywhere
- `subset-font`, only for `embed`

```ts
import {
  createHand,
  createNarrator,
  filmFonts,
  loadVoice,
  showPointer,
  startRecording,
} from '@aozame/dev-tools/film';
import { chromium } from '@playwright/test';

const voice = await loadVoice({ readings: [['Najimu', "ナジ'ム"]] });
const fonts = await filmFonts([
  {
    css: import.meta.resolve('@fontsource-variable/noto-sans-jp/index.css'),
    as: ['Noto Sans JP Variable', 'Hiragino Sans'],
  },
]);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await fonts.into(page); // before the page opens
await showPointer(page);
await page.goto('http://localhost:3000');
await page.mouse.move(640, 360);

const recording = await startRecording(page);
const narrator = createNarrator({
  page,
  voice,
  play: recording.play,
  check: fonts.check,
  show: (words) => page.locator('#caption').evaluate((el, text) => (el.textContent = text), words),
});
const hand = createHand(page, { start: { x: 640, y: 360 }, beat: narrator.beat });

await narrator.say('ここを|押すと、開きます。');
await hand.click(page.getByRole('button', { name: '開く' })); // pressed as the voice reaches the |
await narrator.quiet();
await recording.save('docs/images/ja/demo/about.mp4', { width: 1280, crf: 31 });
await browser.close();
```

`|` marks where something happens, and is not shown or read. Either let the hand press at it, as above, or pass one
action for each: `say('まず|入れて、|書きます。', install, write)`. A number of actions other than the number of `|` is
an error. Without a voice, the caption stays for as long as it takes to read; the actions start in proportion to the
text, and a hand moves after it.

`loadVoice` makes the sound in another thread, because motion freezes in the film while the recording thread is busy.
Make a voice of your own there too, and return a promise. `secondsOf((await voice(text)).sound)` is the length
of a sentence, for example to hold a title card.

The arrow of `showPointer` is `#film-pointer`. Hide it where nothing is pointed at, such as a title card, with CSS:
`#film-pointer { visibility: hidden }`.

While it records, `startRecording` lays an invisible `<div id="film-cover">` over the page. Without it, Chrome drops
about 0.25 seconds of frames when the part of the page that moves changes size.

### Fonts

On a machine without Japanese fonts, Chrome draws Japanese in a Chinese font and says nothing. `into` gives every page
and frame the fonts you chose, under the names in `as`, so use the names that the page's CSS already has. `check` asks
Chrome which font drew each text, and throws with the text and the font if one was not yours. It waits for fonts that
are still loading.

- Where two fonts have the same character, the later one in the list is used. For a Chinese page put the Chinese font
  last
- `latin: false` on a font leaves Latin letters and symbols to the page's own font
- Fonts under the same name need the same range of weights, because Chrome looks for characters in only one of them. Set
  `weight` (`'400 700'`) to that of the other font in the list, which is an error otherwise, or of the font that the page
  itself loads
- `system-ui`, `sans-serif` and `monospace` cannot be replaced. Give the elements that have no font one with `css`:
  `filmFonts(fonts, { css: 'button { font-family: "Noto Sans JP Variable" }' })`
- The fonts come from a server on `localhost`. Chrome refuses it to pages that are `data:` URLs or plain `http` elsewhere;
  film a page on `localhost`, or use `embed`
- `embed: text` puts the fonts into the page, with only the characters of `text`. Use it to film a page that is offline
- `latin: ['Acme Sans']` as an option checks Latin letters only where the first name in `font-family` is one of these or
  a web font of the page. Use it where some text is meant to be in `system-ui`
- `skipFrame: (url) => url.startsWith('about:')` leaves frames out. Fonts cannot be added to a frame that runs no scripts

`check` sees frames of other sites, shadow roots, form fields and `::before`. It does not see text in a `<canvas>`; look
at that yourself. Emoji may come from the machine.

### Real windows

`openDesktop` shows the windows of real programs, such as a desktop app, in the film. It opens a desktop that is not on
any screen, moves the mouse and types in it, and streams it to an `<img>` in the page you record. Linux only.

```ts
import { openDesktop } from '@aozame/dev-tools/film';

const desktop = await openDesktop({ locale: 'ja_JP.UTF-8', scale: 1.3 });
Bun.serve({
  port: 3000,
  idleTimeout: 0,
  fetch: ({ url }) =>
    url.endsWith('/live')
      ? desktop.stream()
      : new Response('<img src="/live">', { headers: { 'content-type': 'text/html' } }),
});

desktop.start('/path/to/your-app');
const window = await desktop.waitForWindow('メモ'); // the title of the window
await desktop.place(window, { x: 150, y: 32 }, { width: 660, height: 520 });
await desktop.moveTo({ x: 330, y: 202 }); // from the top left of the desktop
await desktop.click();
await desktop.type('牛乳を買う');
await desktop.screenshot('docs/images/window.png');
await desktop.close();
```

- On Ubuntu it needs `apt install xvfb openbox xdotool imagemagick ffmpeg`, and for Japanese apps
  `language-pack-ja language-pack-gnome-ja`. A tool or language that is missing is an error, with the name to install
- Apps see one font only, whatever is on the machine: Noto Sans JP (OFL-1.1, about 9 MB, fetched from GitHub on the
  first run), or yours as `font: { family, files }`. A font split into many files, as in Fontsource, does not work in GTK
- Apps run in `desktop.folder`, with an empty home folder. `close` stops them and deletes it, so read saved files before
- `background` and `themerc` (of openbox) change the look. `fonts.check` does not see the text in the stream
