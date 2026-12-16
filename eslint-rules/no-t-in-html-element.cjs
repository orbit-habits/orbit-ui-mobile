const TS_WRAPPERS = new Set(['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSTypeAssertion'])
const unwrap = (node) => { let cur = node; while (cur && (TS_WRAPPERS.has(cur.type) || cur.type === 'AwaitExpression')) cur = cur.expression ?? cur.argument; return cur }
const TRANSLATOR_FACTORIES = new Set(['useTranslations', 'getTranslations'])

const calleeName = (call) => {
  const callee = unwrap(call?.callee)
  return callee?.type === 'Identifier' ? callee.name : null
}

const isHostTag = (tag) => (tag.type === 'JSXIdentifier' && /^[a-z]/.test(tag.name)) || (tag.type === 'JSXMemberExpression' && tag.object.type === 'JSXIdentifier' && tag.object.name === 'motion')

module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'Forbid a translated string rendered directly in an HTML element. Render it through the Text primitive.' },
    schema: [],
    messages: { noTInHtmlElement: 'Render the translated text through Text from @/components/ui/text instead of directly in an HTML element.' },
  },
  create(context) {
    const translators = new Set(['t']), holders = new Set(), containers = []
    const isTranslatorCall = (raw) => {
      const node = unwrap(raw)
      if (node?.type !== 'CallExpression') return false
      const callee = unwrap(node.callee)
      if (callee?.type === 'Identifier') return translators.has(callee.name)
      return callee?.type === 'MemberExpression' && !callee.computed && callee.object.type === 'Identifier' && translators.has(callee.object.name)
    }
    const rendersTranslation = (raw) => {
      const node = unwrap(raw)
      if (!node) return false
      if (isTranslatorCall(node)) return true
      if (node.type === 'Identifier') return holders.has(node.name)
      if (node.type === 'ConditionalExpression') return rendersTranslation(node.consequent) || rendersTranslation(node.alternate)
      if (node.type === 'LogicalExpression') return rendersTranslation(node.left) || rendersTranslation(node.right)
      if (node.type === 'BinaryExpression' && node.operator === '+') return rendersTranslation(node.left) || rendersTranslation(node.right)
      if (node.type === 'TemplateLiteral') return node.expressions.some(rendersTranslation)
      return false
    }
    return {
      VariableDeclarator(node) {
        const init = unwrap(node.init)
        if (node.id.type === 'Identifier' && init?.type === 'CallExpression' && TRANSLATOR_FACTORIES.has(calleeName(init))) translators.add(node.id.name)
      },
      JSXExpressionContainer(node) {
        if (node.parent?.type === 'JSXElement') containers.push(node)
      },
      'Program:exit'() {
        const constants = new Map()
        const visit = (scope) => {
          for (const variable of scope.variables) for (const def of variable.defs) if (def.type === 'Variable' && def.node.id.type === 'Identifier' && def.node.init) constants.set(def.node.id.name, def.node.init)
          scope.childScopes.forEach(visit)
        }
        visit(context.sourceCode.scopeManager.globalScope)
        holders.clear()
        for (let changed = true; changed;) {
          changed = false
          for (const [name, init] of constants) if (!holders.has(name) && rendersTranslation(init)) { holders.add(name); changed = true }
        }
        for (const container of containers) {
          if (isHostTag(container.parent.openingElement.name) && rendersTranslation(container.expression)) context.report({ node: container, messageId: 'noTInHtmlElement' })
        }
      },
    }
  },
}
