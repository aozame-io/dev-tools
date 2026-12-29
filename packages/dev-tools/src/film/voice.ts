/**
 * 字幕を読み上げる声（日本語だけ）。chibi-tts（Apache-2.0）で、このパソコンの中で音を作る。文は外に送らない。
 *
 * 声と読み方のモデル（約 10 MB）は、初めて使うときに Hugging Face から取り、`cache` に置く。版と SHA-256 は
 * chibi-runtime の一覧で決まっていて、読み込むたびに確かめられる。chibi-runtime は、声を使わない画面では要らないので、
 * 使うときに読む。
 */
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { voiceOf, type Readings, type Voice } from './speech';

const MODELS = ['chibi-tts', 'chibi-yomi', 'chibi-yomi:words'];

export type VoiceOptions = {
  /** 声。既定は `mio` */
  voice?: 'mio' | 'yamato';
  readings?: Readings;
  /** モデルを置くフォルダー。既定は、いまのフォルダーの node_modules/.cache/dev-tools-film-voice */
  cache?: string;
};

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
}: VoiceOptions = {}): Promise<Voice> {
  const folder = resolve(cache);
  try {
    await keepModels(folder);
  } catch (error) {
    throw new Error('声のモデルを Hugging Face から取れない', { cause: error });
  }
  const { load } = await import('chibi-runtime/tts');
  const speaker = await load('chibi-tts', { base: pathToFileURL(folder) });
  return voiceOf(speaker, voice, readings);
}
