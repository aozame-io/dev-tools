/** 画面の字が、読ませた書体で描かれたかを Chrome に聞く。 */
import type { CDPSession, Page } from '@playwright/test';

import { allowedIn, extraSpaces, firstFamily, quoted, writtenIn, type Written } from './written';

export type CheckOptions = {
  /**
   * 英数字と記号の調べ方。既定の `all` は、日本語などと同じく全部調べる。
   *
   * 英数字をパソコンの書体（`system-ui`）で出すと決めた所がある画面では、英数字を出すウェブフォントの名前を並べる。
   * `font-family` の先頭が、その名前か、画面が `@font-face` で足した書体の所だけ、英数字を調べる。記号は調べない。
   * 名前を並べるのは、`@font-face` ごと抜けたときにも気づくため
   */
  latin?: 'all' | readonly string[];
  /** true を返したアドレスの枠は調べない。スクリプトの動かない枠には、書体を足せない */
  skipFrame?: (url: string) => boolean;
  /** 読み込み中の書体を待つ長さ（ミリ秒）。既定は 15 秒 */
  patience?: number;
};

/** 絵文字は、どのパソコンでも、入っている書体（Noto Color Emoji、Apple Color Emoji など）で写してよい */
const EMOJI = /emoji/iu;
/** 読み終わってから、描き直されるのを待つ長さ（ミリ秒） */
const REDRAW = 1000;
/** そのあいだに、少なくとも聞き直す回数。遅いパソコンでは、1 回聞くだけで `REDRAW` を過ぎる */
const TRIES = 5;

/** 答えられなければ `otherwise` */
async function orElse<T>(asked: Promise<T>, otherwise: T): Promise<T> {
  try {
    return await asked;
  } catch {
    return otherwise;
  }
}

/** 枠に聞く。閉じた枠と、スクリプトの動かない枠（聞いても答えない）は `otherwise` にする */
function askFrames<T>(page: Page, question: () => T, otherwise: T): Promise<T[]> {
  const waited = async (): Promise<T> => {
    await Bun.sleep(500);
    return otherwise;
  };
  return Promise.all(
    page
      .frames()
      .map((frame) => Promise.race([orElse<T>(frame.evaluate<T>(question), otherwise), waited()])),
  );
}

/** 英字を受け持つウェブフォントの名前。範囲を書いていないか、基本の英字から始まるもの */
async function latinFamilies(page: Page, named: readonly string[]): Promise<Set<string>> {
  const found = await askFrames<string[]>(
    page,
    () =>
      [...document.fonts]
        .filter(({ unicodeRange }) => /^U\+(?:0|20)-/iu.test(unicodeRange))
        .map(({ family }) => family.replaceAll(/^["']|["']$/gu, '')),
    [],
  );
  return new Set([...named, ...found.flat()]);
}

type Asked = { skipFrame: (url: string) => boolean; latin: 'all' | ReadonlySet<string> };

async function strangersIn(session: CDPSession, { latin, skipFrame }: Asked): Promise<string[]> {
  await session.send('DOM.enable');
  await session.send('CSS.enable');
  const { root } = await session.send('DOM.getDocument', { depth: -1, pierce: true });
  const strange = async ({ nodeId, styleId, text }: Written): Promise<string[]> => {
    const { fonts } = await session.send('CSS.getPlatformFontsForNode', { nodeId });
    const local = fonts.filter((font) => !font.isCustomFont && !EMOJI.test(font.familyName));
    if (local.length === 0) return [];
    const { computedStyle } = await session.send('CSS.getComputedStyleForNode', {
      nodeId: styleId,
    });
    const styleOf = (property: string): string =>
      computedStyle.find(({ name }) => name === property)?.value ?? '';
    const shown = text ?? quoted(styleOf('content'));
    if (latin !== 'all') {
      // どの字がどの書体かは答えない。出てもよい字の数を超えた分は、出てはいけない字
      const glyphs = local.reduce((sum, { glyphCount }) => sum + glyphCount, 0);
      const spaces = styleOf('white-space-collapse') === 'collapse' ? 0 : extraSpaces(shown);
      const allowed = allowedIn(shown, latin.has(firstFamily(styleOf('font-family'))));
      if (shown === '' || glyphs <= allowed + spaces) return [];
    }
    const names = local.map((font) => font.familyName).join('・');
    return [`「${shown.trim().slice(0, 30)}」が ${names}`];
  };
  const found = await Promise.all(
    // 調べている間に描き直された要素は、もう無い
    writtenIn(root, skipFrame).map((written) => orElse(strange(written), [])),
  );
  return found.flat();
}

/** ページと、別のサイトの枠。別のサイトの枠は別のプロセスで動き、ページの木からは中が見えない */
async function sessionsOf(page: Page, skipFrame: (url: string) => boolean): Promise<CDPSession[]> {
  const context = page.context();
  const inside = await Promise.all(
    page
      .frames()
      .filter((frame) => frame !== page.mainFrame() && !skipFrame(frame.url()))
      // 同じプロセスの枠は断られる。ページと一緒に見る
      .map((frame) => orElse(context.newCDPSession(frame), undefined)),
  );
  return [await context.newCDPSession(page), ...inside.filter((one) => one !== undefined)];
}

/** 読み込み中の書体は、パソコンの書体として答えが返る。出そろうまで聞き直す */
export async function checkFonts(
  page: Page,
  { latin = 'all', skipFrame = () => false, patience = 15_000 }: CheckOptions = {},
): Promise<void> {
  const last = Date.now() + patience;
  const addresses = (): string[] => page.frames().map((frame) => frame.url());
  const ask = async (until: number, tries: number): Promise<string[]> => {
    // 聞き終わった時刻で見ると、読み込み中や開きかけだった答えのまま、聞き直さずに終わる
    const late = Date.now() > last || (Date.now() > until && tries <= 0);
    const before = addresses();
    const asked = { skipFrame, latin: latin === 'all' ? latin : await latinFamilies(page, latin) };
    // 聞き直す間に、枠が増えることがある
    const sessions = await sessionsOf(page, skipFrame);
    const found = await Promise.all(sessions.map((session) => strangersIn(session, asked)));
    // 調べている間に閉じた枠は、もう切れている
    await Promise.all(sessions.map((session) => orElse(session.detach(), undefined)));
    // 開きかけの枠（アドレスが無い）には、中身がまだ無い。調べている間に開いた枠も、見落としている
    const moved = before.includes('') || before.join('\n') !== addresses().join('\n');
    if ((found.flat().length === 0 && !moved) || late) return found.flat();
    await page.waitForTimeout(50);
    const loading = await askFrames(page, () => document.fonts.status === 'loading', false);
    return loading.includes(true) ? ask(Date.now() + REDRAW, TRIES) : ask(until, tries - 1);
  };
  const found = await ask(Date.now() + REDRAW, TRIES);
  if (found.length > 0)
    throw new Error(`決めた書体でない字がある（font-family を見る）:\n${found.join('\n')}`);
}
