/** 別のスレッドで声を作る。voice.ts が開く。撮る側のスレッドで作ると、そのあいだ、こまを受け取れず、動きが止まって写る。 */
import { pathToFileURL } from 'node:url';
import { parentPort, workerData } from 'node:worker_threads';

import { load } from 'chibi-runtime/tts';

import { voiceOf } from './speech';
import type { VoiceAnswer, VoiceAsk, VoiceSettings } from './voice';

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 渡すのは voice.ts だけ
const { folder, voice, readings } = workerData as VoiceSettings;
const speaker = await load('chibi-tts', { base: pathToFileURL(folder) });
const read = voiceOf(speaker, voice, readings);
const answer = (said: VoiceAnswer): void => {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- 画面ではなく、スレッドに送る
  parentPort?.postMessage(said);
};

parentPort?.on('message', ({ id, text }: VoiceAsk) => {
  try {
    answer({ id, speech: read(text) });
  } catch (error) {
    answer({ id, error });
  }
});
answer({ id: 0 });
