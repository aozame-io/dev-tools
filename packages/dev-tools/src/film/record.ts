/**
 * 開いているページを撮って MP4（H.264）にする。
 *
 * Playwright が画面の変わるたびに渡すこまをためて、ffmpeg で並べる。Playwright が自分で書く MP4 は AV1 で、
 * 少し前の iPhone や Mac の Safari で再生できず、声も入れられない。
 */
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import type { Page } from '@playwright/test';

import { drawCover } from './page/cover';
import { filmTime, LONGEST, mix, toWav, type Sound } from './sound';

/** 最後のこまを、少なくともこれだけ見せる（秒） */
const HOLD = 1.2;

export type RecordOptions = {
  /** ffmpeg の場所。省くと PATH から探す */
  ffmpeg?: string;
};

export type SaveOptions = {
  /** 動画の幅（ピクセル）。省くと、撮った大きさのまま */
  width?: number;
  /** 画質（x264 の CRF）。小さいほどきれいで大きい。既定は 28 */
  crf?: number;
  /** 声の 1 秒あたりの大きさ。既定は `96k` */
  audio?: string;
};

export type Recording = {
  /** いまの所に音を入れる */
  play: (sound: Sound) => void;
  /** 撮るのをやめて、`file` に MP4 を書く */
  save: (file: string, options?: SaveOptions) => Promise<void>;
  /** 書かずに、撮るのをやめる。途中でつまずいたときも、同じページで次を撮る前に呼ぶ */
  stop: () => Promise<void>;
};

function findFfmpeg(given: string | undefined): string {
  const found = given ?? Bun.which('ffmpeg');
  if (found === null)
    throw new Error(
      'ffmpeg が無い（macOS なら brew install ffmpeg、Ubuntu なら apt install ffmpeg）',
    );
  return found;
}

/** こまは画面が変わったときだけ来る。次のこままでの長さを付けて並べる（ffmpeg の concat の書き方） */
export function frameList(frames: readonly { at: number }[], ended: number): string {
  const lines = frames.flatMap(({ at }, index) => {
    const next = frames[index + 1]?.at ?? Math.max(at + HOLD, ended);
    return [
      `file '${String(index)}.jpg'`,
      `duration ${Math.max(0, Math.min(next - at, LONGEST)).toFixed(4)}`,
    ];
  });
  // concat は、最後のこまの長さを読まない。同じこまをもう 1 度置く
  return [...lines, `file '${String(frames.length - 1)}.jpg'`].join('\n');
}

/** 膜をかける。別のページへ移っても、かけ直す。答えは、膜を外す関数 */
async function cover(page: Page): Promise<() => Promise<void>> {
  const draw = async (on: boolean): Promise<void> => {
    try {
      await page.evaluate(drawCover, on);
    } catch {
      // 移っている途中か、もう閉じたページ
    }
  };
  const again = (): void => {
    void draw(true);
  };
  page.on('domcontentloaded', again);
  await draw(true);
  return () => {
    page.off('domcontentloaded', again);
    return draw(false);
  };
}

export async function startRecording(
  page: Page,
  { ffmpeg }: RecordOptions = {},
): Promise<Recording> {
  // 撮り終わってから気づかないように、先に確かめる
  const program = findFfmpeg(ffmpeg);
  const size = page.viewportSize();
  if (size === null) throw new Error('画面の大きさ（viewport）が決まっていないページは撮れない');
  /** こまの JPEG と、撮られた時刻（秒） */
  const frames: { data: Buffer; at: number }[] = [];
  /** 入れる音と、鳴らし始めた時刻（秒） */
  const sounds: { sound: Sound; at: number }[] = [];
  const uncover = await cover(page);
  const stop = async (): Promise<void> => {
    await page.screencast.stop();
    await uncover();
  };
  await page.screencast.start({
    // 省くと 800×800 に縮む
    size,
    quality: 92,
    onFrame({ data, timestamp }) {
      frames.push({ data, at: timestamp / 1000 });
    },
  });
  return {
    play(sound) {
      sounds.push({ sound, at: Date.now() / 1000 });
    },
    async save(file, { width, crf = 28, audio = '96k' } = {}) {
      // 止まっている間はこまが来ないので、最後のこまは、ここまで見せていたことにする
      const ended = Date.now() / 1000;
      await stop();
      if (frames.length === 0) throw new Error(`1 こまも撮れていない: ${file}`);
      const work = await mkdtemp(join(tmpdir(), 'dev-tools-film-'));
      try {
        await Promise.all(
          frames.map(({ data }, index) => Bun.write(join(work, `${String(index)}.jpg`), data)),
        );
        const list = join(work, 'frames.txt');
        await Bun.write(list, frameList(frames, ended));
        const track = join(work, 'sound.wav');
        const placed = sounds.map(({ sound, at }) => ({ sound, at: filmTime(frames, at) }));
        if (placed.length > 0) await Bun.write(track, toWav(mix(placed)));
        const heard = placed.length > 0 ? ['-i', track, '-c:a', 'aac', '-b:a', audio] : ['-an'];
        // H.264 は、縦も横も偶数でないと書けない
        const scale = width === undefined ? 'trunc(iw/2)*2:trunc(ih/2)*2' : `${String(width)}:-2`;
        await mkdir(dirname(file), { recursive: true });
        await Bun.$`${program} -y -loglevel error -f concat -safe 0 -i ${list} ${heard} -vf ${`fps=25,scale=${scale}`} -c:v libx264 -preset slow -crf ${crf} -pix_fmt yuv420p -movflags +faststart ${file}`;
      } finally {
        await rm(work, { recursive: true, force: true });
      }
    },
    stop,
  };
}
