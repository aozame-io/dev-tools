/** 日本語の文の中の URL とリンクの文字（src/markdownText.ts） */
import { describe, expect, test } from 'bun:test';

import { applyFixes } from 'markdownlint';
import { lint } from 'markdownlint/sync';

import rules, { splitUrls } from '../src/markdownText';

const problems = (text: string, config: object, custom = rules) =>
  lint({ strings: { a: text }, customRules: custom, config: { default: false, ...config } })['a'] ??
  [];

describe('bare-urls', () => {
  const on = { 'bare-urls': true };
  const fixed = (text: string): string => applyFixes(text, problems(text, on));

  test.each([
    ['詳しくは https://example.com/a。次の文。', '詳しくは <https://example.com/a>。次の文。'],
    [
      '（https://example.com/b）と「https://example.com/c?d=1」',
      '（<https://example.com/b>）と「<https://example.com/c?d=1>」',
    ],
    ['https://a.example/、www.example.com', '<https://a.example/>、<www.example.com>'],
    ['https://example.com/a　全角の空白', '<https://example.com/a>　全角の空白'],
    ['(https://example.com/a)。次', '(<https://example.com/a>)。次'],
    ['https://example.com/a_(b)。次', '<https://example.com/a_(b)>。次'],
    ['See https://example.com/a, please.', 'See <https://example.com/a>, please.'],
    ['a@example.com に送る', '<a@example.com> に送る'],
    ['- **https://example.com/a** です', '- **<https://example.com/a>** です'],
  ])('%s を直すと、URL だけが囲まれる', (before, after) => {
    expect(fixed(before)).toBe(after);
    expect(problems(after, on)).toEqual([]);
  });

  test('漢字やかなが続くときは、知らせるだけで直さない', () => {
    const text = 'https://example.com/aを見る。https://example.com/b、c';
    const found = problems(text, on);
    expect(found.map((one) => [one.errorContext, one.fixInfo?.insertText])).toEqual([
      ['https://example.com/aを見る', undefined],
      ['https://example.com/b', '<https://example.com/b>'],
    ]);
    expect(found[0]?.errorDetail).toContain('決められない');
  });

  test.each([
    '<https://example.com/a>。次',
    '[文字](https://example.com/a)。次',
    '`https://example.com/a`。次',
    '<a href="https://example.com/a">https://example.com/a</a>。次',
    '<b><i>x</i> https://example.com/a</b>',
    '<div>\nhttps://example.com/a\n</div>',
  ])('囲んであるもの・コード・HTML の中は見ない: %s', (text) => {
    expect(problems(text, on)).toEqual([]);
  });

  test('閉じたタグや、閉じの無いタグの後ろは見る', () => {
    expect(problems('<b>x</b> https://example.com/a <b>y</b>', on)).toHaveLength(1);
    expect(problems('x<br> https://example.com/a', on)).toHaveLength(1);
  });

  test('全角の文字が無ければ、MD034 と同じ所を同じように直す', () => {
    const text = [
      '# T https://example.com/h',
      '> https://example.com/q (https://example.com/p)',
      '| a |\n| --- |\n| https://example.com/t |',
      '<b>x</b> www.example.com/a?b=c&d and mail@example.com',
      '1. *https://example.com/l*',
      '[https://example.com/label](https://example.com/label)',
    ].join('\n\n');
    const [mine, theirs] = [problems(text, on), problems(text, { MD034: true })];
    expect(theirs.length).toBeGreaterThan(5);
    expect(mine.map((one) => [one.lineNumber, one.fixInfo])).toEqual(
      theirs.map((one) => [one.lineNumber, one.fixInfo]),
    );
  });

  test('splitUrls は、URL の中の URL を分けない', () => {
    expect(splitUrls('https://web.example/https://example.com/a')).toEqual([
      { at: 0, url: 'https://web.example/https://example.com/a', sure: true },
    ]);
  });
});

describe('link-text', () => {
  const contexts = (text: string, config: unknown = true): (string | null)[] =>
    problems(text, { 'link-text': config }).map(({ errorContext }) => errorContext);

  test('日本語の混ざった文字を、英字だけで見ない', () => {
    const right = ['[HERE の地図](a)', '[link の書き方](a)', '[もっと more](a)', '[`here`](a)'];
    expect(right.flatMap((text) => contexts(text))).toEqual([]);
    expect(contexts('[here](a) [「link」](b) **[Click  here!](c)**')).toEqual([
      '[here]',
      '[「link」]',
      '[Click  here!]',
    ]);
  });

  test('禁じる文字は、日本語でも書ける。ほかの日本語のリンクは止めない', () => {
    const config = { prohibited_texts: ['こちら'] };
    expect(contexts('[こちら](a) [設定](b) [here](c)', config)).toEqual(['[こちら]']);
    expect(() => contexts('[a](a)', { prohibited_texts: 'こちら' })).toThrow('prohibited_texts');
  });
});
