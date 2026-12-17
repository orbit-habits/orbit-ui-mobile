const PRESS_HANDLERS = new Set(['onPressIn', 'onPressOut'])
const SETTER_NAME = /^set[A-Z]/
const TIMERS = new Set(['setTimeout', 'setInterval', 'setImmediate'])
const STATE_HOOK = /^use(\w*State|Reducer)$/
const TYPE_WRAPPERS = new Set(['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSTypeAssertion'])
const isFn = (node) => node?.type === 'ArrowFunctionExpression' || node?.type === 'FunctionExpression' || node?.type === 'FunctionDeclaration'

module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'Ban React state setters in onPressIn and onPressOut handlers (CODING_STANDARDS.md PERF-2).' },
    schema: [],
    messages: {
      noStateOnPress: 'Press feedback never waits on a React render (CODING_STANDARDS.md PERF-2). Hold press state in a Reanimated shared value instead of calling a React state setter in onPressIn or onPressOut.',
    },
  },
  create(context) {
    const source = context.sourceCode
    const variableOf = (id) => {
      for (let scope = source.getScope(id); scope; scope = scope.upper) {
        const found = scope.set.get(id.name)
        if (found) return found
      }
      return null
    }
    const unwrap = (node) => (node && TYPE_WRAPPERS.has(node.type) ? unwrap(node.expression) : node)
    const calleeName = (callee) => {
      if (callee.type === 'MemberExpression' && !callee.computed) return callee.property.name
      if (callee.type !== 'Identifier') return null
      const imported = variableOf(callee)?.defs[0]
      return imported?.type === 'ImportBinding' && imported.node.imported ? imported.node.imported.name : callee.name
    }
    const localFn = (raw) => {
      const node = unwrap(raw)
      if (isFn(node)) return node
      if (node?.type === 'CallExpression' && calleeName(node.callee) === 'useCallback') return localFn(node.arguments[0])
      if (node?.type !== 'Identifier') return null
      const def = variableOf(node)?.defs[0]
      if (def?.type === 'FunctionName') return def.node
      return def?.type === 'Variable' && def.node.id.type === 'Identifier' ? localFn(def.node.init) : null
    }
    const isSetter = (node) => {
      if (node?.type !== 'Identifier' || TIMERS.has(node.name)) return false
      const def = variableOf(node)?.defs[0]
      if (def?.type === 'ImportBinding') return false
      if (def?.type === 'Variable' && def.node.id.type === 'ArrayPattern') {
        const init = unwrap(def.node.init)
        const hook = init?.type === 'CallExpression' ? calleeName(init.callee) : null
        return Boolean(hook && STATE_HOOK.test(hook)) && def.node.id.elements[1]?.name === node.name
      }
      if (localFn(node)) return false
      return SETTER_NAME.test(node.name)
    }
    const touchesState = (raw, seen) => {
      const expr = unwrap(raw)
      if (!expr || seen.has(expr)) return false
      if (expr.type === 'ConditionalExpression') return touchesState(expr.consequent, seen) || touchesState(expr.alternate, seen)
      if (expr.type === 'LogicalExpression') return touchesState(expr.left, seen) || touchesState(expr.right, seen)
      if (isSetter(expr)) return true
      if (expr.type === 'Identifier') {
        const def = variableOf(expr)?.defs[0]
        if (def?.type === 'Variable' && def.node.id.type === 'Identifier' && !localFn(def.node.init)) {
          seen.add(expr)
          return touchesState(def.node.init, seen)
        }
      }
      const fn = localFn(expr)
      if (!fn || seen.has(fn)) return false
      seen.add(fn)
      let found = false
      const walk = (node) => {
        if (found || !node || typeof node.type !== 'string' || (node !== fn.body && isFn(node))) return
        if (node.type === 'CallExpression' && (isSetter(node.callee) || node.arguments.some(isSetter) || touchesState(node.callee, seen))) {
          found = true
          return
        }
        for (const key of Object.keys(node)) {
          if (key === 'parent') continue
          const child = node[key]
          if (Array.isArray(child)) child.forEach(walk)
          else if (child && typeof child === 'object') walk(child)
        }
      }
      walk(fn.body)
      return found
    }
    const keyName = (key, computed) => {
      if (!computed && key.type === 'Identifier') return key.name
      return key.type === 'Literal' && typeof key.value === 'string' ? key.value : null
    }
    return {
      JSXAttribute(node) {
        if (node.name.type !== 'JSXIdentifier' || !PRESS_HANDLERS.has(node.name.name)) return
        const expr = node.value?.type === 'JSXExpressionContainer' ? node.value.expression : null
        if (expr && touchesState(expr, new Set())) context.report({ node, messageId: 'noStateOnPress' })
      },
      Property(node) {
        if (node.parent.type !== 'ObjectExpression' || node.kind !== 'init') return
        const name = keyName(node.key, node.computed)
        if (name && PRESS_HANDLERS.has(name) && touchesState(node.value, new Set())) {
          context.report({ node, messageId: 'noStateOnPress' })
        }
      },
      AssignmentExpression(node) {
        if (node.left.type !== 'MemberExpression') return
        const name = keyName(node.left.property, node.left.computed)
        if (name && PRESS_HANDLERS.has(name) && touchesState(node.right, new Set())) {
          context.report({ node, messageId: 'noStateOnPress' })
        }
      },
    }
  },
}
