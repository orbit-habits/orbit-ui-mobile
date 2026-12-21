const STORE_HOOK = /^use([A-Z]\w*)?Store$/

module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'Require a selector on a store read (CODING_STANDARDS.md PERF-5).' },
    schema: [],
    messages: {
      storeSelectorRequired:
        'A store read passes a selector (CODING_STANDARDS.md PERF-5). {{name}}() renders on each change of the store. Select one field, or wrap the selector in useShallow for more than one.',
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const { callee } = node
        if (node.arguments.length > 0 || callee.type !== 'Identifier' || !STORE_HOOK.test(callee.name)) return
        context.report({ node, messageId: 'storeSelectorRequired', data: { name: callee.name } })
      },
    }
  },
}
