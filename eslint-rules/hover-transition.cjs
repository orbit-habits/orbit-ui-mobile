const { getAttributeValueNode } = require('./_jsx-strings.cjs')
const { BREAKPOINTS, MEDIA_VARIANTS, isSupportedVariant, compareVariants } = require('./_hover-variant-order.cjs')

const HOVER_VARIANT = /^(?:hover|group-hover(?:\/[^:]+)?)$/
const MOTION = new Set(['habit-control-motion', 'orbit-pill-action', 'orbit-menu-item', 'chip', 'icon-btn'])
const BACKGROUND_TRANSITIONS = new Set(['transition', 'transition-colors', 'transition-all', 'transition-none'])

function combineBranches(nodes) {
  return nodes.reduce((branches, node) => branches.flatMap((branch) =>
    collectClassBranches(node).map((sibling) => [...branch, ...sibling]),
  ), [[]])
}

function collectClassBranches(node) {
  if (node == null) return [[]]
  if (node.type === 'Literal' && typeof node.value === 'string') return [[node.value]]
  if (node.type === 'TemplateLiteral') {
    return combineBranches(node.expressions).map((branch) => [
      ...node.quasis.map((quasi) => quasi.value.cooked ?? quasi.value.raw ?? ''), ...branch,
    ])
  }
  if (node.type === 'ConditionalExpression') {
    return [...collectClassBranches(node.consequent), ...collectClassBranches(node.alternate)]
  }
  if (node.type === 'LogicalExpression') {
    if (node.operator === '&&') return [[], ...collectClassBranches(node.right)]
    return [...collectClassBranches(node.left), ...collectClassBranches(node.right)]
  }
  if (node.type === 'BinaryExpression' && node.operator === '+') return combineBranches([node.left, node.right])
  if (node.type === 'ArrayExpression') return combineBranches(node.elements)
  if (node.type === 'CallExpression') {
    const receiver = node.callee.type === 'MemberExpression' ? [node.callee.object] : []
    return combineBranches([...receiver, ...node.arguments])
  }
  if (node.type === 'ObjectExpression') {
    return combineBranches(node.properties.filter((property) => property.type === 'Property').map((property) => property.value))
  }
  return [[]]
}

function splitOutsideBrackets(name, separator) {
  const segments = []
  let depth = 0
  let start = 0
  for (let index = 0; index < name.length; index += 1) {
    const character = name[index]
    if (character === '[' || character === '(') depth += 1
    if (character === ']' || character === ')') depth -= 1
    if (character === separator && depth === 0) {
      segments.push(name.slice(start, index))
      start = index + 1
    }
  }
  return [...segments, name.slice(start)]
}

function parseClass(name) {
  const segments = splitOutsideBrackets(name, ':')
  const utility = segments.at(-1)
  return { name, variants: segments.slice(0, -1), utility: utility.replace(/^!|!$/g, ''), important: utility.startsWith('!') || utility.endsWith('!') }
}

function setsTransitionProperty(utility) {
  return MOTION.has(utility) || utility === 'transition' || utility.startsWith('transition-') || utility.startsWith('[transition-property:')
}

function coversBackground(utility) {
  if (MOTION.has(utility) || BACKGROUND_TRANSITIONS.has(utility)) return true
  const properties = /^(?:transition-\[([^\]]+)\]|\[transition-property:([^\]]+)\])$/.exec(utility)
  return properties !== null && (properties[1] ?? properties[2]).split(',')
    .some((property) => ['background-color', 'background', 'all'].includes(property.replaceAll('_', ' ').trim()))
}

function targetsDescendant(variant) {
  return variant === '*' || variant === '**' || (variant.startsWith('[') && variant.includes('&') && /[>+~_]/.test(variant))
}

function variantCovers(base, hover) {
  if (base === hover) return true
  return targetsDescendant(base) && base.endsWith(']') && hover.startsWith(base.slice(0, -1))
    && /^(?::(?:enabled|disabled|active|focus|focus-visible|focus-within|checked))+\]$/.test(hover.slice(base.length - 1))
}

function coversTarget(transition, hover) {
  if (transition.variants.some((variant) => HOVER_VARIANT.test(variant))) return false
  const hoverTargets = hover.variants.filter(targetsDescendant)
  const transitionTargets = transition.variants.filter(targetsDescendant)
  if (hoverTargets.length !== transitionTargets.length || !transitionTargets.every((target, index) => variantCovers(target, hoverTargets[index]))) return false
  return transition.variants.every((variant) => variant === 'motion-safe' || hover.variants.some((hoverVariant) => variantCovers(variant, hoverVariant)))
}

function overlapsTarget(candidate, hover) {
  const hoverTargets = hover.variants.filter(targetsDescendant)
  const candidateTargets = candidate.variants.filter(targetsDescendant)
  return hoverTargets.length === candidateTargets.length && candidateTargets.every((target, index) =>
    variantCovers(target, hoverTargets[index]) || variantCovers(hoverTargets[index], target))
}

function backgroundIndexes(utility) {
  const properties = /^(?:transition-\[([^\]]+)\]|\[transition-property:([^\]]+)\])$/.exec(utility)
  if (properties === null) return [utility === 'transition-colors' || utility === 'transition' ? 1 : 0]
  return splitOutsideBrackets(properties[1] ?? properties[2], ',')
    .flatMap((property, index) => ['background-color', 'background', 'all'].includes(property.replaceAll('_', ' ').trim()) ? [index] : [])
}

function timingValues(utility, property, prefix) {
  const arbitrary = new RegExp(`^\\[${property}:(.+)\\]$`).exec(utility)
  if (arbitrary !== null) return splitOutsideBrackets(arbitrary[1], ',').map((value) => value.trim())
  if (!utility.startsWith(`${prefix}-`)) return null
  const value = utility.slice(prefix.length + 1)
  return splitOutsideBrackets(value.startsWith('[') ? value.slice(1, -1) : value, ',')
}

function inlineTransitionClasses(opening) {
  const style = opening.attributes.find((attribute) => attribute.type === 'JSXAttribute' && attribute.name.name === 'style')
  const expression = getAttributeValueNode(style)
  const object = expression?.type === 'TSAsExpression' ? expression.expression : expression
  if (object?.type !== 'ObjectExpression') return []
  const declarations = object.properties.filter((property) => property.type === 'Property'
    && property.value.type === 'Literal' && typeof property.value.value === 'string')
  const classes = []
  for (const declaration of declarations) {
    const name = declaration.key.name ?? declaration.key.value
    const value = declaration.value.value
    const longhand = { transitionProperty: 'transition-property', transitionDuration: 'transition-duration', transitionTimingFunction: 'transition-timing-function' }[name]
    if (longhand !== undefined) {
      classes.push({ variants: [], utility: `[${longhand}:${value}]`, inline: true })
    }
    if (name === 'transition') {
      const entries = splitOutsideBrackets(value, ',').map((entry) => splitOutsideBrackets(entry.trim(), ' ').filter(Boolean))
      for (const [index, property] of ['transition-property', 'transition-duration', 'transition-timing-function'].entries()) {
        const values = entries.map((entry) => entry[index] ?? '')
          .map((entry) => entry === '240ms' ? 'var(--dur-hover-control)' : entry === '380ms' ? 'var(--dur-hover)' : entry)
        classes.push({ variants: [], utility: `[${property}:${values.join(',')}]`, inline: true })
      }
    }
  }
  return classes
}

function effectiveClasses(classes, matchesProperty) {
  let candidates = classes.filter(({ utility }) => matchesProperty(utility))
  if (candidates.some(({ important }) => important)) candidates = candidates.filter(({ important }) => important)
  else if (candidates.some(({ inline }) => inline)) candidates = candidates.filter(({ inline }) => inline)
  const specificity = Math.max(...candidates.map(selectorSpecificity))
  candidates = candidates.filter((candidate) => selectorSpecificity(candidate) === specificity)
  const sourceOrder = candidates.map((candidate) => candidate.sourceOrder).reduce((latest, order) => order > latest ? order : latest, 0n)
  candidates = candidates.filter((candidate) => candidate.sourceOrder === sourceOrder)
  const arbitrary = candidates.filter(({ utility }) => utility.startsWith('[transition-'))
  if (arbitrary.length > 0) candidates = arbitrary
  return candidates.sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0).slice(-1)
}

function selectorSpecificity({ variants }) {
  return variants.reduce((specificity, variant) => specificity + (MEDIA_VARIANTS.has(variant) ? 0
    : variant.startsWith('[') ? (variant.match(/:(?!:)[\w-]+|\[[^\]]+\]/g) ?? []).length : 1), 0)
}

function contextTimingProblem(classes) {
  let transitions = effectiveClasses(classes, setsTransitionProperty)
  const explicit = transitions.filter(({ utility }) => !MOTION.has(utility))
  if (explicit.length > 0) transitions = explicit
  if (transitions.some(({ utility }) => utility === 'transition-none')) return null
  if (!transitions.some(({ utility }) => coversBackground(utility))) return 'missing'
  const hasMotion = classes.some(({ utility }) => MOTION.has(utility))
  const indexes = transitions.flatMap(({ utility }) => backgroundIndexes(utility))
  for (const [property, prefix, accepted, message] of [
    ['transition-duration', 'duration', ['var(--dur-hover-control)', 'var(--dur-hover)'], 'duration'],
    ['transition-timing-function', 'ease', ['var(--ease-standard)'], 'timing'],
  ]) {
    const values = effectiveClasses(classes, (utility) => timingValues(utility, property, prefix) !== null)
      .map(({ utility }) => timingValues(utility, property, prefix)).filter((value) => value !== null)
    if (values.length === 0 && !hasMotion) return message
    if (values.some((list) => indexes.some((index) => !accepted.includes(list[index % list.length])))) return message
  }
  return null
}

function timingProblem(classes, hover) {
  let relevant = classes.filter((candidate) => overlapsTarget(candidate, hover)
    && (setsTransitionProperty(candidate.utility) || timingValues(candidate.utility, 'transition-duration', 'duration') !== null
      || timingValues(candidate.utility, 'transition-timing-function', 'ease') !== null))
  const variants = [...new Set([...relevant, hover].flatMap((candidate) => candidate.variants))]
  if (variants.some((variant) => !isSupportedVariant(variant))) return 'variant'
  variants.sort(compareVariants)
  relevant = relevant.map((candidate) => ({ ...candidate, sourceOrder: candidate.variants.reduce((order, variant) =>
    order | (1n << BigInt(variants.indexOf(variant))), 0n) }))
  const matching = relevant.filter((candidate) => coversTarget(candidate, hover))
  const contexts = [matching, ...conditionalContexts(relevant, hover).map((conditions) =>
    relevant.filter((candidate) => matching.includes(candidate) || candidate.variants.every((variant) =>
      conditions.some((condition) => variantCovers(variant, condition)))))]
  for (const active of contexts) {
    const problem = contextTimingProblem(active)
    if (problem !== null) return problem
  }
  return null
}

function conditionalContexts(classes, hover) {
  const variants = [...new Set([...classes, hover].flatMap((candidate) => candidate.variants))]
  const breakpoints = BREAKPOINTS.filter((breakpoint) => variants.includes(breakpoint))
  const required = hover.variants.filter((variant) => !BREAKPOINTS.includes(variant) && !HOVER_VARIANT.test(variant))
  const independent = variants.filter((variant) => !BREAKPOINTS.includes(variant)
    && !required.includes(variant) && variant !== 'motion-safe')
  const states = independent.reduce((contexts, variant) => [...contexts, ...contexts.map((conditions) => [...conditions, variant])], [[]])
  return [[], ...breakpoints.map((_, index) => breakpoints.slice(0, index + 1))].flatMap((width) =>
    states.map((conditions) => [...required, ...width, ...conditions, 'motion-safe']))
    .filter((conditions) => hover.variants.filter((variant) => BREAKPOINTS.includes(variant)).every((variant) => conditions.includes(variant)))
}

function shadowedByInline(candidate, inlineProperties) {
  if (candidate.important || candidate.variants.some(targetsDescendant)) return false
  return [...inlineProperties].some((property) => property === 'transition-property'
    ? setsTransitionProperty(candidate.utility) && !MOTION.has(candidate.utility)
    : timingValues(candidate.utility, property, property === 'transition-duration' ? 'duration' : 'ease') !== null)
}

module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'Require hover fills to use a base background transition with hover durations and standard easing.' },
    schema: [],
    messages: {
      missing: 'Hover fills need a base transition covering their background in the same branch and on the same element, a motion class, or explicit transition-none.',
      duration: 'Hover-fill background transitions need --dur-hover-control or --dur-hover, including the background entry in a transition-duration list.',
      timing: 'Hover-fill background transitions need --ease-standard, including the background entry in a transition-timing-function list.',
      variant: 'Hover-fill transition ordering uses an unsupported variant. Add compiler-proven ordering support before using it on a fill or its transition.',
    },
  },
  create(context) {
    return {
      JSXAttribute(node) {
        if (node.name.name !== 'className') return
        const hasFabFill = node.parent.attributes.some((attribute) => attribute.type === 'JSXAttribute' && attribute.name.name === 'data-fab')
        for (const branch of collectClassBranches(getAttributeValueNode(node))) {
          const inlineClasses = inlineTransitionClasses(node.parent)
          const inlineProperties = new Set(inlineClasses.map(({ utility }) => utility.slice(1, utility.indexOf(':'))))
          const classes = branch.flatMap((text) => text.split(/\s+/)).map(parseClass)
            .filter((candidate) => !shadowedByInline(candidate, inlineProperties))
          classes.push(...inlineClasses)
          const fills = classes.filter((hover) => hover.utility.startsWith('bg-') && hover.variants.some((variant) => HOVER_VARIANT.test(variant)))
          if (hasFabFill) fills.push({ utility: 'bg-', variants: ['hover'] })
          for (const hover of fills) {
            const problem = timingProblem(classes, hover)
            if (problem !== null) {
              context.report({ node, messageId: problem })
              return
            }
          }
        }
      },
    }
  },
}
