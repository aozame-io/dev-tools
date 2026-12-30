/**
 * ブラウザーの中で動く。見えない膜を、画面の全体にかける（`on` が false なら外す）。
 *
 * Chrome は、同じ範囲の描き直しが 1 秒ほど続くと、動画の再生と見なす。そのあと範囲が変わると、0.25 秒のあいだ、こまを捨てる
 * （Chromium の media/capture/content/animated_content_sampler.cc）。背景をぼかす膜があると、どこを描き直しても、範囲は膜の
 * 大きさになる。ぼかしは、1 画素も変わらない小ささにする。
 *
 * 文字にしてブラウザーに渡すので、外の変数を使わない。
 */
export function drawCover(on: boolean): void {
  const COVER = 'film-cover';
  document.querySelector(`#${COVER}`)?.remove();
  if (!on) return;
  const cover = document.createElement('div');
  cover.id = COVER;
  // うしろの半分は、popover にしたときにブラウザーが付ける見た目を消す
  cover.style.cssText =
    'position:fixed;inset:0;z-index:2147483647;pointer-events:none;backdrop-filter:blur(.01px);width:auto;height:auto;margin:0;border:0;padding:0;background:none;overflow:hidden';
  // body の中に置くと、`:last-child` などの見た目が変わる
  document.documentElement.append(cover);

  /** showModal や popover で開いたものは z-index より上に出るので、膜も popover にして、その上に出し直す */
  const raise = (): void => {
    cover.popover = 'manual';
    cover.hidePopover();
    cover.showPopover();
  };
  const follow = (event: Event): void => {
    if (!cover.isConnected) document.removeEventListener('toggle', follow, true);
    else if (event.target !== cover && event instanceof ToggleEvent && event.newState === 'open')
      raise();
  };
  document.addEventListener('toggle', follow, true);
  if (document.querySelector(':modal, :popover-open') !== null) raise();
}
