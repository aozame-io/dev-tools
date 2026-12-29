/**
 * JSX の決まり（oxlint の `jsPlugins`。oxlint.json が読む）。
 *
 * `no-restricted-syntax` に書くと、使う側が同じルールに 1 つ足しただけで、共通のほうが丸ごと置き換わって黙って消える。
 * 1 つずつ名前のあるルールにして、足しても消えず、1 つだけ外せるようにしている。
 */

/** HTML の要素。`my-stack` のような独自の要素や、`Stack` のような部品の props は、同じ名前でも別のもの */
const HTML_ELEMENT = '/^[a-z][a-z0-9]*$/';

/**
 * @typedef {{ options?: [{ components?: string[] }?], report: (problem: { node: unknown, message: string }) => void }} Context
 * @typedef {{ meta?: { schema: unknown[] }, create: (context: Context) => Record<string, (node: unknown) => void> }} Rule
 */

/**
 * セレクターに合うものを止めるルール
 * @param {string} selector
 * @param {string} message
 * @returns {Rule}
 */
const ban = (selector, message) => ({
  create: (context) => ({
    [selector]: (node) => {
      context.report({ node, message });
    },
  }),
});

export default {
  meta: { name: 'jsx-safety' },
  rules: {
    // `dangerouslySetInnerHTML={…}` は react/no-danger が止める。ここは、ほかの名前と、`{...{ srcDoc }}` の形
    'no-html-string': ban(
      ':matches(JSXAttribute[name.name=/^(innerHTML|outerHTML|srcDoc|srcdoc)$/], JSXSpreadAttribute Property:matches([key.name=/^(dangerouslySetInnerHTML|innerHTML|outerHTML|srcDoc|srcdoc)$/], [key.value=/^(dangerouslySetInnerHTML|innerHTML|outerHTML|srcDoc|srcdoc)$/]))',
      'HTML を文字で渡さない。中に書かれたスクリプトが動く。要素として書く。',
    ),
    // 部品の `only="…"` や `onLabel="…"` は、ただの文字の props なので見ない。`onClick={null}` も文字ではない
    'no-string-handler': ban(
      `JSXOpeningElement[name.name=${HTML_ELEMENT}] > JSXAttribute[name.name=/^on[A-Za-z]+$/]:matches([value.type='Literal'], [value.expression.type='Literal'][value.expression.raw=/^['"]/], [value.expression.type='TemplateLiteral'])`,
      'on… には関数を渡す。文字で書いたスクリプトは CSP で止まり、差し込みの入口にもなる。',
    ),
    'no-obsolete-attribute': ban(
      `JSXOpeningElement[name.name=${HTML_ELEMENT}] > JSXAttribute[name.name=/^(align|valign|vAlign|bgcolor|bgColor|border|cellpadding|cellPadding|cellspacing|cellSpacing|frameborder|frameBorder|hspace|vspace|marginheight|marginHeight|marginwidth|marginWidth|noshade|noShade|nowrap|noWrap|scrolling|clear|link|vlink|alink)$/]`,
      'いまの HTML に無い属性。見た目は CSS で決める。',
    ),
    'no-obsolete-element': ban(
      'JSXOpeningElement[name.name=/^(acronym|applet|basefont|big|center|dir|font|frame|frameset|marquee|noframes|strike|tt)$/]',
      'いまの HTML に無い要素。見た目は CSS で決める。',
    ),
    // React の onChange は打つたびに動くので、oxlint.json では入れない。Preact と hono/jsx の側で入れる（README.md）。
    // チェックボックスなどは change でよい。`type={…}` は何の欄か分からないので見ない。
    // 文字の欄の部品があれば `{ "components": ["TextField"] }` で足す
    'text-field-on-input': {
      meta: {
        schema: [
          {
            type: 'object',
            properties: { components: { type: 'array', items: { type: 'string' } } },
            additionalProperties: false,
          },
        ],
      },
      /** @param {Context} context */
      create: (context) => {
        const names = ['input', 'textarea', ...(context.options?.[0]?.components ?? [])].join('|');
        return ban(
          `JSXOpeningElement[name.name=/^(${names})$/]:not(:has(> JSXAttribute[name.name='type'][value.value=/^(checkbox|radio|file)$/])):not(:has(> JSXAttribute[name.name='type'][value.type='JSXExpressionContainer'])) > JSXAttribute[name.name='onChange']`,
          '文字の欄は onInput と書く。Preact の onChange は、欄を離れるまで動かない。',
        ).create(context);
      },
    },
  },
};
