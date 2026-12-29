/** ブラウザーに渡す書体。`source` は FontFace に渡す `url(...)` */
type PageFace = {
  family: string;
  source: string;
  weight: string;
  style: string;
  range: string;
};
export type PageFonts = { faces: PageFace[]; css: string };

/**
 * ブラウザーの中で動く。書体と CSS を足す。`display: block` なので、読み終わる前に別の書体で描くことは無い。
 * 同じ文書で 2 度呼ばれても、足すのは 1 度だけ。
 *
 * 文字にしてブラウザーに渡すので、外の変数を使わない。
 */
export function addFaces({ faces, css }: PageFonts): void {
  const DONE = Symbol.for('dev-tools-film-fonts');
  if (Reflect.get(document, DONE) === true) return;
  Reflect.set(document, DONE, true);
  faces.forEach(({ family, source, weight, style, range }) => {
    document.fonts.add(
      new FontFace(family, source, { weight, style, unicodeRange: range, display: 'block' }),
    );
  });
  if (css === '') return;
  const sheet = new CSSStyleSheet();
  // oxlint-disable-next-line node/no-sync -- ブラウザーの CSS の関数。最初の描画より前に当てる
  sheet.replaceSync(css);
  document.adoptedStyleSheets.push(sheet);
}
