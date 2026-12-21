const QUERY_HOOK = /^use(?:Suspense)?(?:Infinite)?Query$|^use[A-Z]\w*Query$/
const QUERY_NAME = /(?:^|[a-z0-9_$])[Qq]uery$/

function queryHookCall(init) {
  return init?.type === 'CallExpression' && init.callee.type === 'Identifier' && QUERY_HOOK.test(init.callee.name)
}

function findVariable(scope, name) {
  for (let current = scope; current; current = current.upper) {
    const variable = current.set.get(name)
    if (variable) return variable
  }
  return null
}

module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'Forbid spreading a TanStack Query result (CODING_STANDARDS.md PERF-6).' },
    schema: [],
    messages: {
      noQuerySpread:
        'A data hook returns named fields, never a spread TanStack Query result (CODING_STANDARDS.md PERF-6). Spreading {{name}} reads every field, so it turns off tracked properties. Return the fields the caller reads.',
    },
  },
  create(context) {
    const { sourceCode } = context

    function isQueryResult(argument, node) {
      if (argument.type !== 'Identifier') return false
      if (QUERY_NAME.test(argument.name)) return true
      const variable = findVariable(sourceCode.getScope(node), argument.name)
      return Boolean(variable?.defs.some((def) => def.node.type === 'VariableDeclarator' && def.node.id.type === 'Identifier' && queryHookCall(def.node.init)))
    }

    function check(node) {
      if (!isQueryResult(node.argument, node)) return
      context.report({ node, messageId: 'noQuerySpread', data: { name: node.argument.name } })
    }

    return {
      'ObjectExpression > SpreadElement': check,
      JSXSpreadAttribute: check,
    }
  },
}
