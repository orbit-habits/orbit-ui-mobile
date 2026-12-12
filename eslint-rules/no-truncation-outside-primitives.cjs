const { getAttributeValueNode, getPropertyKeyName } = require('./_jsx-strings.cjs')
const { CLASS_ATTRIBUTES, collectClassStrings, stripTailwindVariants, unwrap } = require('./_class-strings.cjs')

const FORBIDDEN_PROPS = new Set(['numberOfLines', 'ellipsizeMode'])

function isForbiddenClassToken(token) {
  if (!token) return false
  const u = stripTailwindVariants(token)
  return u === 'truncate' || u === 'text-ellipsis' || u === 'line-clamp' || u.startsWith('line-clamp-') || /^\[text-overflow:(?:[^\]]*\]|$)/i.test(u)
}

module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'Forbid text truncation props and classes outside the shared text primitives.' },
    schema: [],
    messages: {
      noTruncationProp: 'Do not set `{{name}}` outside the Text primitive. Pass `fit="label"`, `fit="prose"`, or `fit="user"` to Text.',
      noTruncationClass: 'Do not use `{{token}}` outside the Text primitive. Pass `fit="label"`, `fit="prose"`, or `fit="user"` to Text.',
    },
  },
  create(context) {
    const consts = new Map(), classAttrs = [], spreads = []
    return {
      VariableDeclarator(node) { if (node.id.type === 'Identifier' && node.init) consts.set(node.id.name, node.init) },
      JSXAttribute(node) {
        if (!node.name || node.name.type !== 'JSXIdentifier') return
        if (FORBIDDEN_PROPS.has(node.name.name)) context.report({ node, messageId: 'noTruncationProp', data: { name: node.name.name } })
        else if (CLASS_ATTRIBUTES.has(node.name.name)) classAttrs.push(node)
      },
      JSXSpreadAttribute(node) { spreads.push(node) },
      'Program:exit'() {
        for (const attr of classAttrs) {
          for (const str of collectClassStrings(getAttributeValueNode(attr), consts)) {
            for (const token of str.split(/\s+/)) if (isForbiddenClassToken(token)) context.report({ node: attr, messageId: 'noTruncationClass', data: { token } })
          }
        }
        for (const spread of spreads) {
          const arg = unwrap(spread.argument), target = arg?.type === 'Identifier' ? unwrap(consts.get(arg.name)) : arg
          if (target?.type !== 'ObjectExpression') continue
          for (const prop of target.properties) {
            const name = getPropertyKeyName(prop)
            if (name && FORBIDDEN_PROPS.has(name)) context.report({ node: spread, messageId: 'noTruncationProp', data: { name } })
          }
        }
      },
    }
  },
}
