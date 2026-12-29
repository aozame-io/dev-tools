/** デスクトップ（desktop.ts）を開ける機械かを、開く前に確かめる。 */

/** 使う道具と、Ubuntu での名前 */
const TOOLS = {
  Xvfb: 'xvfb',
  openbox: 'openbox',
  xdotool: 'xdotool',
  display: 'imagemagick',
  import: 'imagemagick',
  ffmpeg: 'ffmpeg',
};

/** `ja_JP.UTF-8` と `ja_JP.utf8` は同じもの */
const plain = (locale: string): string => locale.toLowerCase().replaceAll('-', '');

/** 道具か言語が無ければ、入れる物の名前を出して止める */
export async function checkMachine(locale: string): Promise<void> {
  if (process.platform !== 'linux') throw new Error('デスクトップを開けるのは Linux だけ');
  const missing = Object.entries(TOOLS).filter(([name]) => Bun.which(name) === null);
  if (missing.length > 0)
    throw new Error(
      `${missing.map(([name]) => name).join('・')} が無い（Ubuntu なら apt install ${[...new Set(missing.map(([, apt]) => apt))].join(' ')}）`,
    );
  // 無い言語を渡しても、アプリは何も言わずに英語で出る
  const known = await Bun.$`locale -a`.text();
  if (!known.split('\n').map(plain).includes(plain(locale)))
    throw new Error(
      `${locale} が、このパソコンに無い（日本語なら apt install language-pack-ja language-pack-gnome-ja）`,
    );
}
