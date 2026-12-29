/**
 * 本物のウィンドウを映すデスクトップ（Linux だけ）。画面の無い X サーバー（Xvfb）を立て、窓の枠は openbox が描き、
 * マウスとキーは xdotool で動かす。`stream` の答えを撮るページの `<img>` に出すと、ページと一緒に record.ts で撮れる。
 */
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { notoSansJp, writeFontSettings, type DesktopFont } from './desktopFonts';
import { lookFiles } from './desktopLook';
import { checkMachine } from './desktopMachine';
import { slide, typing, type Place } from './desktopMoves';

type Size = { width: number; height: number };

export type DesktopOptions = {
  /** デスクトップの大きさ（ピクセル）。既定は 960×600 */
  size?: Size;
  /** GTK のアプリの字の大きさ。動画で読めるように大きくするときに使う。既定は 1 */
  scale?: number;
  /** アプリの言語（`LC_ALL`）。既定は `C.UTF-8`（英語）。`ja_JP.UTF-8` などは、パソコンに言語パックが要る */
  locale?: string;
  /** アプリに見せる書体。既定は Noto Sans JP（約 9 MB。初めて使うときに GitHub から取る） */
  font?: DesktopFont;
  /** 既定の書体を置くフォルダー。既定は、いまのフォルダーの node_modules/.cache/dev-tools-film-fonts */
  cache?: string;
  /** 背景の、上と下の色 */
  background?: readonly [top: string, bottom: string];
  /** 窓の枠の見た目（openbox の themerc の中身） */
  themerc?: string;
  /** 窓が出る・閉じるのを待つ長さ（ミリ秒）。既定は 20 秒 */
  patience?: number;
  /** アプリに渡す、ほかの環境変数 */
  env?: Record<string, string>;
};

export type Desktop = {
  /** アプリが動くフォルダー。中身は `close` で消える */
  folder: string;
  /** アプリを開く。終わるのは待たない */
  start: (command: string, ...args: string[]) => void;
  /** 題が `title` の窓が出るのを待ち、その番号を返す */
  waitForWindow: (title: string) => Promise<string>;
  /** 題が `title` の窓が閉じるのを待つ */
  waitForClose: (title: string) => Promise<void>;
  /** 窓の枠の左上を `at` に置き、中身を `size` にする */
  place: (window: string, at: Place, size: Size) => Promise<void>;
  /** 窓の場所。枠の分ずれるので、前に聞いた場所と比べるのに使う */
  placeOf: (window: string) => Promise<Place>;
  /** マウスを滑らせる。座標は、デスクトップの左上から */
  moveTo: (to: Place) => Promise<void>;
  /** いまマウスがある所を押す */
  click: () => Promise<void>;
  /** キーを押す（`Return`、`alt+F4` など。xdotool の書き方） */
  key: (keys: string) => Promise<void>;
  /** 1 文字ずつ打つ。日本語も打てる */
  type: (text: string) => Promise<void>;
  /** デスクトップの絵を PNG に書く。マウスの矢印は入らない */
  screenshot: (file: string) => Promise<void>;
  /** いまの画面を流し続ける答え（multipart の JPEG）。`<img>` の `src` にするアドレスで返す。使えるのは 1 回だけ */
  stream: () => Response;
  close: () => Promise<void>;
};

/** `ask` が答えるまで、`patience` ミリ秒まで待つ。`late` は、来なかったときの言葉 */
function until<T>(
  patience: number,
  ask: () => Promise<T | undefined>,
  late: () => string,
): Promise<T> {
  const end = Date.now() + patience;
  const again = async (): Promise<T> => {
    const found = await ask();
    if (found !== undefined) return found;
    if (Date.now() > end) throw new Error(late());
    await Bun.sleep(50);
    return again();
  };
  return again();
}

/** 頼んでも 3 秒のうちに終わらなければ、無理に止める */
async function stop(one: Bun.Subprocess): Promise<void> {
  one.kill();
  const force = setTimeout(() => {
    one.kill('SIGKILL');
  }, 3000);
  await one.exited;
  clearTimeout(force);
}

/** 空いている番号は、X サーバーが選んで 1 つ目の出力に書く */
const startServer = ({ width, height }: Size) =>
  Bun.spawn(['Xvfb', '-displayfd', '1', '-screen', '0', `${String(width)}x${String(height)}x24`], {
    stdio: ['ignore', 'pipe', 'ignore'],
  });

async function displayOf(server: ReturnType<typeof startServer>): Promise<string> {
  const { value } = await server.stdout.getReader().read();
  if (value === undefined) throw new Error('Xvfb が開かない');
  return `:${new TextDecoder().decode(value).trim()}`;
}

export async function openDesktop({
  size = { width: 960, height: 600 },
  scale = 1,
  locale = 'C.UTF-8',
  font,
  cache = 'node_modules/.cache/dev-tools-film-fonts',
  background = ['#8fb3d9', '#2f5d8c'],
  themerc,
  patience = 20_000,
  env: given = {},
}: DesktopOptions = {}): Promise<Desktop> {
  await checkMachine(locale);
  const shown = font ?? (await notoSansJp(cache));
  const { width, height } = size;
  const work = await mkdtemp(join(tmpdir(), 'dev-tools-desktop-'));
  // 名前は、保存ダイアログに出る
  const home = join(work, 'home');
  const folder = join(home, 'Documents');
  const started: { name: string; process: Bun.Subprocess }[] = [];
  let server: ReturnType<typeof startServer> | undefined;
  const close = async (): Promise<void> => {
    // X サーバーを先に止めると、アプリが騒ぐ
    await Promise.all(started.map(({ process: one }) => stop(one)));
    if (server !== undefined) await stop(server);
    await rm(work, { recursive: true, force: true });
  };
  const prepare = async (): Promise<{ display: string; fonts: string }> => {
    await mkdir(folder, { recursive: true });
    const looks = Object.entries(lookFiles(size, themerc));
    await Promise.all(looks.map(([name, text]) => Bun.write(join(home, name), text)));
    const fonts = await writeFontSettings(work, shown);
    server = startServer(size);
    return { display: await displayOf(server), fonts };
  };
  const orClose = async <T>(step: () => Promise<T>): Promise<T> => {
    try {
      return await step();
    } catch (error) {
      await close();
      throw error;
    }
  };
  const { display, fonts } = await orClose(prepare);
  const env = {
    ...process.env,
    HOME: home,
    XDG_DATA_HOME: home,
    XDG_CONFIG_HOME: join(home, 'config'),
    LC_ALL: locale,
    FONTCONFIG_FILE: fonts,
    GDK_DPI_SCALE: String(scale),
    XCURSOR_SIZE: '32',
    // ほかのパソコンでためた描画のコードが合わず、落ちることがある
    MESA_SHADER_CACHE_DISABLE: 'true',
    // いま使っている画面（Wayland）や、そこで開いているアプリのほうに、窓を出させない
    WAYLAND_DISPLAY: undefined,
    DBUS_SESSION_BUS_ADDRESS: undefined,
    XDG_SESSION_TYPE: 'x11',
    GDK_BACKEND: 'x11',
    QT_QPA_PLATFORM: 'xcb',
    ...given,
    DISPLAY: display,
  };
  const start = (...command: string[]): void => {
    started.push({
      name: command.join(' '),
      process: Bun.spawn(command, { cwd: folder, env, stdio: ['ignore', 'ignore', 'ignore'] }),
    });
  };
  const ask = (...command: string[]) => Bun.$`${command}`.cwd(folder).env(env).nothrow().quiet();
  const run = async (...command: string[]): Promise<void> => {
    await Bun.$`${command}`.cwd(folder).env(env).quiet();
  };
  let mouse: Place = { x: width - 60, y: height - 50 };

  await orClose(async () => {
    start('openbox', '--config-file', join(home, 'openbox.xml'));
    await until(
      patience,
      async () => {
        const { exitCode } = await ask('xdotool', 'get_num_desktops');
        return exitCode === 0 ? true : undefined;
      },
      () => 'openbox が動かない',
    );
    // 描けても 1 で終わる
    await ask(
      'display',
      '-size',
      `${String(width)}x${String(height)}`,
      '-window',
      'root',
      `gradient:${background.join('-')}`,
    );
    await run('xdotool', 'mousemove', String(mouse.x), String(mouse.y));
  });

  const windowNow = async (title: string): Promise<string | undefined> => {
    const pattern = `^${title.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`)}$`;
    const { stdout } = await ask('xdotool', 'search', '--onlyvisible', '--name', pattern);
    return stdout.toString().trim().split('\n').findLast(Boolean);
  };

  const geometry = async (window: string): Promise<Place & Size> => {
    const said = await Bun.$`xdotool getwindowgeometry --shell ${window}`.env(env).text();
    const read = (name: string): number =>
      Number(new RegExp(`^${name}=(?<value>-?\\d+)$`, 'mu').exec(said)?.groups?.['value']);
    return { x: read('X'), y: read('Y'), width: read('WIDTH'), height: read('HEIGHT') };
  };

  return {
    folder,
    start,
    waitForWindow: (title) =>
      until(
        patience,
        () => windowNow(title),
        () => {
          const ended = started
            .filter(({ process: one }) => one.exitCode !== null)
            .map(({ name, process: one }) => `${name}（${String(one.exitCode)}）`);
          return `「${title}」の窓が出ない。終わったもの: ${ended.join('、') || 'なし'}`;
        },
      ),
    async waitForClose(title) {
      await until(
        patience,
        async () => ((await windowNow(title)) === undefined ? true : undefined),
        () => `「${title}」の窓が閉じない`,
      );
    },
    async place(window, at, { width: wide, height: high }) {
      await run('xdotool', 'windowsize', window, String(wide), String(high));
      await run('xdotool', 'windowmove', window, String(at.x), String(at.y));
      // xdotool の `--sync` は、大きさが変わらないと（もうその大きさ、アプリが断った）終わらない
      const end = Date.now() + 1000;
      const settle = async (): Promise<void> => {
        const now = await geometry(window);
        if ((now.width === wide && now.height === high) || Date.now() > end) return;
        await Bun.sleep(30);
        await settle();
      };
      await settle();
    },
    async placeOf(window) {
      const { x, y } = await geometry(window);
      return { x, y };
    },
    async moveTo(to) {
      const from = mouse;
      mouse = to;
      await run('xdotool', ...slide(from, to));
    },
    click: () => run('xdotool', 'click', '1'),
    async key(keys) {
      // 知らないキーは、飛ばして 0 で終わる
      const { stderr } = await Bun.$`xdotool key ${keys}`.env(env).quiet();
      if (stderr.includes('No such key')) throw new Error(`${keys} というキーは無い`);
    },
    async type(text) {
      if (text !== '') await run('xdotool', ...typing(text));
    },
    screenshot: (file) => run('import', '-window', 'root', resolve(file)),
    stream() {
      const camera = Bun.spawn(
        // prettier-ignore
        [
          'ffmpeg', '-loglevel', 'fatal', '-f', 'x11grab', '-framerate', '20', '-draw_mouse', '1',
          '-video_size', `${String(width)}x${String(height)}`, '-i', display, '-c:v', 'mjpeg', '-q:v', '2',
          '-f', 'mpjpeg', '-boundary_tag', 'frame', 'pipe:1',
        ],
        { env, stdio: ['ignore', 'pipe', 'inherit'] },
      );
      started.push({ name: 'ffmpeg', process: camera });
      return new Response(camera.stdout, {
        headers: { 'content-type': 'multipart/x-mixed-replace;boundary=frame' },
      });
    },
    close,
  };
}
