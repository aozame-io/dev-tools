import { afterAll, beforeAll, describe, expect, test } from 'bun:test';

import type { Browser, Page } from '@playwright/test';

import { filmFonts, type FilmFonts, type FontOptions } from '../../src/film';
import { readFaces } from '../../src/film/faces';
import { openBrowser, servePages, type Pages } from './browser';

const NOTO = { css: import.meta.resolve('@fontsource-variable/noto-sans-jp/index.css') };
const GOOD = 'font-family: Film';
/** パソコンの書体で出る指定 */
const BAD = 'font-family: sans-serif';
const JA = '日本語の字幕';

let browser: Browser;
let pages: Pages;
beforeAll(async () => {
  browser = await openBrowser();
  pages = servePages();
});
afterAll(async () => {
  await browser.close();
  await pages.stop();
});

/** `body` を開いて調べる。通れば空、止まればその理由 */
async function look(
  fonts: FilmFonts,
  body: string,
  before: (page: Page) => Promise<unknown> = () => Promise.resolve(),
): Promise<string> {
  const page = await browser.newPage();
  try {
    await fonts.into(page);
    await page.goto(pages.at(body));
    await before(page);
    await fonts.check(page);
    return '';
  } catch (error) {
    return String(error);
  } finally {
    await page.close();
  }
}
const noto = (options?: FontOptions): Promise<FilmFonts> =>
  filmFonts([{ ...NOTO, as: ['Film'] }], options);
const bad = `<p style="${BAD}">${JA}</p>`;
const frame = (src: string): string => `<iframe src="${src.replaceAll('"', '&quot;')}"></iframe>`;

describe('違う書体の字を見つける', () => {
  const cases: [name: string, body: () => string][] = [
    ['ふつうの字', () => bad],
    [
      'shadow root の中',
      () =>
        `<div id="h"></div><script>h.attachShadow({ mode: 'open' }).innerHTML = '${bad}'</script>`,
    ],
    ['同じサイトの枠', () => frame(pages.at(bad))],
    ['別のサイトの枠', () => frame(pages.elsewhere(bad))],
    [
      '::before',
      () => `<style>p::before { content: "${JA}"; ${BAD} }</style><p style="${GOOD}"></p>`,
    ],
    ['入力欄の値', () => `<input style="${BAD}" value="${JA}">`],
    ['placeholder', () => `<input style="${BAD}" placeholder="${JA}">`],
    ['select', () => `<select style="${BAD}"><option>${JA}</option></select>`],
    ['SVG', () => `<svg><text y="20" style="${BAD}">${JA}</text></svg>`],
    ['英字だけ', () => `<p style="${BAD}">Hello</p>`],
    ['長い英字の中の 1 字', () => `<p style="${BAD}">Hello, hello world 直</p>`],
  ];
  test.concurrent.each(cases)('%s', async (_, body) => {
    expect(await look(await noto(), body())).toContain('決めた書体でない字がある');
  });
});

test.concurrent('止めるとき、字と書体の名前を出す', async () => {
  expect(await look(await noto(), bad)).toMatch(new RegExp(`「${JA}」が \\S+`, 'u'));
});

describe('正しい画面は止めない', () => {
  test.concurrent.each([
    ['決めた書体', `<p style="${GOOD}">${JA} Hello</p>`],
    ['絵文字', `<p style="${GOOD}">完成 🎉</p>`],
    ['字の無い ::before', `<style>p::before { content: ""; ${BAD} }</style><p></p>`],
    ['画面に出ない字', `<script>const text = '${JA}';</script><p hidden>${JA}</p>`],
  ])('%s', async (_, body) => {
    expect(await look(await noto(), body)).toBe('');
  });

  test.concurrent('あとから出た字の書体が、遅れて届く', async () => {
    const [face] = await readFaces(NOTO);
    const late = (ms: number): string =>
      `<style>@font-face { font-family: Late; src: url("${pages.slow(face?.file ?? '', ms)}") }</style>`;
    const add = (page: Page): Promise<void> =>
      page.evaluate(() => {
        const line = document.createElement('p');
        line.style.fontFamily = 'Late';
        line.textContent = 'の';
        document.body.append(line);
      });
    const fonts = await noto();
    expect(await look(fonts, late(1500), add)).toBe('');
    // 1 回聞くだけで 1 秒を過ぎる、遅いパソコン
    const slowly = async (page: Page): Promise<void> => {
      await add(page);
      const context = page.context();
      const open = context.newCDPSession.bind(context);
      context.newCDPSession = async (target) => {
        await Bun.sleep(1100);
        return open(target);
      };
    };
    expect(await look(fonts, late(1500), slowly)).toBe('');
    // 待つ長さを過ぎたら止める
    expect(await look(await noto({ patience: 100 }), late(30_000), add)).toContain('「の」が');
  }, 20_000);

  test.concurrent('同じ名前で範囲の違う書体を、画面が先に足している', async () => {
    const [face] = await readFaces(NOTO);
    const own = `<style>@font-face { font-family: Film; font-weight: 400 700; src: url("${pages.slow(face?.file ?? '', 0)}"); unicode-range: U+306E }</style>`;
    const body = `${own}<p style="${GOOD}">${JA}</p>`;
    // 太さの範囲が違うと、Chrome は片方にしか字を探さない
    expect(await look(await noto(), body)).toContain(JA);
    const same = await filmFonts([{ ...NOTO, as: ['Film'], weight: '400 700' }]);
    expect(await look(same, body)).toBe('');
  });
});

describe('調べ方を変える', () => {
  test.concurrent('スクリプトの動かない枠を飛ばす', async () => {
    const body = `<iframe sandbox srcdoc="${bad.replaceAll('"', '&quot;')}"></iframe>`;
    expect(await look(await noto(), body)).toContain(JA);
    const skipFrame = (url: string): boolean => url.startsWith('about:');
    expect(await look(await noto({ skipFrame }), body)).toBe('');
  });

  test.concurrent('英数字は、ウェブフォントを指定した所だけ見る', async () => {
    const fonts = await noto({ latin: ['Brand'] });
    expect(await look(fonts, `<p style="${BAD}">Hello 12 →</p>`)).toBe('');
    expect(await look(fonts, `<p style="${BAD}">Hello ${JA}</p>`)).toContain(JA);
    // @font-face ごと抜けている
    expect(await look(fonts, `<p style="font-family: 'Brand', sans-serif">Hello</p>`)).toContain(
      'Hello',
    );
    expect(await look(fonts, `<p style="font-family: 'Brand', sans-serif">→ ←</p>`)).toBe('');
    expect(await look(fonts, `<pre style="${BAD}">a    b    c</pre>`)).toBe('');
    // 画面が自分で足したウェブフォントが読めない
    const broken = '<style>@font-face { font-family: Own; src: url("/none.woff2") }</style>';
    expect(await look(fonts, `${broken}<p style="font-family: Own">Hi</p>`)).toContain('「Hi」');
  }, 20_000);
});

describe('書体を足す', () => {
  test.concurrent('書体と分かるアドレスで配る', async () => {
    const asked: string[] = [];
    const listen = (page: Page): Promise<unknown> => {
      page.on('request', (request) => asked.push(new URL(request.url()).pathname));
      return page.reload();
    };
    expect(await look(await noto(), `<p style="${GOOD}">${JA}</p>`, listen)).toBe('');
    const files = asked.filter((path) => path !== '/');
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((path) => !/^\/\d+\.woff2$/u.test(path))).toEqual([]);
  });

  test.concurrent('画面の CSS が書いている名前に当て、枠の中にも足す', async () => {
    const line = `<p style="font-family: 'Hiragino Sans', sans-serif">${JA}</p>`;
    const fonts = await filmFonts([{ ...NOTO, as: ['Hiragino Sans'] }]);
    const body = `${line}${frame(pages.at(line))}${frame(pages.elsewhere(line))}<iframe srcdoc="${line.replaceAll('"', '&quot;')}"></iframe>`;
    expect(await look(fonts, body)).toBe('');
  });

  test.concurrent('context に足すと、あとから開くページにも足す', async () => {
    const context = await browser.newContext();
    const fonts = await noto();
    await fonts.into(context);
    const page = await context.newPage();
    await page.goto(pages.at(`<p style="${GOOD}">${JA}</p>${frame(pages.at(bad))}`));
    expect(await fonts.check(page).catch(String)).toContain('決めた書体でない');
    await page.goto(pages.at(`<p style="${GOOD}">${JA}</p>`));
    expect(await fonts.check(page).catch(String)).toBeUndefined();
    await context.close();
  });

  test.concurrent('指定の無い要素の書体を、CSS で決める', async () => {
    const body = '<button>押す</button>';
    expect(await look(await noto(), body)).toContain('押す');
    expect(await look(await noto({ css: `button { ${GOOD} }` }), body)).toBe('');
  });

  test.concurrent('埋め込むと、電波を切ったあとに出た字にも効く。渡していない字は止まる', async () => {
    const cut = (text: string) => async (page: Page) => {
      await page.context().setOffline(true);
      await page.evaluate((shown) => {
        const inner = document.createElement('iframe');
        inner.srcdoc = `<p style="font-family: Film">${shown}</p>`;
        document.body.append(inner);
        return new Promise((resolve) => {
          inner.addEventListener('load', resolve);
        }).then(() => undefined);
      }, text);
    };
    const fonts = await noto({ embed: JA });
    expect(await look(fonts, '', cut(JA))).toBe('');
    expect(await look(fonts, '', cut('漢'))).toContain('漢');
  });
});
