/** 書体の CSS（Fontsource など）を読んで、ブラウザーに足す形にする。 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type FilmFont = {
  /** `@font-face` を書いた CSS。`import.meta.resolve('@fontsource-variable/noto-sans-jp/index.css')` のように渡す */
  css: string;
  /** CSS にいくつか書体があるとき、使うものの名前 */
  family?: string;
  /**
   * 割り当てる名前。画面の CSS が書いている名前（`Hiragino Sans` など）にすると、画面の CSS を直さずに済む。
   * 省くと、もとの名前。`system-ui`・`sans-serif`・`monospace` は、Chrome が置き換えさせない
   */
  as?: readonly string[];
  /** 英字と記号も、この書体で出すか。既定は true。英字を別の書体で出す画面では false にする */
  latin?: boolean;
  /**
   * 太さの範囲。省くと、CSS に書いてあるとおり。同じ名前に割り当てるほかの書体や、画面が同じ名前で自分でも読んでいる書体が
   * あるときは、その太さ（`400 700` など）にそろえる。違うと、Chrome は片方の書体にしか字を探さない
   */
  weight?: string;
};

export type Face = {
  /** 書体のファイル */
  file: string;
  families: readonly string[];
  weight: string;
  style: string;
  range: string;
};

const RULE = /@font-face\s*\{(?<body>[^}]*)\}/gu;
const ALL = 'U+0-10FFFF';
const valueOf = (body: string, name: string): string | undefined =>
  new RegExp(`(?:^|[;\\s])${name}:\\s*(?<value>[^;]+)`, 'u').exec(body)?.groups?.['value']?.trim();

const bounds = (part: string): [first: number, last: number] => {
  const [from = '', to = from] = part.trim().replace(/^U\+/iu, '').split('-');
  return [Number.parseInt(from, 16), Number.parseInt(to, 16)];
};

/** 英字と記号（矢印や引用符を含む U+2E80 より前）を除く。アラビア文字などは残す */
export const withoutLatin = (range: string): string =>
  range
    .split(',')
    .map((part) => part.trim())
    .filter((part) => {
      const [first] = bounds(part);
      return first >= 0x6_00 && !(first >= 0x20_00 && first < 0x2e_80);
    })
    .join(', ');

/** `range` に入る字のうち、`text` にあるもの */
export function charactersIn(range: string, text: string): string {
  const parts = range.split(',').map(bounds);
  return [...new Set(text)]
    .filter((char) => {
      const code = char.codePointAt(0) ?? 0;
      return parts.some(([first, last]) => code >= first && code <= last);
    })
    .join('');
}

export async function readFaces({
  css,
  family,
  as,
  latin = true,
  weight,
}: FilmFont): Promise<Face[]> {
  const path = css.startsWith('file:') ? fileURLToPath(css) : css;
  const text = await Bun.file(path).text();
  const faces = Array.from(text.matchAll(RULE), ({ groups }) => {
    const body = groups?.['body'] ?? '';
    const name = (valueOf(body, 'font-family') ?? '').replaceAll(/["']/gu, '');
    const file = /url\(\s*["']?(?<file>[^"')]+)/u.exec(body)?.groups?.['file'];
    if (file === undefined || (family !== undefined && name !== family)) return [];
    const range = (valueOf(body, 'unicode-range') ?? ALL).replaceAll(/\s+/gu, ' ');
    return [
      {
        file: resolve(dirname(path), file),
        families: as ?? [name],
        weight: weight ?? valueOf(body, 'font-weight') ?? '400',
        style: valueOf(body, 'font-style') ?? 'normal',
        range: latin ? range : withoutLatin(range),
      },
    ];
  })
    .flat()
    .filter(({ range }) => range !== '');
  if (faces.length === 0)
    throw new Error(
      family === undefined ? `書体が 1 つも無い: ${path}` : `${family} という書体が無い: ${path}`,
    );
  return faces;
}

/** 同じ名前なのに、太さによって受け持つ字が違えば落とす。Chrome は、太さの合う書体の中でしか字を探さない */
export function checkWeights(faces: readonly Face[]): void {
  const all = faces.flatMap((face) => face.families.map((family) => ({ ...face, family })));
  Map.groupBy(all, ({ family, style }) => `${family}（${style}）`).forEach((group, name) => {
    const ranges = Map.groupBy(group, ({ weight }) => weight);
    const covered = [...ranges.values()].map((same) =>
      [...new Set(same.map(({ range }) => range))].toSorted().join(','),
    );
    if (new Set(covered).size > 1)
      throw new Error(
        `${name} に割り当てた書体の太さが違い、字が抜ける。weight でそろえる: ${[...ranges.keys()].join(' と ')}`,
      );
  });
}
