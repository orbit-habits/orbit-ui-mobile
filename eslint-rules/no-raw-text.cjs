const TS_WRAPPERS = new Set(['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSTypeAssertion'])
const unwrap = (node) => { let cur = node; while (cur && TS_WRAPPERS.has(cur.type)) cur = cur.expression; return cur }
const importedName = (s) => s.imported.type === 'Identifier' ? s.imported.name : s.imported.value
const requireSource = (n) => n?.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'require' && n.arguments[0]?.type === 'Literal' ? n.arguments[0].value : null

module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'Forbid raw Text, Animated.Text and createAnimatedComponent(Text) from react-native outside text primitives.' },
    schema: [],
    messages: { noRawText: 'Render app text through Text from @/components/ui/text instead of raw react-native Text.' },
  },
  create(context) {
    const rawText = new Set(), rnNs = new Set(), animNs = new Set(), createAnim = new Set(), openings = []
    const isRn = (n) => n?.type === 'Identifier' && rnNs.has(n.name)
    const isAnim = (n) => (n?.type === 'Identifier' && animNs.has(n.name)) || (n?.type === 'MemberExpression' && !n.computed && isRn(unwrap(n.object)) && n.property.name === 'Animated')
    const isRawExpr = (raw) => {
      const n = unwrap(raw)
      return (n?.type === 'Identifier' && rawText.has(n.name)) || (n?.type === 'MemberExpression' && !n.computed && n.property.name === 'Text' && (isRn(unwrap(n.object)) || isAnim(unwrap(n.object))))
    }
    const isCreateCallee = (raw) => {
      const n = unwrap(raw)
      return (n?.type === 'Identifier' && createAnim.has(n.name)) || (n?.type === 'MemberExpression' && !n.computed && n.property.name === 'createAnimatedComponent' && (isAnim(unwrap(n.object)) || isRn(unwrap(n.object))))
    }
    const bindPattern = (pattern, map) => {
      for (const prop of pattern.properties) {
        if (prop.type !== 'Property' || prop.value.type !== 'Identifier') continue
        map[prop.key.type === 'Identifier' ? prop.key.name : prop.key.value]?.add(prop.value.name)
      }
    }
    return {
      ImportDeclaration(node) {
        if (node.importKind === 'type') return
        const src = node.source.value
        for (const s of node.specifiers) {
          if (s.type === 'ImportSpecifier' && s.importKind !== 'type') {
            const name = importedName(s)
            if (src === 'react-native' && name === 'Text') rawText.add(s.local.name)
            if (src === 'react-native' && name === 'Animated') animNs.add(s.local.name)
            if ((src === 'react-native' || src === 'react-native-reanimated') && name === 'createAnimatedComponent') createAnim.add(s.local.name)
            if (src === 'react-native-reanimated' && name === 'default') animNs.add(s.local.name)
          } else if (s.type === 'ImportDefaultSpecifier' || s.type === 'ImportNamespaceSpecifier') {
            if (src === 'react-native') rnNs.add(s.local.name)
            if (src === 'react-native-reanimated') animNs.add(s.local.name)
          }
        }
      },
      VariableDeclarator(node) {
        const init = unwrap(node.init), req = requireSource(init)
        if (req === 'react-native') {
          if (node.id.type === 'Identifier') rnNs.add(node.id.name)
          if (node.id.type === 'ObjectPattern') bindPattern(node.id, { Text: rawText, Animated: animNs, createAnimatedComponent: createAnim })
        } else if (req === 'react-native-reanimated') {
          if (node.id.type === 'Identifier') animNs.add(node.id.name)
          if (node.id.type === 'ObjectPattern') bindPattern(node.id, { default: animNs, createAnimatedComponent: createAnim })
        } else if (node.id.type === 'Identifier') {
          if (isRawExpr(init) || (init?.type === 'CallExpression' && isCreateCallee(init.callee) && isRawExpr(init.arguments[0]))) rawText.add(node.id.name)
          else if (isAnim(init)) animNs.add(node.id.name)
        } else if (node.id.type === 'ObjectPattern') {
          if (isRn(init)) bindPattern(node.id, { Text: rawText, Animated: animNs, createAnimatedComponent: createAnim })
          else if (isAnim(init)) bindPattern(node.id, { Text: rawText, createAnimatedComponent: createAnim })
        }
      },
      JSXOpeningElement(node) { openings.push(node) },
      'Program:exit'() {
        for (const node of openings) {
          const tag = node.name
          const hit = (tag.type === 'JSXIdentifier' && !/^[a-z]/.test(tag.name) && rawText.has(tag.name)) ||
            (tag.type === 'JSXMemberExpression' && tag.property.name === 'Text' && (
              (tag.object.type === 'JSXIdentifier' && (rnNs.has(tag.object.name) || animNs.has(tag.object.name))) ||
              (tag.object.type === 'JSXMemberExpression' && tag.object.object.type === 'JSXIdentifier' && rnNs.has(tag.object.object.name) && tag.object.property.name === 'Animated')
            ))
          if (hit) context.report({ node, messageId: 'noRawText' })
        }
      },
    }
  },
}
