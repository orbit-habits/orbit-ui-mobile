const { getPropertyKeyName } = require('./_jsx-strings.cjs')
const { trackPrimitiveImports, unwrap } = require('./_primitive-imports.cjs')

const ESCAPE_PROP = /^(?:style|className)$|(?:Style|ClassName)$/

module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'Forbid style and className props on a text or row primitive.' },
    schema: [],
    messages: { noStyleOnPrimitive: 'Do not pass `{{name}}` to a primitive. Set the look through the declared props of the primitive.' },
  },
  create(context) {
    const tracked = trackPrimitiveImports(), consts = new Map(), openings = []
    return {
      ImportDeclaration: tracked.ImportDeclaration,
      VariableDeclarator(node) {
        tracked.VariableDeclarator(node)
        if (node.id.type === 'Identifier' && node.init) consts.set(node.id.name, node.init)
      },
      JSXOpeningElement(node) { openings.push(node) },
      'Program:exit'() {
        tracked.resolveAliases()
        for (const opening of openings) {
          if (!tracked.isPrimitiveTag(opening.name)) continue
          for (const attr of opening.attributes) {
            if (attr.type === 'JSXAttribute') {
              if (attr.name?.type === 'JSXIdentifier' && ESCAPE_PROP.test(attr.name.name)) context.report({ node: attr, messageId: 'noStyleOnPrimitive', data: { name: attr.name.name } })
              continue
            }
            const arg = unwrap(attr.argument), target = arg?.type === 'Identifier' ? unwrap(consts.get(arg.name)) : arg
            if (target?.type !== 'ObjectExpression') continue
            for (const prop of target.properties) {
              const name = getPropertyKeyName(prop)
              if (name && ESCAPE_PROP.test(name)) context.report({ node: attr, messageId: 'noStyleOnPrimitive', data: { name } })
            }
          }
        }
      },
    }
  },
}
