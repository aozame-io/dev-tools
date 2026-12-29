import { describe, expect, test } from 'bun:test';

import { frameList } from '../../src/film/record';
import { filmTime, LONGEST, mix, secondsOf, toWav } from '../../src/film/sound';

const sound = (samples: number[], rate = 10) => ({ samples: Float32Array.from(samples), rate });

test('filmTime は、こまの長さの上限を超えた分を数えない', () => {
  const frames = [{ at: 100 }, { at: 101 }, { at: 1000 }];
  expect(filmTime(frames, 100.5)).toBe(0.5);
  expect(filmTime(frames, 1002)).toBe(1 + LONGEST + 2);
  expect(filmTime(frames, 99)).toBe(0);
});

describe('mix', () => {
  test('それぞれの時刻に置く', () => {
    const { samples, rate } = mix([
      { sound: sound([1, 1]), at: 0.1 },
      { sound: sound([0.5]), at: 0.4 },
    ]);
    expect([...samples]).toEqual([0, 1, 1, 0, 0.5]);
    expect(rate).toBe(10);
  });
  test('高さが違えば落とす', () => {
    const two = [
      { sound: sound([1]), at: 0 },
      { sound: sound([1], 20), at: 0 },
    ];
    expect(() => mix(two)).toThrow('音の高さがそろっていない');
  });
  test('音が無ければ空', () => {
    expect(secondsOf(mix([]))).toBe(0);
  });
});

test('toWav は、16 ビットの WAV にする。範囲の外は切る', () => {
  const view = new DataView(toWav(sound([0, 1, -2])).buffer);
  expect(new TextDecoder().decode(view.buffer.slice(0, 4))).toBe('RIFF');
  expect(view.getUint32(24, true)).toBe(10);
  expect([44, 46, 48].map((at) => view.getInt16(at, true))).toEqual([0, 32_767, -32_767]);
});

test('frameList は、次のこままでの長さを付け、最後のこまを 2 度書く', () => {
  const list = frameList([{ at: 1 }, { at: 1.5 }], 4.5);
  expect(list).toBe("file '0.jpg'\nduration 0.5000\nfile '1.jpg'\nduration 3.0000\nfile '1.jpg'");
  // すぐに終わっても、最後のこまは少し見せる
  expect(frameList([{ at: 1 }], 1)).toContain('duration 1.2000');
});
