/**
 * 撮る画面の書体。撮るパソコンに入っている書体に頼らず、決めた書体を読ませる。
 *
 * 日本語の書体が無いパソコン（クラウドなど）では、Chrome が何も言わずに、日本語を中国語の書体で描く。
 * 読ませるだけでは、書体の指定の書き漏れに気づけないので、撮る前と字幕を変えるたびに `check` で確かめる。
 */
import { extname } from 'node:path';

import type { BrowserContext, Frame, Page } from '@playwright/test';

import { charactersIn, checkWeights, readFaces, type Face, type FilmFont } from './faces';
import { checkFonts, type CheckOptions } from './fontCheck';
import { addFaces, type PageFonts } from './page/addFaces';

export type FontOptions = CheckOptions & {
  /**
   * 画面と字幕に出る字を全部渡すと、その字だけを抜き出して、書体を画面に埋め込む。電波を切った場面でも出る。
   * 省くと、書体のファイルを手元のサーバーから配る。抜き出すには subset-font が要る
   */
  embed?: string;
  /** どの枠にも足す CSS。書体の指定が無い要素（`button`、`code` など）に、書体を決めるときに使う */
  css?: string;
};

export type FilmFonts = {
  /** `target` で開くどの画面でも、決めた書体で出す。ページを開く前に呼ぶ */
  into: (target: BrowserContext | Page) => Promise<void>;
  /** いま見えている字に、決めた書体でないものがあれば、字と書体の名前を出して止める */
  check: (page: Page) => Promise<void>;
};

/**
 * Service Worker のある画面でも読めるように、`page.route` ではなく本物のサーバーにする。アドレスには、もとの拡張子を付ける。
 * 無いと、MSW などが書体と見分けられず、知らないリクエストとして画面に知らせる
 */
function serve(faces: readonly Face[]): string[] {
  const names = faces.map(({ file }, index) => `/${String(index)}${extname(file)}`);
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const face = faces[names.indexOf(new URL(request.url).pathname)];
      if (face === undefined) return new Response(null, { status: 404 });
      return new Response(Bun.file(face.file), {
        headers: { 'access-control-allow-origin': '*', 'cache-control': 'max-age=31536000' },
      });
    },
  });
  // 撮り終わったら、このサーバーを待たずに終わる
  server.unref();
  return names.map((name) => `url("${new URL(name, server.url).href}")`);
}

/** `text` の字だけを抜き出した書体。字が 1 つも無いファイルは空にする */
async function embedded(faces: readonly Face[], text: string): Promise<string[]> {
  const { default: subsetFont } = await import('subset-font');
  return Promise.all(
    faces.map(async ({ file, range }) => {
      const characters = charactersIn(range, text);
      if (characters === '') return '';
      const whole = Buffer.from(await Bun.file(file).bytes());
      const font = await subsetFont(whole, characters, { targetFormat: 'woff2' });
      return `url("data:font/woff2;base64,${font.toString('base64')}")`;
    }),
  );
}

/** 開いた枠にも足す。中の枠は、初めの空の文書と `window` を使い回すと、`addInitScript` が動かないことがある */
function intoFrames(page: Page, fonts: PageFonts): void {
  const add = async (frame: Frame): Promise<void> => {
    try {
      await frame.evaluate(addFaces, fonts);
    } catch {
      // 足す前に閉じた枠は、撮る画面に無い
    }
  };
  page.on('framenavigated', (frame) => {
    void add(frame);
  });
}

/** `fonts` は、同じ字があるとき後に書いた書体が先に使われる。日本語と中国語を混ぜるときは、画面の言語のものを最後に書く */
export async function filmFonts(
  fonts: readonly FilmFont[],
  { embed, css = '', ...options }: FontOptions = {},
): Promise<FilmFonts> {
  const read = await Promise.all(fonts.map(readFaces));
  const faces = read.flat();
  checkWeights(faces);
  const sources = embed === undefined ? serve(faces) : await embedded(faces, embed);
  const given: PageFonts = {
    css,
    faces: faces.flatMap(({ families, weight, style, range }, index) => {
      const source = sources[index] ?? '';
      return source === ''
        ? []
        : families.map((family) => ({ family, source, weight, style, range }));
    }),
  };
  return {
    async into(target) {
      await target.addInitScript(addFaces, given);
      if ('newPage' in target) {
        target.on('page', (page) => {
          intoFrames(page, given);
        });
      } else intoFrames(target, given);
    },
    check: (page) => checkFonts(page, options),
  };
}
