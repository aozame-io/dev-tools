import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { charactersIn, checkWeights, readFaces, withoutLatin } from '../../src/film/faces';
import { allowedIn, extraSpaces, firstFamily, quoted } from '../../src/film/written';

let folder: string;
let css: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'faces-'));
  css = join(folder, 'fonts.css');
  await Bun.write(
    css,
    `@font-face { font-family: "Acme Sans"; font-weight: 400 700; src: url("./f/sans.woff2") format("woff2");
      unicode-range:
        U+20-7E, U+2190-2193, U+3042; }
@font-face{font-family:'Acme Mono';font-style:italic;src:url(mono.woff2)}`,
  );
});
afterAll(() => rm(folder, { recursive: true }));

describe('readFaces', () => {
  test('ファイル、名前、太さ、範囲を読む。書いていないものは CSS の既定', async () => {
    expect(await readFaces({ css })).toEqual([
      {
        file: join(folder, 'f/sans.woff2'),
        families: ['Acme Sans'],
        weight: '400 700',
        style: 'normal',
        range: 'U+20-7E, U+2190-2193, U+3042',
      },
      {
        file: join(folder, 'mono.woff2'),
        families: ['Acme Mono'],
        weight: '400',
        style: 'italic',
        range: 'U+0-10FFFF',
      },
    ]);
  });

  test('1 つだけ選んで、別の名前に当てる。英字を除く', async () => {
    const [face, ...more] = await readFaces({
      css: Bun.pathToFileURL(css).href,
      family: 'Acme Sans',
      as: ['A', 'B'],
      latin: false,
      weight: '100 900',
    });
    expect(face).toMatchObject({ families: ['A', 'B'], range: 'U+3042', weight: '100 900' });
    expect(more).toEqual([]);
  });

  test('名前の書き間違いと、書体の無い CSS は落とす', async () => {
    await expect(readFaces({ css, family: 'Acme San' })).rejects.toThrow(
      'Acme San という書体が無い',
    );
    const none = join(folder, 'none.css');
    await Bun.write(none, 'p { color: red }');
    await expect(readFaces({ css: none })).rejects.toThrow('書体が 1 つも無い');
  });
});

test('同じ名前に、受け持つ字の違う太さを混ぜたら落とす', () => {
  const face = (weight: string, range: string, style = 'normal') => ({
    file: 'a.woff2',
    families: ['Acme'],
    weight,
    style,
    range,
  });
  expect(() => {
    checkWeights([face('100 900', 'U+3042'), face('400 700', 'U+41')]);
  }).toThrow(
    'Acme（normal） に割り当てた書体の太さが違い、字が抜ける。weight でそろえる: 100 900 と 400 700',
  );
  checkWeights([
    // 太さごとにファイルがある書体
    face('400', 'U+41'),
    face('400', 'U+3042'),
    face('700', 'U+3042'),
    face('700', 'U+41'),
    face('400 700', 'U+41', 'italic'),
  ]);
});

test('withoutLatin は、英字と記号だけを除く', () => {
  expect(withoutLatin('U+20-7E, U+2027, U+3001-3002, U+600-6FF')).toBe('U+3001-3002, U+600-6FF');
  expect(withoutLatin('U+20')).toBe('');
});

test('charactersIn', () => {
  expect(charactersIn('U+3042-3044, U+41', 'AあいうAZ')).toBe('Aあい');
});

test('字の数え方', () => {
  expect(quoted(String.raw`"続き" counter(n) "\"。"`)).toBe(String.raw`続き\"。`);
  expect(quoted('counter(n)')).toBe('');
  expect(allowedIn('ab 直 → 1', false)).toBe(7);
  expect(allowedIn('ab 直 → 1', true)).toBe(4);
  expect(extraSpaces('a   b')).toBe(2);
  expect(firstFamily('"Acme Sans", sans-serif')).toBe('Acme Sans');
});
