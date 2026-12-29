/** 字幕を出して読み上げ、台本の `|` の所に操作を合わせる。字幕の見た目は、使う側が決める。 */
import type { Page } from '@playwright/test';

import type { Beat } from './hand';
import { secondsOf, type Sound } from './sound';
import type { Speech, Voice } from './speech';

export type SayOptions = {
  page: Page;
  /** 字幕を画面に出す。渡る文に `|` は無い */
  show: (words: string) => Promise<unknown>;
  /** 読み上げる声。省くと、読むのにかかる時間だけ字幕を見せる */
  voice?: Voice;
  /** 音を鳴らし始める。録画なら `recording.play` */
  play?: (sound: Sound) => unknown;
  /** 字幕を出したあとと、`actions` のあとに呼ぶ。`fonts.check` を渡す */
  check?: (page: Page) => Promise<void>;
  /** 声が無いとき、字幕を見せる長さ（ミリ秒） */
  reading?: (words: string) => number;
};

export type Narrator = {
  /**
   * 字幕を出して読み上げる。`|` の所で操作をする書き方は 2 つある。
   *
   * - `say('ここを|押すと、|開きます', press, look)`: `|` と同じ数の動きを渡す。`|` を読むときに 1 つずつ始め、
   *   読み終わりと動きの終わりの両方を待つ
   * - `say('ここを|押すと開きます')` のあとに `hand.click(...)`: `|` があれば読み終わりを待たずに進み、手（`beat` を
   *   渡した `createHand`）が `|` に合わせて押す。`|` が無ければ、読み終わるまで待つ
   */
  say: (text: string, ...actions: (() => Promise<unknown>)[]) => Promise<void>;
  /** 話し終わるのを待つ */
  quiet: () => Promise<void>;
  /** `createHand` に渡す。言葉に合わせて手を動かす */
  beat: Beat;
};

/** 読み上げが終わってから、次に動くまでの間（ミリ秒） */
const BREATH = 350;
/** 言葉より、これだけ遅れて操作したら知らせる（ミリ秒）。台本の `|` が早すぎる */
const LATE = 300;
const SHORTEST = 1400;
/** 漢字やかなは、1 文字の中身が多い */
const DENSE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;

/** 声が無いときに、字幕を読むのにかかる時間（ミリ秒） */
export function readingTime(words: string): number {
  const dense = words.match(DENSE)?.length ?? 0;
  return Math.max(SHORTEST, dense * 110 + (words.length - dense) * 45);
}

export function createNarrator({
  page,
  show,
  voice,
  play,
  check,
  reading = readingTime,
}: SayOptions): Narrator {
  /** いま話している文と、まだ操作していない `|` の時刻（`Date.now()` の値） */
  let talk: { cues: number[]; ends: number; words: string } = { cues: [], ends: 0, words: '' };
  const until = (time: number): Promise<void> =>
    page.waitForTimeout(Math.max(0, time - Date.now()));
  const quiet = (): Promise<void> => until(talk.ends);
  const done = (due: number): void => {
    const late = Date.now() - due;
    if (late > LATE) console.warn(`操作が言葉より ${String(late)} ミリ秒遅い: ${talk.words}`);
  };

  /** 読み始めて、`|` の時刻と読み終わりを決める */
  const speak = async (
    text: string,
    words: string,
    speech: Speech | undefined,
  ): Promise<typeof talk> => {
    if (speech === undefined) {
      const length = reading(words);
      const parts = text.split('|');
      const began = Date.now();
      const cues = parts.slice(0, -1).map((_, index) => {
        const before = parts.slice(0, index + 1).join('').length;
        return began + (before / words.length) * length;
      });
      return { cues, ends: began + length, words };
    }
    const { sound, cues } = speech;
    await play?.(sound);
    const began = Date.now();
    return {
      cues: cues.map((at) => began + at * 1000),
      ends: began + secondsOf(sound) * 1000 + BREATH,
      words,
    };
  };

  return {
    quiet,
    beat: { next: () => talk.cues.shift(), done },
    async say(text, ...actions) {
      const words = text.replaceAll('|', '');
      const marks = text.length - words.length;
      if (actions.length > 0 && actions.length !== marks)
        throw new Error(
          `「|」が ${String(marks)} か所、動きが ${String(actions.length)} つ: ${text}`,
        );
      // 字幕を出してから作ると、その分だけ声が遅れる。前の文を話しているあいだに作る
      const [speech] = await Promise.all([voice?.(text), quiet()]);
      if (talk.cues.length > 0) console.warn(`操作しなかった「|」がある: ${talk.words}`);
      await show(words);
      await check?.(page);
      talk = await speak(text, words, speech);
      if (actions.length === 0) {
        // 声が無いときは、字幕を読み終わるまで待ってから動かす
        if (voice === undefined) talk.cues = [];
        if (talk.cues.length === 0) await quiet();
        return;
      }
      const cues = talk.cues.splice(0);
      await actions.reduce(async (before, action, index) => {
        await before;
        const due = cues[index] ?? 0;
        await until(due);
        done(due);
        await action();
      }, Promise.resolve());
      await check?.(page);
      await quiet();
    },
  };
}
