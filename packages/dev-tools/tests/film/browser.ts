/** 撮影の試験で使う Chrome と、試すページを配るサーバー */
import { chromium, type Browser } from '@playwright/test';

/** `BUN_CHROME_PATH` があればその Chrome、無ければパソコンに入っている Chrome */
export function openBrowser(): Promise<Browser> {
  const executablePath = process.env['BUN_CHROME_PATH'] ?? '';
  return chromium.launch(executablePath === '' ? { channel: 'chrome' } : { executablePath });
}

const html = (body: string): Response =>
  new Response(`<!doctype html><html lang="ja"><meta charset="utf-8">${body}</html>`, {
    headers: { 'content-type': 'text/html' },
  });

export type Pages = {
  /** `body` を配るアドレス */
  at: (body: string) => string;
  /** 同じものを、別のサイトとして配るアドレス */
  elsewhere: (body: string) => string;
  /** その中身を、`ms` ミリ秒待たせて配るアドレス */
  slow: (file: string, ms: number) => string;
  stop: () => Promise<void>;
};

export function servePages(): Pages {
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const { searchParams } = new URL(request.url);
      const file = searchParams.get('file');
      if (file === null) return html(searchParams.get('body') ?? '');
      await Bun.sleep(Number(searchParams.get('ms')));
      return new Response(Bun.file(file));
    },
  });
  const address = (host: string, given: Record<string, string>): string =>
    `http://${host}:${String(server.port)}/?${new URLSearchParams(given).toString()}`;
  return {
    at: (body) => address('localhost', { body }),
    elsewhere: (body) => address('127.0.0.1', { body }),
    slow: (file, ms) => address('localhost', { file, ms: String(ms) }),
    stop: () => server.stop(true),
  };
}
