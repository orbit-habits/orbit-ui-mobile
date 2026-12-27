export type ProposedTintDecision<Node> =
  | Readonly<{ kind: 'keep' }>
  | Readonly<{ kind: 'recurse' }>
  | Readonly<{ kind: 'replace'; child: Node }>

export interface ProposedTintTreeAdapter<Node> {
  isText(child: Node): boolean
  isElement(child: Node): boolean
  wrapText(child: Node): Node
  visitElement(child: Node): ProposedTintDecision<Node>
  getChildren(child: Node): Node
  mapChildren(children: Node, visit: (child: Node) => Node): Node
  withChildren(child: Node, children: Node): Node
}

export function tintProposedTree<Node>(children: Node, adapter: ProposedTintTreeAdapter<Node>): Node {
  function tintChild(child: Node): Node {
    if (adapter.isText(child)) return adapter.wrapText(child)
    if (!adapter.isElement(child)) return child

    const decision = adapter.visitElement(child)
    if (decision.kind === 'keep') return child
    if (decision.kind === 'replace') return decision.child

    const nested = adapter.mapChildren(adapter.getChildren(child), tintChild)
    return adapter.withChildren(child, nested)
  }

  return adapter.mapChildren(children, tintChild)
}

export type ProposedTintElementProps<Node> = Readonly<{
  className?: unknown
  children?: Node
  style?: unknown
}>

export type ProposedTintAdapter<Node, Element> = Readonly<{
  wrapText(child: string | number): Node
  visitElement(child: Element): ProposedTintDecision<Node>
}>

export function createTintProposedChildren<Node, Element extends { props: ProposedTintElementProps<Node> }>(react: {
  isElement(value: unknown): value is Element
  mapChildren(children: Node | undefined, visit: (child: Node) => Node): Node
  cloneWithChildren(element: Element, children: Node): Node
}): (children: Node, adapter: ProposedTintAdapter<Node, Element>) => Node {
  return function tintProposedChildren(children: Node, adapter: ProposedTintAdapter<Node, Element>): Node {
    function tintChild(child: Node): Node {
      if (typeof child === 'string' || typeof child === 'number') return adapter.wrapText(child)
      if (!react.isElement(child)) return child
      const decision = adapter.visitElement(child)
      if (decision.kind === 'keep') return child
      if (decision.kind === 'replace') return decision.child
      return react.cloneWithChildren(child, react.mapChildren(child.props.children, tintChild))
    }
    return react.mapChildren(children, tintChild)
  }
}
