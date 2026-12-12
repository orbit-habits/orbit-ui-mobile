"use strict"

const QUERY_CLIENT_METHODS = new Set(["cancelQueries", "ensureInfiniteQueryData", "ensureQueryData", "fetchInfiniteQuery", "fetchQuery", "getQueriesData", "getQueryData", "getQueryState", "invalidateQueries", "prefetchInfiniteQuery", "prefetchQuery", "refetchQueries", "removeQueries", "resetQueries", "setQueriesData", "setQueryData"])
const TRANSLATORS = new Set(["t", "translate"])
const CALL_MATCHER = /^(toHaveBeenCalled|toBeCalled|toHaveBeenLastCalled|toHaveBeenNthCalled)/
const CALL_RECORDS = new Set(["calls", "lastCall", "results", "invocationCallOrder"])

const nameOf = (node) => {
  if (node.type === "Identifier") return node.name
  if (node.type === "MemberExpression" && !node.computed) return node.property.name
  return null
}

const unwrap = (node) => {
  if (["TSAsExpression", "TSNonNullExpression", "TSSatisfiesExpression"].includes(node.type)) return unwrap(node.expression)
  if (node.type === "ChainExpression") return unwrap(node.expression)
  const isMocked = node.type === "CallExpression" && node.callee.type === "MemberExpression" && node.callee.property.name === "mocked"
  return isMocked && node.arguments[0] ? unwrap(node.arguments[0]) : node
}

const spiesOnQueryClient = (init) => {
  for (let node = init; node.type === "CallExpression" && node.callee.type === "MemberExpression"; node = node.callee.object) {
    if (node.callee.property.name === "spyOn") return QUERY_CLIENT_METHODS.has(node.arguments[1]?.value)
  }
  return false
}

const findVariable = (scope, name) => {
  for (let current = scope; current; current = current.upper) {
    const variable = current.set.get(name)
    if (variable) return variable
  }
  return null
}

module.exports = {
  meta: {
    type: "problem",
    docs: {
      description: "Ban a test assertion on the calls of a QueryClient method or of a translator (CODING_STANDARDS.md TEST-8).",
    },
    schema: [],
    messages: {
      cacheSpy:
        "This assertion reads the calls of `{{name}}`, so it passes while the cache is wrong (CODING_STANDARDS.md TEST-8). Use a real QueryClient and assert the cached data, the query state, the rendered text or the number of network reads.",
      translatorSpy:
        "This assertion reads the calls of the translator `{{name}}`, so it passes while nothing is shown (CODING_STANDARDS.md TEST-8). Assert the rendered text or the returned state.",
    },
  },
  create(context) {
    const sourceCode = context.sourceCode
    const aliases = new Set()
    const spyBindings = new Set()
    const subjects = []

    const isQueryClientSpyOn = (identifier) => {
      const variable = findVariable(sourceCode.getScope(identifier), identifier.name)
      const init = variable?.defs[0]?.node.init
      return Boolean(init) && spiesOnQueryClient(init)
    }

    const report = ({ node, spy }) => {
      const name = nameOf(spy)
      const text = sourceCode.getText(spy)
      if (TRANSLATORS.has(name)) context.report({ node, messageId: "translatorSpy", data: { name: text } })
      else if (QUERY_CLIENT_METHODS.has(name) || aliases.has(text) || (spy.type === "Identifier" && spyBindings.has(spy.name)) || (spy.type === "Identifier" && isQueryClientSpyOn(spy))) {
        context.report({ node, messageId: "cacheSpy", data: { name: text } })
      }
    }

    return {
      Property(node) {
        if (node.key.type !== "Identifier" || !QUERY_CLIENT_METHODS.has(node.key.name)) return
        if (node.value.type === "Identifier" || node.value.type === "MemberExpression") aliases.add(sourceCode.getText(node.value))
      },
      VariableDeclarator(node) {
        if (node.id.type === "Identifier" && node.init && spiesOnQueryClient(node.init)) spyBindings.add(node.id.name)
      },
      "MemberExpression[object.property.name='mock']"(node) {
        if (!CALL_RECORDS.has(node.property.name)) return
        const isInExpect = sourceCode
          .getAncestors(node)
          .some((ancestor) => ancestor.type === "CallExpression" && ancestor.callee.name === "expect")
        if (isInExpect) subjects.push({ node, spy: unwrap(node.object.object) })
      },
      "CallExpression[callee.type='MemberExpression']"(node) {
        if (!CALL_MATCHER.test(node.callee.property.name ?? "")) return
        let expectCall = node.callee.object
        while (expectCall.type === "MemberExpression") expectCall = expectCall.object
        if (expectCall.type !== "CallExpression" || expectCall.callee.name !== "expect" || !expectCall.arguments[0]) return
        subjects.push({ node, spy: unwrap(expectCall.arguments[0]) })
      },
      "Program:exit"() {
        subjects.forEach(report)
      },
    }
  },
}
