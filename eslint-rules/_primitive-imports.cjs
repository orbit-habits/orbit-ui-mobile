const PRIMITIVE_EXPORTS = {
  text: ['Text'],
  'personal-text': ['PersonalText'],
  'list-row': ['ListRow'],
  'picker-row': ['PickerRow'],
  'check-row': ['CheckRow'],
  'settings-group': ['SettingsGroup'],
  'row-list': ['RowList'],
  'question-row': ['QuestionRow'],
  'option-card': ['OptionCard'],
  chip: ['Chip'],
  'pill-button': ['Button', 'PillButton', 'PillLink'],
  'pro-badge': ['ProBadge'],
}

const TS_WRAPPERS = new Set(['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSTypeAssertion'])
const unwrap = (node) => { let cur = node; while (cur && TS_WRAPPERS.has(cur.type)) cur = cur.expression; return cur }
const importedName = (s) => s.imported.type === 'Identifier' ? s.imported.name : s.imported.value

function primitiveFile(source) {
  if (typeof source !== 'string' || !(source.startsWith('@/components/ui/') || source.startsWith('.'))) return null
  const file = source.split('/').at(-1)
  return Object.hasOwn(PRIMITIVE_EXPORTS, file) ? file : null
}

function trackPrimitiveImports() {
  const names = new Set(), namespaces = new Map(), aliases = []
  const isPrimitiveName = (name) => names.has(name)
  return {
    names,
    namespaces,
    ImportDeclaration(node) {
      if (node.importKind === 'type') return
      const file = primitiveFile(node.source.value)
      if (!file) return
      for (const s of node.specifiers) {
        if (s.type === 'ImportNamespaceSpecifier') namespaces.set(s.local.name, file)
        else if (s.type === 'ImportSpecifier' && s.importKind !== 'type' && PRIMITIVE_EXPORTS[file].includes(importedName(s))) names.add(s.local.name)
        else if (s.type === 'ImportDefaultSpecifier' && PRIMITIVE_EXPORTS[file].length === 1) names.add(s.local.name)
      }
    },
    VariableDeclarator(node) {
      if (node.id.type !== 'Identifier') return
      const init = unwrap(node.init)
      if (init?.type === 'Identifier') aliases.push([node.id.name, init.name])
      if (init?.type === 'MemberExpression' && !init.computed && init.object.type === 'Identifier' && init.property.type === 'Identifier') aliases.push([node.id.name, init.object.name, init.property.name])
    },
    resolveAliases() {
      for (let changed = true; changed;) {
        changed = false
        for (const [local, from, member] of aliases) {
          if (names.has(local)) continue
          const hit = member === undefined ? isPrimitiveName(from) : namespaces.has(from) && PRIMITIVE_EXPORTS[namespaces.get(from)].includes(member)
          if (hit) { names.add(local); changed = true }
        }
      }
    },
    isPrimitiveTag(tag) {
      if (tag.type === 'JSXIdentifier') return names.has(tag.name)
      return tag.type === 'JSXMemberExpression' && tag.object.type === 'JSXIdentifier' && namespaces.has(tag.object.name) && PRIMITIVE_EXPORTS[namespaces.get(tag.object.name)].includes(tag.property.name)
    },
  }
}

module.exports = { trackPrimitiveImports, unwrap }
