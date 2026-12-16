const { getAttributeValueNode } = require('./_jsx-strings.cjs')
const { CLASS_ATTRIBUTES, collectClassStrings, stripTailwindVariants } = require('./_class-strings.cjs')

const ARBITRARY_TEXT_SIZE = /^text-\[(?:length:)?\d*\.?\d+px\](?:\/.+)?$/i

module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'Forbid an arbitrary pixel text size class such as text-[13px].' },
    schema: [],
    messages: { noArbitraryTextSize: 'Do not use `{{token}}`. Set the size through a type role of the Text primitive.' },
  },
  create(context) {
    const consts = new Map(), classAttrs = []
    return {
      VariableDeclarator(node) { if (node.id.type === 'Identifier' && node.init) consts.set(node.id.name, node.init) },
      JSXAttribute(node) { if (node.name?.type === 'JSXIdentifier' && CLASS_ATTRIBUTES.has(node.name.name)) classAttrs.push(node) },
      'Program:exit'() {
        for (const attr of classAttrs) {
          for (const str of collectClassStrings(getAttributeValueNode(attr), consts)) {
            for (const token of str.split(/\s+/)) {
              if (token && ARBITRARY_TEXT_SIZE.test(stripTailwindVariants(token))) context.report({ node: attr, messageId: 'noArbitraryTextSize', data: { token } })
            }
          }
        }
      },
    }
  },
}
