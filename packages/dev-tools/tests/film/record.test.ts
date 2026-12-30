/** 本物の Chrome と ffmpeg で、ページを撮って MP4 にする。 */
import { afterAll, afterEach, beforeAll, beforeEach, expect, spyOn, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';

import type { Browser, Page } from '@playwright/test';

import { createHand, createNarrator, showPointer, startRecording } from '../../src/film';
import { readingTime } from '../../src/film/say';
import { openWorker } from '../../src/film/voice';
import { openBrowser, servePages, type Pages } from './browser';

const SIZE = { width: 640, height: 360 };
const START = { x: 10, y: 10 };
let browser: Browser;
let pages: Pages;
let folder: string;
let page: Page;
beforeAll(async () => {
  browser = await openBrowser();
  pages = servePages();
  folder = await mkdtemp(join(tmpdir(), 'record-'));
});
afterAll(async () => {
  await browser.close();
  await pages.stop();
  await rm(folder, { recursive: true });
});
beforeEach(async () => {
  page = await browser.newPage({ viewport: SIZE });
});
afterEach(() => page.close());

const tone = (seconds: number) => ({
  samples: Float32Array.from({ length: 24_000 * seconds }, (_, at) => Math.sin(at / 10) / 2),
  rate: 24_000,
});
const probe = async (file: string): Promise<string[]> => {
  const out =
    await Bun.$`ffprobe -v error -show_entries stream=codec_name,width,height:format=duration -of csv=p=0 ${file}`.text();
  return out.trim().split('\n');
};

test('動く画面を、声と一緒に H.264 の MP4 にする', async () => {
  await page.goto(pages.at('<p>始まり</p>'));
  const recording = await startRecording(page);
  await page.waitForTimeout(300);
  recording.play(tone(1));
  await page.evaluate(() => {
    document.body.style.background = 'red';
  });
  await page.waitForTimeout(1200);
  const file = join(folder, 'ja/one.mp4');
  await recording.save(file);
  const [video = '', sound, length] = await probe(file);
  expect(video).toBe('h264,640,360');
  expect(sound).toBe('aac');
  expect(Number(length)).toBeGreaterThan(1.3);
  expect(Number(length)).toBeLessThan(3);
});

test('途中でやめても、同じページで次を撮れる。幅を縮め、声が無ければ音を入れない', async () => {
  await page.goto(pages.at('<p>始まり</p>'));
  const stopped = await startRecording(page);
  await stopped.stop();
  const recording = await startRecording(page);
  await page.evaluate(() => {
    document.body.style.background = 'blue';
  });
  await page.waitForTimeout(200);
  const file = join(folder, 'two.mp4');
  await recording.save(file, { width: 320, crf: 31 });
  const [video, ...rest] = await probe(file);
  expect(video).toBe('h264,320,180');
  // 長さだけ。音は無い
  expect(rest).toHaveLength(1);
});

test('ffmpeg が無い、大きさが決まっていない、なら撮り始めない', async () => {
  const which = spyOn(Bun, 'which').mockReturnValue(null);
  await expect(startRecording(page)).rejects.toThrow('ffmpeg が無い');
  which.mockRestore();
  const free = await browser.newPage({ viewport: null });
  await expect(startRecording(free)).rejects.toThrow('viewport');
  await free.close();
});

const BOXES = `<style>* { margin: 0 } iframe { position: absolute; border: 0; left: 100px; top: 50px }</style>
<button style="position: absolute; left: 20px; top: 20px; width: 40px; height: 20px">押す</button><input>`;

test('矢印が、枠の中の枠でも、マウスに付いていく', async () => {
  await showPointer(page, 20);
  const inner = pages.at(
    '<style>* { margin: 0 } iframe { position: absolute; border: 0; left: 30px; top: 20px }</style><iframe></iframe>',
  );
  await page.goto(pages.at(`${BOXES}<iframe src="${inner}"></iframe>`));
  const placed = (): Promise<string> =>
    page.locator('#film-pointer').evaluate((pointer) => pointer.style.transform);
  const hand = createHand(page, { start: START, speed: 4 });
  await hand.moveTo({ x: 80, y: 30 });
  expect(await placed()).toBe('translate(80px, 30px)');
  await hand.moveTo({ x: 160, y: 90 });
  expect(await placed()).toBe('translate(160px, 90px)');
});

test('手で押す、打つ、引きずる', async () => {
  await page.goto(pages.at(BOXES));
  await page.evaluate(() => {
    ['pointerdown', 'pointerup'].forEach((kind) => {
      addEventListener(kind, (event) => {
        if (!(event instanceof PointerEvent)) return;
        document.title += `${kind} ${String(event.clientX)},${String(event.clientY)};`;
      });
    });
  });
  const hand = createHand(page, { start: START, speed: 4 });
  await hand.click(page.locator('button'));
  await hand.drag([]);
  await hand.drag([
    { x: 100, y: 100 },
    { x: 120, y: 110 },
  ]);
  expect(await page.title()).toBe(
    'pointerdown 40,30;pointerup 40,30;pointerdown 100,100;pointerup 120,110;',
  );
  await page.locator('input').focus();
  await hand.type('abc');
  await hand.pause(20);
  expect(await page.locator('input').inputValue()).toBe('abc');
  page.setDefaultTimeout(200);
  await expect(hand.click(page.locator('style'))).rejects.toThrow();
  await page.close();
});

test('声の `|` に合わせて、手で押す', async () => {
  await page.goto(pages.at(BOXES));
  const shown: string[] = [];
  const narrator = createNarrator({
    page,
    show: (words) => Promise.resolve(shown.push(words)),
    voice: () => ({ sound: tone(1), cues: [0.6] }),
  });
  const hand = createHand(page, { start: START, beat: narrator.beat });
  const began = Date.now();
  await narrator.say('ここを|押します');
  // `|` があれば、読み終わりを待たない
  expect(Date.now() - began).toBeLessThan(400);
  await hand.click(page.locator('button'));
  expect(Date.now() - began).toBeGreaterThanOrEqual(600);
  await narrator.quiet();
  expect(Date.now() - began).toBeGreaterThanOrEqual(1300);
  expect(shown).toEqual(['ここを押します']);
});

test.each([
  ['ふつうの画面', 'show'],
  ['showModal で開いた画面', 'showModal'],
])(
  '描き直す範囲が途中で変わっても、こまが抜けない（%s）',
  async (_name, open) => {
    const times: number[] = [];
    const start = page.screencast.start.bind(page.screencast);
    page.screencast.start = (options = {}) =>
      start({
        ...options,
        async onFrame(frame) {
          times.push(frame.timestamp);
          await options.onFrame?.(frame);
        },
      });
    const recording = await startRecording(page);
    // 撮り始めてからページを移っても効く
    await page.goto(
      pages.at(`<style>i { position: fixed; left: 0; width: 400px; height: 200px; will-change: transform }
      #b { top: 220px; height: 80px }</style><dialog id="d"><i id="a"></i><i id="b"></i></dialog>
      <script>d.${open}();
      const began = performance.now();
      const step = (now) => {
        const color = Math.floor(now / 16) % 2 ? '#e00' : '#0a0';
        a.style.background = color;
        if (now - began > 2000) b.style.background = color;
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step)</script>`),
    );
    const began = Date.now() + 200;
    await page.waitForTimeout(3000);
    await recording.stop();
    const moving = times.filter((time) => time > began);
    const gaps = moving.slice(1).map((time, index) => time - (moving[index] ?? time));
    expect(gaps.length).toBeGreaterThan(20);
    // 膜が無いと、範囲の変わった所で 250 ミリ秒より長くあく
    expect(Math.max(...gaps)).toBeLessThan(240);
    expect(await page.locator('#film-cover').count()).toBe(0);
  },
  10_000,
);

test('声を作っているあいだも、画面の動きが止まらずに写る', async () => {
  const worker = new Worker(new URL('slowVoice.ts', import.meta.url));
  const narrator = createNarrator({
    page,
    show: () => Promise.resolve(),
    voice: await openWorker(worker),
  });
  const times: number[] = [];
  await page.screencast.start({ onFrame: ({ timestamp }) => times.push(timestamp) });
  await page.setContent(
    '<style>@keyframes go { from { margin-left: 0 } to { margin-left: 300px } } p { animation: go 1.5s linear }</style><p>→</p>',
  );
  const began = Date.now();
  await narrator.say('あ');
  await page.screencast.stop();
  await worker.terminate();
  // 声を作る 500 ミリ秒のあいだにも、こまが届いている
  const moving = times.filter((time) => time > began + 100 && time < began + 500);
  expect(moving.length).toBeGreaterThan(5);
});

test('`|` ごとに動きを渡す。字幕のあとと動きのあとに、書体を調べる', async () => {
  const steps: string[] = [];
  const step = (name: string) => (): Promise<void> => {
    steps.push(name);
    return Promise.resolve();
  };
  const narrator = createNarrator({
    page,
    show: (words) => step(words)(),
    voice: () => {
      steps.push('声を作る');
      return { sound: tone(1), cues: [0.1, 0.3] };
    },
    play: () => steps.push('鳴らす'),
    check: step('調べる'),
  });
  await narrator.say('あ|い|う', step('1'), step('2'));
  expect(steps).toEqual(['声を作る', 'あいう', '調べる', '鳴らす', '1', '2', '調べる']);
  await expect(narrator.say('あ|い', step('1'), step('2'))).rejects.toThrow(
    '「|」が 1 か所、動きが 2 つ',
  );
});

test('遅れた操作と、操作しなかった `|` を知らせる', async () => {
  const warn = spyOn(console, 'warn').mockImplementation(() => undefined);
  const narrator = createNarrator({
    page,
    show: () => Promise.resolve(),
    voice: () => ({ sound: tone(0.2), cues: [0] }),
  });
  await narrator.say('あ|い');
  await narrator.say('う|え', () => Promise.resolve());
  narrator.beat.done(Date.now() - 1000);
  expect(warn.mock.calls.map(([line]) => String(line).slice(0, 9))).toEqual([
    '操作しなかった「|',
    '操作が言葉より 1',
  ]);
  warn.mockRestore();
});

test('声が無ければ、読む長さだけ見せる。`|` の動きは、文の長さで割った所で始める', async () => {
  const narrator = createNarrator({ page, show: () => Promise.resolve(), reading: () => 600 });
  const began = Date.now();
  await narrator.say('ab|cd');
  const read = Date.now() - began;
  expect(read).toBeGreaterThanOrEqual(600);
  expect(narrator.beat.next()).toBeUndefined();
  let acted = 0;
  await narrator.say('ab|cd', () => {
    acted = Date.now() - began - read;
    return Promise.resolve();
  });
  expect(acted).toBeGreaterThanOrEqual(290);
  expect(acted).toBeLessThan(560);
  expect(readingTime('ab')).toBe(1400);
  expect(readingTime('漢字'.repeat(10))).toBe(2200);
});
