/**
 * markdownlint の規則 2 つ。markdownlint 自身の MD034（no-bare-urls）と MD059（descriptive-link-text）が、
 * 日本語や中国語の文を読み違える所を直したもの（`customRules` に渡し、元の 2 つは切る）。
 *
 * - `bare-urls`: `<…>` で囲んでいない URL。GitHub の Markdown は、`https://example.com/a。次の文` の `。` から後ろも URL に入れる。
 *   MD034 の `--fix` はそのまま全部を `<…>` に入れるので、壊れたリンクが残る。ここでは、全角の句読点・括弧・記号の前で切る。
 *   URL に漢字やかなが続くとき（`https://example.com/aを見る`）は、どこまでが URL か決められないので、知らせるだけで直さない
 * - `link-text`: 「here」「link」など、行き先の分からないリンクの文字。MD059 は英数字だけを残して比べるので、
 *   `[HERE の地図](…)` を「here」と読む。ここでは、どの言語の文字も残して比べる
 */
import type { MicromarkToken, Rule } from 'markdownlint';

/** `<b>` なら開き、`</b>` なら閉じ。HTML のタグでなければ undefined */
function tagOf({ type, text }: MicromarkToken): { name: string; close: boolean } | undefined {
  const groups =
    type === 'htmlText' ? /^<(?<slash>\/?)(?<name>[^!>/\s]+)/u.exec(text)?.groups : undefined;
  return groups === undefined
    ? undefined
    : { name: groups['name'] ?? '', close: groups['slash'] === '/' };
}

/** 文の中の HTML（`<a>…</a>` など）に挟まれていない兄弟だけ */
function outsideTags(tokens: readonly MicromarkToken[]): MicromarkToken[] {
  const tags = tokens.map(tagOf);
  const depth = new Map<string, number>();
  return tokens.filter((_, at) => {
    const tag = tags[at];
    if (tag === undefined) return [...depth.values()].every((open) => open === 0);
    const open = depth.get(tag.name) ?? 0;
    if (tag.close) depth.set(tag.name, Math.max(open - 1, 0));
    // 閉じの無いタグ（<br> など）は、何も挟まない
    else if (tags.slice(at + 1).some((later) => later?.close === true && later.name === tag.name))
      depth.set(tag.name, open + 1);
    return false;
  });
}

/** `<…>` の中なのに裸の URL と読まれたもの（micromark の不具合。micromark/micromark#164） */
const wrapped = (before?: MicromarkToken, after?: MicromarkToken): boolean =>
  before?.type === 'data' &&
  after?.type === 'data' &&
  before.text.endsWith('<') &&
  after.text.startsWith('>');

/** 裸の URL とメールアドレス。GFM の拡張が足す名前で、markdownlint の型には無い */
const BARE: ReadonlySet<string> = new Set(['literalAutolink']);

function bareUrlsIn(tokens: readonly MicromarkToken[]): MicromarkToken[] {
  return outsideTags(tokens).flatMap((token) => {
    if (token.type === 'htmlFlow') return [];
    if (!BARE.has(token.type)) return bareUrlsIn(token.children);
    const at = tokens.indexOf(token);
    return wrapped(tokens[at - 1], tokens[at + 1]) ? [] : [token];
  });
}

/** 文の終わりの記号と、開きの無い `)` を落とす（GitHub が URL の終わりで落とすものと同じ） */
function trimEnd(url: string): string {
  const cut = url.replace(/[!"'*,.:;?_~]+$/u, '');
  const count = (mark: RegExp): number => cut.match(mark)?.length ?? 0;
  const unopened = cut.endsWith(')') && count(/\)/gu) > count(/\(/gu);
  return unopened ? trimEnd(cut.slice(0, -1)) : cut;
}

export type BareUrl = {
  /** `text` の中の位置 */
  at: number;
  url: string;
  /** どこまでが URL か分かる。分からなければ直さない */
  sure: boolean;
};

/** GitHub が 1 つの URL と読んだ `text` を、全角の記号で分けた URL */
export function splitUrls(text: string): BareUrl[] {
  const found = Array.from(
    text.matchAll(/(?:https?:\/\/|www\.)[\u0021-\u007E]+/giu),
    ({ index, 0: ascii }): BareUrl => {
      const next = text.slice(index + ascii.length);
      return /^[\p{L}\p{M}\p{N}]/u.test(next)
        ? { at: index, url: ascii + (/^[^\s\p{P}\p{S}]+/u.exec(next)?.[0] ?? ''), sure: false }
        : { at: index, url: next === '' ? ascii : trimEnd(ascii), sure: true };
    },
  );
  // メールアドレスなど
  return found.length === 0 ? [{ at: 0, url: text, sure: true }] : found;
}

const bareUrls: Rule = {
  names: ['bare-urls'],
  description: 'Bare URL used',
  tags: ['links', 'url'],
  parser: 'micromark',
  function: ({ parsers }, onError) => {
    bareUrlsIn(parsers.micromark.tokens).forEach(({ startLine, startColumn, text }) => {
      splitUrls(text).forEach(({ at, url, sure }) => {
        const range: [number, number] = [startColumn + at, url.length];
        onError({
          lineNumber: startLine,
          context: url,
          range,
          ...(sure
            ? { fixInfo: { editColumn: range[0], deleteCount: range[1], insertText: `<${url}>` } }
            : { detail: 'URL の終わりが決められない。<…> で囲むか、後ろに空白を入れる' }),
        });
      });
    });
  },
};

const VAGUE = ['click here', 'here', 'link', 'more'];

/** 記号と空白の違いを無くす。文字は、どの言語のものも残す */
const plain = (text: string): string =>
  text
    .replaceAll(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .toLowerCase()
    .trim();

/** 規則の設定。書き間違いは黙って効かなくなるので、形が違えば止める */
function vagueTexts(config: unknown): Set<string> {
  const value: unknown =
    typeof config === 'object' && config !== null && 'prohibited_texts' in config
      ? config.prohibited_texts
      : VAGUE;
  if (Array.isArray(value) && value.every((text): text is string => typeof text === 'string'))
    return new Set(value.map(plain));
  throw new Error('link-text: prohibited_texts は ["here", "こちら"] のように書く');
}

const linkLabels = (tokens: readonly MicromarkToken[]): MicromarkToken[] =>
  tokens.flatMap((token) => [
    ...(token.type === 'link'
      ? token.children
          .filter(({ type }) => type === 'label')
          .flatMap(({ children }) => children.filter(({ type }) => type === 'labelText'))
      : []),
    ...(token.type === 'htmlFlow' ? [] : linkLabels(token.children)),
  ]);

const linkText: Rule = {
  names: ['link-text'],
  description: 'Link text should be descriptive',
  tags: ['accessibility', 'links'],
  parser: 'micromark',
  function: ({ config, parsers }, onError) => {
    const vague = vagueTexts(config);
    linkLabels(parsers.micromark.tokens)
      // `[`here`](…)` は、コードの名前
      .filter(({ children }) => !children.some(({ type }) => /^(?:code|html)Text$/u.test(type)))
      .filter(({ text }) => vague.has(plain(text)))
      .forEach(({ startLine, text }) => {
        onError({ lineNumber: startLine, context: `[${text}]` });
      });
  },
};

const rules: Rule[] = [bareUrls, linkText];

export default rules;
