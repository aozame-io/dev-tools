/** 画面の木から、書体を調べる字を集める。fontCheck.ts が使う。 */

/** Chrome の DOM の木の、ここで使う所 */
export type DomNode = {
  nodeId: number;
  nodeType: number;
  nodeValue: string;
  documentURL?: string;
  children?: DomNode[];
  shadowRoots?: DomNode[];
  pseudoElements?: DomNode[];
  contentDocument?: DomNode;
};

/** 調べる字と、書体を決めている要素。`::before` などは、字が CSS にあるので `text` が無い */
export type Written = { nodeId: number; styleId: number; text?: string };

const TEXT = 3;

/** 字を、入力欄の中（shadow root）と、同じサイトの枠の中まで探す */
export function writtenIn(node: DomNode, skipFrame: (url: string) => boolean): Written[] {
  if (node.documentURL !== undefined && skipFrame(node.documentURL)) return [];
  const made = (node.pseudoElements ?? []).map(({ nodeId }) => ({ nodeId, styleId: nodeId }));
  const inside = [
    ...(node.children ?? []),
    ...(node.shadowRoots ?? []),
    ...(node.contentDocument === undefined ? [] : [node.contentDocument]),
  ].flatMap((child): Written[] => {
    if (child.nodeType !== TEXT) return writtenIn(child, skipFrame);
    const text = child.nodeValue;
    return text.trim() === '' ? [] : [{ nodeId: child.nodeId, styleId: node.nodeId, text }];
  });
  return [...made, ...inside];
}

/** `content: "続き" counter(n)` の、引用符の中の字 */
export const quoted = (content: string): string =>
  Array.from(content.matchAll(/"((?:[^"\\]|\\.)*)"/gu), ([, text]) => text ?? '').join('');

/** 英字を別に扱う画面でも、いつも決めた書体で出す字 */
const LETTERS =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Arabic}]/gu;
const LATIN = /[\p{Script=Latin}\d]/gu;

/** 続いた空白は 1 つ。Chrome は空白も 1 字と数える */
const collapse = (text: string): string => text.replaceAll(/\s+/gu, ' ');

/** `white-space: pre` のように空白をそのまま出す所で、`collapse` より多い字の数 */
export const extraSpaces = (text: string): number => text.length - collapse(text).length;

/** パソコンの書体で出てもよい字の数。記号と空白、`latin` を調べないときは英数字も */
export function allowedIn(text: string, latin: boolean): number {
  const rest = collapse(text).replaceAll(LETTERS, '');
  return (latin ? rest.replaceAll(LATIN, '') : rest).length;
}

/** `font-family` の並びの先頭（引用符なし） */
export const firstFamily = (families: string): string =>
  (families.split(',')[0] ?? '').trim().replaceAll(/^["']|["']$/gu, '');
