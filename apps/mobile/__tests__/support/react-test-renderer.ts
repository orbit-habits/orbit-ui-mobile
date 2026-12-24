export function renderedText(node: unknown): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(renderedText).filter(Boolean).join(' ')
  if (typeof node !== 'object') return ''

  if ('children' in node) return renderedText(node.children)
  if ('props' in node && typeof node.props === 'object' && node.props !== null) {
    return renderedText((node.props as { children?: unknown }).children)
  }
  return ''
}

type NamedNode = { props: { accessibilityLabel?: string; accessibleName?: string; children?: unknown }; findAll?: (predicate: (node: { type: unknown; props: { children?: unknown } }) => boolean) => { props: { children?: unknown } }[] }

/** The name of a control: its label, else its own text, else the text that its children draw (a menu row draws its words in a child). */
export function controlName(node: NamedNode): string {
  const named = node.props.accessibilityLabel ?? node.props.accessibleName
  if (named !== undefined) return named
  const own = renderedText(node.props.children)
  if (own !== '' || !node.findAll) return own
  return node.findAll(child => child.type === 'Text' && typeof child.props.children === 'string').map(child => String(child.props.children)).join(' ')
}
