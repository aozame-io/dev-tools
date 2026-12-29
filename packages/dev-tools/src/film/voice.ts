/**
 * 字幕を読み上げる声（日本語だけ）。chibi-tts（Apache-2.0）で、このパソコンの中で音を作る。文は外に送らない。
 *
 * 声と読み方のモデル（約 10 MB）は、初めて使うときに Hugging Face から取り、`cache` に置く。版と SHA-256 は
 * chibi-runtime の一覧で決まっていて、読み込むたびに確かめられる。chibi-runtime は、声を使わない画面では要らないので、
 * 使うときに読む。音は別のスレッド（voiceWorker.ts）で作る。
 */
import { extname, join, resolve } from 'node:path';
import { Worker } from 'node:worker_threads';

import type { Readings, Speech } from './speech';

const MODELS = ['chibi-tts', 'chibi-yomi', 'chibi-yomi:words'];

export type VoiceOptions = {
  /** 声。既定は `mio` */
  voice?: 'mio' | 'yamato';
  readings?: Readings;
  /** モデルを置くフォルダー。既定は、いまのフォルダーの node_modules/.cache/dev-tools-film-voice */
  cache?: string;
};

export type VoiceSettings = { folder: string; voice: string; readings: Readings };
export type VoiceAsk = { id: number; text: string };
/** `id` が 0 なのは、声の用意ができた知らせ */
export type VoiceAnswer = { id: number; speech?: Speech; error?: unknown };

/** 声を作るスレッドを開く。待っているあいだだけ、プログラムを終わらせない */
export function openWorker(worker: Worker): Promise<(text: string) => Promise<Speech>> {
  const waiting = new Map<number, PromiseWithResolvers<Speech | undefined>>();
  const wait = (id: number): Promise<Speech | undefined> => {
    const answer = Promise.withResolvers<Speech | undefined>();
    waiting.set(id, answer);
    worker.ref();
    return answer.promise;
  };
  const settle = (id: number): PromiseWithResolvers<Speech | undefined> | undefined => {
    const answer = waiting.get(id);
    waiting.delete(id);
    if (waiting.size === 0) worker.unref();
    return answer;
  };
  worker.on('message', ({ id, speech, error }: VoiceAnswer) => {
    const answer = settle(id);
    if (error === undefined) answer?.resolve(speech);
    else answer?.reject(error);
  });
  worker.on('error', (error) => {
    [...waiting.keys()].forEach((id) => settle(id)?.reject(error));
  });
  let last = 0;
  const ask = async (text: string): Promise<Speech> => {
    last += 1;
    const answer = wait(last);
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- 画面ではなく、スレッドに送る
    worker.postMessage({ id: last, text } satisfies VoiceAsk);
    const speech = await answer;
    if (speech === undefined) throw new Error(`声を作れない: ${text}`);
    return speech;
  };
  return wait(0).then(() => ask);
}

/** まだ手元に無いモデルを取ってくる */
async function keepModels(cache: string): Promise<void> {
  const { fetchModel, resolve: findModel } = await import('chibi-runtime');
  await Promise.all(
    MODELS.map(async (name) => {
      const { entry, file } = findModel(name);
      const kept = Bun.file(join(cache, entry.name, file.file));
      if (kept.size !== file.size) await Bun.write(kept, await fetchModel(name));
    }),
  );
}

/** 声を用意する。モデルを取れないことがあるので、撮り始める前に呼ぶ */
export async function loadVoice({
  voice = 'mio',
  readings = [],
  cache = 'node_modules/.cache/dev-tools-film-voice',
}: VoiceOptions = {}): Promise<(text: string) => Promise<Speech>> {
  const folder = resolve(cache);
  try {
    await keepModels(folder);
  } catch (error) {
    throw new Error('声のモデルを Hugging Face から取れない', { cause: error });
  }
  // npm に出すときは JS になる（scripts/build.ts）
  const script = `./voiceWorker${extname(import.meta.path)}`;
  const workerData: VoiceSettings = { folder, voice, readings };
  return openWorker(new Worker(new URL(script, import.meta.url), { workerData }));
}
