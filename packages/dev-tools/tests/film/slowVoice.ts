/** voiceWorker.ts の代わりに開くスレッド。時間のかかる計算をしてから、1 秒の音を返す。`!` のある文は作れない */
import { parentPort } from 'node:worker_threads';

import type { VoiceAnswer, VoiceAsk } from '../../src/film/voice';

const answer = (said: VoiceAnswer): void => {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- 画面ではなく、スレッドに送る
  parentPort?.postMessage(said);
};
parentPort?.on('message', ({ id, text }: VoiceAsk) => {
  Bun.sleepSync(500);
  if (text.includes('!')) answer({ id, error: new Error('読めない字') });
  else if (text === '') answer({ id });
  else answer({ id, speech: { sound: { samples: new Float32Array(100), rate: 100 }, cues: [] } });
});
answer({ id: 0 });
