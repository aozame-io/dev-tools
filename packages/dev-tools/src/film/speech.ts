/** 文を読み上げた音と、台本の `|` を読む時刻を作る。声の用意は voice.ts。 */
import type { Speaker } from 'chibi-runtime/tts';

import type { Sound } from './sound';

/** 読み間違える言葉と、その読み（カタカナ。`'` は声が下がる所）。例: `['Najimu', "ナジ'ム"]` */
export type Readings = readonly (readonly [word: string, reading: string])[];

/** 読み上げた音と、台本の `|` を読む時刻（音の頭からの秒） */
export type Speech = { sound: Sound; cues: number[] };

/**
 * 文を読み上げる。`|` は読まずに、そこを読む時刻を返す。
 *
 * 録画と同じスレッドで長く計算すると、そのあいだの動きが止まって写る。時間のかかる声は、別のスレッドで作って Promise で返す
 */
export type Voice = (text: string) => Speech | Promise<Speech>;

/** 数字の前後の空きを詰める。空いていると「1 つ」を「イチ ツ」と読む */
const forReading = (text: string): string => text.replaceAll(/(?<=\d) | (?=\d)/gu, '');

/** 文の頭を読むのに要る音の数。後ろの 2 つは、文の終わりの印 */
function soundsIn(speaker: Speaker, start: string, readings: Readings): number {
  const read: unknown = JSON.parse(
    speaker.reader.read_layer1_with_words(start.normalize('NFKC'), readings),
  );
  const symbols: unknown = read instanceof Object ? Reflect.get(read, 'symbols') : undefined;
  return Array.isArray(symbols) ? Math.max(0, symbols.length - 2) : 0;
}

export function voiceOf(
  speaker: Speaker,
  voice: string,
  readings: Readings,
): (text: string) => Speech {
  return (text) => {
    const parts = forReading(text).split('|');
    const words = parts.join('');
    const timings: { sentence: string; frames: number[] }[] = [];
    const { audio, sampleRate } = speaker.speak(words, {
      voice,
      words: readings,
      durations(timing) {
        timings.push(timing);
        return timing.frames;
      },
    });
    const cues = parts.slice(0, -1).map((_, index) => {
      const before = parts.slice(0, index + 1).join('').length;
      let from = 0;
      let frames = 0;
      // 印のある文までは文の長さを足し、その文の中は、印までの音の長さを足す
      timings.some((timing) => {
        const inside = before <= from + timing.sentence.length;
        const count = inside
          ? soundsIn(speaker, words.slice(from, before), readings)
          : timing.frames.length;
        frames += timing.frames.slice(0, count).reduce((sum, frame) => sum + frame, 0);
        from += timing.sentence.length;
        return inside;
      });
      return (frames * speaker.frameMs) / 1000;
    });
    return { sound: { samples: audio, rate: sampleRate }, cues };
  };
}
