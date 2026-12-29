/** 人の手らしい、マウスとキーボードの動き。矢印の絵は page/pointer.ts。 */
import type { Locator, Page } from '@playwright/test';

export type Hand = {
  /** マウスを滑らせる */
  moveTo: (target: Locator | { x: number; y: number }) => Promise<void>;
  /** 滑らせてから押す */
  click: (target: Locator) => Promise<void>;
  /** 1 文字ずつ打つ */
  type: (text: string) => Promise<void>;
  /** 見せるために止まる（ミリ秒） */
  pause: (ms: number) => Promise<void>;
  /** 押したまま、点を順にたどる */
  drag: (points: { x: number; y: number }[]) => Promise<void>;
};

/** 話している言葉に、操作を合わせるためのもの（say.ts の `beat`） */
export type Beat = {
  /** 次の操作をする時刻（`Date.now()` の値）。決まっていなければ undefined */
  next: () => number | undefined;
  /** 操作した。`due` は `next` が返した時刻 */
  done: (due: number) => void;
};

const FRAME = 16;
/** 1 こまを進めるのに、実際にかかる時間（ミリ秒） */
const STEP = 20;
/** 急ぐときでも、目で追える長さ（ミリ秒） */
const QUICKEST = 380;

async function centerOf(target: Locator): Promise<{ x: number; y: number }> {
  await target.waitFor();
  // 一覧の下のほうのように、スクロールしないと押せないものがある
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (box === null) throw new Error('要素が画面に無い');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

export type HandOptions = {
  /** いまマウスがある所 */
  start: { x: number; y: number };
  /** 2 にすると倍の速さで動く。既定は 1 */
  speed?: number;
  /** あれば、その時刻に合わせて押す */
  beat?: Beat;
};

export function createHand(page: Page, { start, speed = 1, beat }: HandOptions): Hand {
  let at = start;
  const wait = (ms: number): Promise<void> => page.waitForTimeout(ms / speed);
  /** `pace` は 1 こまに進む長さ（ピクセル）。引きずるときは、目で追えるように小さくする。`due` までに着く */
  const glide = async (
    to: { x: number; y: number },
    pace = 14,
    due = Number.POSITIVE_INFINITY,
  ): Promise<void> => {
    const usual =
      (Math.max(8, Math.round(Math.hypot(to.x - at.x, to.y - at.y) / pace)) * STEP) / speed;
    const began = Date.now();
    const length = Math.min(usual, Math.max(QUICKEST, due - began - 100));
    let passed = 0;
    /* oxlint-disable no-await-in-loop -- 1 こまずつ動かす */
    // oxlint-disable-next-line no-restricted-syntax -- 1 こまずつ動かす
    while (passed < 1) {
      await page.waitForTimeout(FRAME);
      passed = Math.min(1, (Date.now() - began) / length);
      // 出だしと止まり際をゆっくりにする
      const eased = (1 - Math.cos(passed * Math.PI)) / 2;
      await page.mouse.move(at.x + (to.x - at.x) * eased, at.y + (to.y - at.y) * eased);
    }
    /* oxlint-enable no-await-in-loop */
    at = to;
  };
  /** 決まった時刻まで待つ。決まっていなければ、`otherwise` ミリ秒だけ間を置く */
  const waitFor = async (due: number | undefined, otherwise: number): Promise<void> => {
    if (due === undefined) await wait(otherwise);
    else {
      await page.waitForTimeout(Math.max(0, due - Date.now()));
      beat?.done(due);
    }
  };
  return {
    async moveTo(target) {
      const due = beat?.next();
      await glide('x' in target ? target : await centerOf(target), 14, due);
      await waitFor(due, 0);
    },
    async click(target) {
      const due = beat?.next();
      await glide(await centerOf(target), 14, due);
      await waitFor(due, 150);
      await page.mouse.down();
      await wait(60);
      await page.mouse.up();
      await wait(due === undefined ? 350 : 60);
    },
    async type(text) {
      await page.keyboard.type(text, { delay: 70 / speed });
    },
    async pause(ms) {
      await wait(ms);
    },
    async drag(points) {
      const [first, ...rest] = points;
      if (first === undefined) return;
      const due = beat?.next();
      await glide(first, 14, due);
      await waitFor(due, 0);
      await page.mouse.down();
      // oxlint-disable-next-line no-restricted-syntax, no-await-in-loop -- 線の上の点を順にたどる
      for (const point of rest) await glide(point, rest.length > 4 ? 14 : 5);
      await page.mouse.up();
    },
  };
}
