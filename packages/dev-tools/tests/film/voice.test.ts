/**
 * 声のモデルは取らずに、同じ形の偽物で、`|` の時刻と、モデルを取って残すところを試す。
 * 別のスレッドまで通して声を作るのは、tests/tools.test.ts が、固めたパッケージで確かめる。
 */
import { afterAll, beforeAll, expect, mock, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';

import type { Speaker } from 'chibi-runtime/tts';

import { voiceOf } from '../../src/film/speech';

const fetched: string[] = [];
let online = true;
await mock.module('chibi-runtime', () => ({
  resolve: (name: string) => ({
    entry: { name: name.replace(':words', '') },
    file: { file: `${name.replace(':', '-')}.bin`, size: 3 },
  }),
  fetchModel(name: string) {
    if (!online) return Promise.reject(new Error('429'));
    fetched.push(name);
    return Promise.resolve(new Uint8Array(3));
  },
}));

/** 1 文字を 1 つの音、10 ミリ秒 × 2 と数える */
const symbolsOf = (text: string): string[] => ['<bos>', ...text.split(''), '。', '<eos>'];
const given: unknown[] = [];
/** speech.ts が使う所だけの偽物 */
const speaker = {
  frameMs: 10,
  reader: {
    read_layer1_with_words: (text: string) => JSON.stringify({ symbols: symbolsOf(text) }),
  },
  speak(
    text: string,
    options: {
      voice: string;
      words: unknown;
      durations: (timing: { sentence: string; frames: number[] }) => number[];
    },
  ) {
    given.push(options.voice, options.words);
    const frames = (text.match(/[^。]+。?/gu) ?? []).flatMap((sentence) =>
      options.durations({ sentence, frames: symbolsOf(sentence).map(() => 2) }),
    );
    return { audio: new Float32Array(frames.length), sampleRate: 24_000 };
  },
} as unknown as Speaker;
const { loadVoice, openWorker } = await import('../../src/film/voice');

let cache: string;
beforeAll(async () => {
  cache = await mkdtemp(join(tmpdir(), 'voice-'));
});
afterAll(() => rm(cache, { recursive: true }));

test('モデルを取れなければ、そう言って止める', async () => {
  online = false;
  await expect(loadVoice({ cache })).rejects.toThrow('声のモデルを Hugging Face から取れない');
  online = true;
});

test('モデルは 1 度だけ取り、次からは残したものを使う。壊れていれば、待たせずに止める', async () => {
  await expect(loadVoice({ cache })).rejects.toThrow();
  expect(fetched.toSorted()).toEqual(['chibi-tts', 'chibi-yomi', 'chibi-yomi:words']);
  await expect(loadVoice({ cache })).rejects.toThrow();
  expect(fetched).toHaveLength(3);
});

test('別のスレッドに頼んだ順に、声か、作れないわけが返る', async () => {
  const worker = new Worker(new URL('slowVoice.ts', import.meta.url));
  const read = await openWorker(worker);
  const [first, second, third] = await Promise.allSettled([read('あ'), read('!'), read('')]);
  expect(first).toMatchObject({ status: 'fulfilled', value: { sound: { rate: 100 } } });
  expect(second).toMatchObject({ status: 'rejected', reason: { message: '読めない字' } });
  expect(third).toMatchObject({ status: 'rejected', reason: { message: '声を作れない: ' } });
  await worker.terminate();
});

test('`|` を読まずに、そこを読む時刻を返す', () => {
  const readings = [['Acme', 'ア']] as const;
  const read = voiceOf(speaker, 'yamato', readings);
  const { sound, cues } = read('あい|う。えお|か。');
  expect(given.slice(-2)).toEqual(['yamato', readings]);
  expect(sound.rate).toBe(24_000);
  // <bos>・あ・い の 3 つで 60 ミリ秒。2 つ目は、1 文目の 7 つと、<bos>・え・お
  expect(cues).toEqual([0.06, 0.2]);
  expect(read('| 1 つ').cues).toEqual([0.02]);
  expect(read('印なし').cues).toEqual([]);
});
