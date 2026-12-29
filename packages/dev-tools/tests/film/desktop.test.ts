/** 本物の X サーバーで、窓を開き、マウスとキーで動かし、ページに流して撮る。Linux だけ。 */
import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { openDesktop, type Desktop } from '../../src/film';
import { notoSansJp } from '../../src/film/desktopFonts';
import { openBrowser } from './browser';

const font = {
  family: 'Noto Sans JP',
  files: [
    fileURLToPath(
      import.meta
        .resolve('@fontsource-variable/noto-sans-jp/files/noto-sans-jp-latin-wght-normal.woff2'),
    ),
  ],
};
/** ページの真ん中の色 */
const PIXEL = `(() => {
  const live = document.querySelector('img');
  const canvas = document.createElement('canvas');
  canvas.width = live.naturalWidth; canvas.height = live.naturalHeight;
  const pen = canvas.getContext('2d'); pen.drawImage(live, 0, 0);
  return [canvas.width, canvas.height, ...pen.getImageData(5, 5, 1, 1).data];
})()`;

const onLinux = process.platform === 'linux';
let folder: string;
let desktop: Desktop;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'desktop-'));
  if (onLinux)
    desktop = await openDesktop({
      size: { width: 640, height: 400 },
      font,
      patience: 3000,
      background: ['#ff0000', '#ff0000'],
    });
});
afterAll(async () => {
  if (onLinux) await desktop.close();
  await rm(folder, { recursive: true });
});

test.if(onLinux)(
  '窓を開いて置き、打って、閉じる',
  async () => {
    const title = 'メモ (1) [a+b]';
    desktop.start('xterm', '-u8', '-T', title, '-e', 'read -r line; echo "$line" > typed.txt; cat');
    const window = await desktop.waitForWindow(title);
    await desktop.place(window, { x: 100, y: 50 }, { width: 400, height: 200 });
    const { x, y } = await desktop.placeOf(window);
    // 枠の分だけ、中にずれる
    expect(x).toBeGreaterThanOrEqual(100);
    expect(x).toBeLessThan(110);
    expect(y).toBeGreaterThan(50);
    expect(y).toBeLessThan(100);
    // もうその大きさでも、終わる
    await desktop.place(window, { x: 100, y: 50 }, { width: 400, height: 200 });
    await desktop.moveTo({ x: 300, y: 200 });
    await desktop.click();
    await desktop.type('');
    await desktop.type('牛乳を買う abc');
    await desktop.key('Return');
    await Bun.sleep(300);
    expect(await Bun.file(join(desktop.folder, 'typed.txt')).text()).toBe('牛乳を買う abc\n');
    await expect(desktop.waitForClose(title)).rejects.toThrow('の窓が閉じない');
    await desktop.key('ctrl+d');
    await desktop.waitForClose(title);
  },
  30_000,
);

test.if(onLinux)(
  '絵を撮り、ページに流す',
  async () => {
    const picture = join(folder, 'desktop.png');
    await desktop.screenshot(picture);
    expect(await Bun.$`identify -format ${'%w,%h,%[pixel:p{5,5}]'} ${picture}`.text()).toMatch(
      /^640,400,(?:red|s?rgba?\(255,0,0)/u,
    );
    const server = Bun.serve({
      port: 0,
      idleTimeout: 0,
      fetch: (request) =>
        request.url.endsWith('/live')
          ? desktop.stream()
          : new Response('<img src="/live">', { headers: { 'content-type': 'text/html' } }),
    });
    const browser = await openBrowser();
    const page = await browser.newPage();
    await page.goto(server.url.href, { waitUntil: 'commit' });
    await page.waitForFunction(() => (document.querySelector('img')?.naturalWidth ?? 0) > 0);
    const [width, height, red = 0, green = 255] = await page.evaluate<number[]>(PIXEL);
    expect([width, height]).toEqual([640, 400]);
    expect(red).toBeGreaterThan(230);
    expect(green).toBeLessThan(30);
    await browser.close();
    await server.stop(true);
  },
  30_000,
);

test.if(onLinux)('知らないキーは落とす', async () => {
  await expect(desktop.key('Nope')).rejects.toThrow('Nope というキーは無い');
});

test.if(onLinux)(
  'いま使っている画面には出さない。終わらないアプリも止めて、片づける',
  async () => {
    process.env['WAYLAND_DISPLAY'] = 'wayland-9';
    const other = await openDesktop({ size: { width: 320, height: 200 }, font });
    delete process.env['WAYLAND_DISPLAY'];
    other.start(
      'sh',
      '-c',
      `trap '' TERM; echo "[$WAYLAND_DISPLAY] $GDK_BACKEND" > env.txt; while :; do sleep 0.1; done`,
    );
    await Bun.sleep(500);
    expect(await Bun.file(join(other.folder, 'env.txt')).text()).toBe('[] x11\n');
    await other.close();
    expect(await readdir(join(other.folder, '..')).catch(() => 'なし')).toBe('なし');
  },
  30_000,
);

test.if(onLinux)('開けなければ、X サーバーも置いたファイルも残さない', async () => {
  const left = async (): Promise<string[]> => {
    const names = await readdir(tmpdir());
    return names.filter((name) => name.startsWith('dev-tools-desktop-'));
  };
  const before = await left();
  const files = [join(folder, 'none.ttf')];
  await expect(openDesktop({ font: { family: 'None', files } })).rejects.toThrow('none.ttf');
  expect(await left()).toEqual(before);
});

test.if(onLinux)('道具か言語が無ければ、開く前に止める', async () => {
  await expect(openDesktop({ locale: 'xx_XX.UTF-8', font })).rejects.toThrow('xx_XX.UTF-8 が');
  const which = spyOn(Bun, 'which').mockReturnValue(null);
  await expect(openDesktop({ font })).rejects.toThrow(
    'apt install xvfb openbox xdotool imagemagick',
  );
  which.mockRestore();
});

test('書体は、中身を確かめてから置く', async () => {
  const { preconnect } = fetch;
  const answer = (body: string, status: number) =>
    Object.assign(() => Promise.resolve(new Response(body, { status })), { preconnect });
  const get = spyOn(globalThis, 'fetch');
  get.mockImplementation(answer('違うもの', 200));
  await expect(notoSansJp(folder)).rejects.toThrow('前に確かめた物と違う');
  get.mockImplementation(answer('', 404));
  await expect(notoSansJp(folder)).rejects.toThrow('404');
  get.mockRestore();
});
