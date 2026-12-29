/** デスクトップ（desktop.ts）の中のアプリに見せる書体。パソコンに入っている書体は使わせない。 */
import { copyFile, mkdir } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';

export type DesktopFont = {
  /** 書体の名前（ファイルの中に書いてあるもの） */
  family: string;
  /** 書体のファイル。字の範囲で分けたもの（Fontsource など）は、GTK が 1 つの書体として扱えないので使えない */
  files: readonly string[];
};

/** 分けていない Noto Sans JP（SIL OFL 1.1）。大きいので npm には入れず、初めて使うときに取る */
const NOTO = {
  from: 'https://raw.githubusercontent.com/notofonts/noto-cjk/f8d157532fbfaeda587e826d4cd5b21a49186f7c/Sans/SubsetOTF/JP/',
  sha256: {
    'NotoSansJP-Regular.otf': 'dff723ba59d57d136764a04b9b2d03205544f7cd785a711442d6d2d085ac5073',
    'NotoSansJP-Bold.otf': '1b0edfb500b73a4fa8a4fcaae1bbbd403994e08e73e3e0da37e70d3853f42c5f',
  },
};

const digest = (bytes: Uint8Array): string =>
  new Bun.CryptoHasher('sha256').update(bytes).digest('hex');

/** 手元に無いものと、中身が違うものだけを取る */
export async function notoSansJp(cache: string): Promise<DesktopFont> {
  const files = await Promise.all(
    Object.entries(NOTO.sha256).map(async ([name, sha256]) => {
      const path = resolve(cache, name);
      const file = Bun.file(path);
      if ((await file.exists()) && digest(await file.bytes()) === sha256) return path;
      const answer = await fetch(NOTO.from + name);
      if (!answer.ok) throw new Error(`${name} を取れない（${String(answer.status)}）`);
      const bytes = await answer.bytes();
      if (digest(bytes) !== sha256) throw new Error(`${name} の中身が、前に確かめた物と違う`);
      await Bun.write(file, bytes);
      return path;
    }),
  );
  return { family: 'Noto Sans JP', files };
}

/** その書体だけを見せる fontconfig の設定を `work` に書き、その場所を返す */
export async function writeFontSettings(
  work: string,
  { family, files }: DesktopFont,
): Promise<string> {
  const folder = join(work, 'fonts');
  await mkdir(folder, { recursive: true });
  await Promise.all(files.map((file) => copyFile(file, join(folder, basename(file)))));
  const settings = join(work, 'fonts.conf');
  await Bun.write(
    settings,
    // どの名前で頼まれても、この書体を渡す。無い名前のままだと、WebKitGTK が字を上にずらす
    `<?xml version="1.0"?><fontconfig><dir>${Bun.escapeHTML(folder)}</dir><match><edit name="family" mode="assign" binding="same"><string>${Bun.escapeHTML(family)}</string></edit></match><cachedir>${Bun.escapeHTML(join(work, 'font-cache'))}</cachedir></fontconfig>`,
  );
  return settings;
}
