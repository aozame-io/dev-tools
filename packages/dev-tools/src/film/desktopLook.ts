/** デスクトップ（desktop.ts）の見た目。openbox に渡す設定と、窓の枠の色 */

/** 閉じるボタンの絵（X のビットマップ） */
const CLOSE = `#define close_width 12
#define close_height 12
static unsigned char close_bits[] = {
  0x03, 0x0c, 0x07, 0x0e, 0x0e, 0x07, 0x9c, 0x03, 0xf8, 0x01, 0xf0, 0x00,
  0xf0, 0x00, 0xf8, 0x01, 0x9c, 0x03, 0x0e, 0x07, 0x07, 0x0e, 0x03, 0x0c };
`;

/** 窓の枠の既定の見た目（openbox の themerc） */
const THEMERC = `border.width: 1
border.color: #c4c7cc
padding.width: 10
padding.height: 7
window.handle.width: 0
window.client.padding.width: 0
window.label.text.justify: center
window.active.title.bg: flat solid
window.active.title.bg.color: #e8eaed
window.inactive.title.bg: flat solid
window.inactive.title.bg.color: #f5f6f7
window.active.label.bg: parentrelative
window.inactive.label.bg: parentrelative
window.active.label.text.color: #1f2328
window.inactive.label.text.color: #818890
window.active.button.*.bg: parentrelative
window.inactive.button.*.bg: parentrelative
window.active.button.*.image.color: #59616b
window.inactive.button.*.image.color: #a9afb6
`;

/** 題の書体は、fontconfig（desktopFonts.ts）が決めるので、名前を書かない */
const settings = (dialog: { width: number; height: number }): string => `<?xml version="1.0"?>
<openbox_config xmlns="http://openbox.org/3.4/rc">
<theme><name>Film</name><titleLayout>LC</titleLayout><font place="ActiveWindow"><size>11</size><weight>Bold</weight></font><font place="InactiveWindow"><size>11</size></font></theme>
<applications><application type="dialog"><size><width>${String(dialog.width)}</width><height>${String(dialog.height)}</height></size><position force="yes"><x>center</x><y>center</y></position></application></applications>
<mouse><context name="Client"><mousebind button="Left" action="Press"><action name="Focus"/><action name="Raise"/></mousebind></context><context name="Close"><mousebind button="Left" action="Click"><action name="Close"/></mousebind></context></mouse>
</openbox_config>
`;

/** openbox が読むファイル。名前は、ホームのフォルダーから */
export function lookFiles(
  { width, height }: { width: number; height: number },
  themerc = THEMERC,
): Record<
  'openbox.xml' | 'themes/Film/openbox-3/themerc' | 'themes/Film/openbox-3/close.xbm',
  string
> {
  // ダイアログは、デスクトップに収まる大きさで真ん中に出す
  const dialog = { width: Math.round(width * 0.81), height: Math.round(height * 0.78) };
  return {
    'openbox.xml': settings(dialog),
    'themes/Film/openbox-3/themerc': themerc,
    'themes/Film/openbox-3/close.xbm': CLOSE,
  };
}
