/**
 * ブラウザーの中で動く。見えない Chrome の録画にはマウスの矢印が写らないので、矢印を描く。同じオリジンの iframe の中の
 * 動きも、外の画面の座標に直して伝える。`size` は矢印の大きさ（ピクセル）。
 *
 * 文字にしてブラウザーに渡すので、外の変数を使わない。
 */
export function drawPointer(size: number): void {
  /** 外の画面に置く矢印の id。iframe の中からも、これで見つけて動かす。使う側が CSS で隠せるよう、README に書いてある */
  const POINTER = 'film-pointer';
  if (globalThis.self === globalThis.top) {
    const arrow = encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${String(size)}" height="${String(size)}" viewBox="0 0 20 20"><path d="M3 2l12 7-5 1.4 3.2 5.6-2 1.2-3.2-5.6L4 15z" fill="#111" stroke="#fff" stroke-width="1.2"/></svg>`,
    );
    const pointer = document.createElement('div');
    pointer.id = POINTER;
    pointer.style.cssText = `position:fixed;left:0;top:0;z-index:2147483647;width:${String(size)}px;height:${String(size)}px;margin:${String(size * -0.13)}px 0 0 ${String(size * -0.13)}px;pointer-events:none;background:no-repeat url("data:image/svg+xml,${arrow}")`;
    document.addEventListener('DOMContentLoaded', () => {
      document.body.append(pointer);
    });
  }
  /** いちばん外の画面での、この枠の左上。別のオリジンの枠は場所が分からない */
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- 文字にしてブラウザーに渡すので、外に出せない
  const placeOf = (view: Window): { x: number; y: number } | undefined => {
    if (view === view.top) return { x: 0, y: 0 };
    const frame = view.frameElement?.getBoundingClientRect();
    const outer = frame === undefined ? undefined : placeOf(view.parent);
    return frame === undefined || outer === undefined
      ? undefined
      : { x: frame.x + outer.x, y: frame.y + outer.y };
  };
  globalThis.addEventListener(
    // 線を引いているあいだ mousemove を止める部品がある
    'pointermove',
    (event) => {
      // ページのコードが起こした動きには付いていかない
      if (!(event instanceof PointerEvent) || !event.isTrusted) return;
      const place = placeOf(globalThis.window);
      if (place === undefined) return;
      const pointer = globalThis.top?.document.querySelector<HTMLElement>(`#${POINTER}`);
      if (pointer)
        pointer.style.transform = `translate(${String(event.clientX + place.x)}px, ${String(event.clientY + place.y)}px)`;
    },
    true,
  );
}
