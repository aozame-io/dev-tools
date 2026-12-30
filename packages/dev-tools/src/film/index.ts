/** デモの動画を撮る道具（README.md の film）。台本と、画面や字幕の見た目は、使う側に置く */
import type { BrowserContext, Page } from '@playwright/test';

import { drawPointer } from './page/pointer';

export { openDesktop, type Desktop, type DesktopOptions } from './desktop';
export type { DesktopFont } from './desktopFonts';
export type { FilmFont } from './faces';
export { filmFonts, type FilmFonts, type FontOptions } from './fonts';
export { createHand, type Beat, type Hand, type HandOptions } from './hand';
export { startRecording, type Recording, type RecordOptions, type SaveOptions } from './record';
export { createNarrator, type Narrator, type SayOptions } from './say';
export { secondsOf, toWav, type Sound } from './sound';
export type { Readings, Speech, Voice } from './speech';
export { loadVoice, type VoiceOptions } from './voice';

/** `target` で開く画面に、マウスの矢印を描く。ページを開く前に呼ぶ。`size` は矢印の大きさ（ピクセル） */
export async function showPointer(target: BrowserContext | Page, size = 34): Promise<void> {
  await target.addInitScript(drawPointer, size);
}
