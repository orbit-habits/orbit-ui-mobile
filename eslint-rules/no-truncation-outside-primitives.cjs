const { getAttributeValueNode, getPropertyKeyName } = require('./_jsx-strings.cjs')

const FORBIDDEN_PROPS = new Set(['numberOfLines', 'ellipsizeMode'])
const CLASS_ATTRIBUTES = new Set(['className', 'class', 'tw'])
const TS_WRAPPERS = new Set(['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSTypeAssertion'])
const unwrap = (node) => { let cur = node; while (cur && TS_WRAPPERS.has(cur.type)) cur = cur.expression; return cur }

function stripTailwindVariants(token) {
  let depth = 0, start = 0
  for (let i = 0; i < token.length; i += 1) {
    if (token[i] === '[' || token[i] === '(') depth += 1
    else if (token[i] === ']' || token[i] === ')') depth = Math.max(0, depth - 1)
    else if (token[i] === ':' && depth === 0) start = i + 1
  }
  return token.slice(start).replace(/^!|!$/g, '')
}

function isForbiddenClassToken(token) {
  if (!token) return false
  const u = stripTailwindVariants(token)
  return u === 'truncate' || u === 'text-ellipsis' || u === 'line-clamp' || u.startsWith('line-clamp-') || /^\[text-overflow:(?:[^\]]*\]|$)/i.test(u)
}

function collectClassStrings(raw, consts, seen = new Set(), includeKeys = false) {
  const node = unwrap(raw)
  if (!node) return []
  if (node.type === 'Literal' && typeof node.value === 'string') return [node.value]
  if (node.type === 'TemplateLiteral') return [...node.quasis.map((q) => q.value.cooked ?? q.value.raw ?? ''), ...node.expressions.flatMap((e) => collectClassStrings(e, consts, seen))]
  if (node.type === 'BinaryExpression' && node.operator === '+') return [...collectClassStrings(node.left, consts, seen), ...collectClassStrings(node.right, consts, seen)]
  if (node.type === 'ConditionalExpression') return [...collectClassStrings(node.consequent, consts, seen), ...collectClassStrings(node.alternate, consts, seen)]
  if (node.type === 'LogicalExpression') return [...collectClassStrings(node.left, consts, seen), ...collectClassStrings(node.right, consts, seen)]
  if (node.type === 'ArrayExpression') return node.elements.flatMap((e) => collectClassStrings(e, consts, seen))
  if (node.type === 'CallExpression') return [...(node.callee?.type === 'MemberExpression' ? collectClassStrings(node.callee.object, consts, seen) : []), ...node.arguments.flatMap((a) => collectClassStrings(a, consts, seen, true))]
  if (node.type === 'ObjectExpression') return node.properties.flatMap((p) => p.type !== 'Property' ? [] : [...(includeKeys ? [getPropertyKeyName(p) ?? ''] : []), ...collectClassStrings(p.value, consts, seen)])
  if (node.type === 'MemberExpression') {
    const obj = node.object.type === 'Identifier' && consts.has(node.object.name) ? unwrap(consts.get(node.object.name)) : unwrap(node.object)
    if (!node.computed && node.property.type === 'Identifier' && obj?.type === 'ObjectExpression') {
      const match = obj.properties.find((p) => getPropertyKeyName(p) === node.property.name)
      return match ? collectClassStrings(match.value, consts, seen) : []
    }
    return collectClassStrings(node.object, consts, seen)
  }
  if (node.type === 'Identifier' && consts.has(node.name) && !seen.has(node.name)) return collectClassStrings(consts.get(node.name), consts, new Set([...seen, node.name]))
  return []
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
