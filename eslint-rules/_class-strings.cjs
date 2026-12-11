const { getAttributeValueNode, getPropertyKeyName } = require('./_jsx-strings.cjs')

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

module.exports = { CLASS_ATTRIBUTES, collectClassStrings, stripTailwindVariants, unwrap }
