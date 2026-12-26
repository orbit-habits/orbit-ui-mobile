const MIN_INTERVAL_MS = 100
const SETTER_NAME = /^set[A-Z]/
const TIMERS = new Set(['setTimeout', 'setInterval', 'setImmediate'])
const STATE_HOOK = /^use(\w*State|Reducer)$/
const isFn = (node) => node?.type === 'ArrowFunctionExpression' || node?.type === 'FunctionExpression' || node?.type === 'FunctionDeclaration'

module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'Ban React state setters in animation frames and in intervals under 100 ms (CODING_STANDARDS.md PERF-1).' },
    schema: [],
    messages: {
      noStateInFrame: 'Continuous motion runs outside React (CODING_STANDARDS.md PERF-1). Use CSS, the Web Animations API or ref writes on web, and Reanimated shared values on mobile.',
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
    const constValue = (node) => {
      if (node?.type === 'Literal' && typeof node.value === 'number') return node.value
      if (node?.type === 'BinaryExpression' && ['*', '/'].includes(node.operator)) {
        const left = constValue(node.left)
        const right = constValue(node.right)
        if (left === null || right === null) return null
        return node.operator === '*' ? left * right : left / right
      }
      if (node?.type !== 'Identifier') return null
      const def = variableOf(node)?.defs[0]
      return def?.type === 'Variable' && def.parent.kind === 'const' ? constValue(def.node.init) : null
    }
    const calleeName = (callee) => {
      if (callee.type === 'MemberExpression' && !callee.computed) return callee.property.name
      if (callee.type !== 'Identifier') return null
      const imported = variableOf(callee)?.defs[0]
      return imported?.type === 'ImportBinding' && imported.node.imported ? imported.node.imported.name : callee.name
    }
    const isSetter = (node) => {
      if (node?.type !== 'Identifier' || TIMERS.has(node.name)) return false
      const def = variableOf(node)?.defs[0]
      if (def?.type === 'ImportBinding') return false
      if (def?.type === 'Variable' && def.node.id.type === 'ArrayPattern') {
        const init = def.node.init
        const hook = init?.type === 'CallExpression' ? calleeName(init.callee) : null
        return Boolean(hook && STATE_HOOK.test(hook)) && def.node.id.elements[1]?.name === node.name
      }
      return SETTER_NAME.test(node.name)
    }
    const localFn = (node) => {
      if (isFn(node)) return node
      if (node?.type === 'CallExpression' && calleeName(node.callee) === 'useCallback') return localFn(node.arguments[0])
      if (node?.type !== 'Identifier') return null
      const def = variableOf(node)?.defs[0]
      if (def?.type === 'FunctionName') return def.node
      return def?.type === 'Variable' && def.node.id.type === 'Identifier' ? localFn(def.node.init) : null
    }
    const touchesState = (callback, seen) => {
      if (isSetter(callback)) return true
      const fn = localFn(callback)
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
    const frameCallback = (node) => {
      const name = calleeName(node.callee)
      if (name === 'requestAnimationFrame') return node.arguments[0]
      if (name === 'runOrbitReadClock') return node.arguments[1]
      if (name === 'runOrbitLoopClock') return node.arguments[2]
      if (name !== 'setInterval') return null
      const delay = node.arguments[1] ? constValue(node.arguments[1]) : 0
      return delay !== null && delay < MIN_INTERVAL_MS ? node.arguments[0] : null
    }
    return {
      CallExpression(node) {
        const callback = frameCallback(node)
        if (callback && touchesState(callback, new Set())) context.report({ node, messageId: 'noStateInFrame' })
      },
    }
  },
}
