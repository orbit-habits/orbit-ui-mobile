/**
 * Reads each app text that a person sees cut: a text that ends in an ellipsis, and a label that takes a second line.
 * `typed` holds the texts that the person typed, which may end in an ellipsis (`DESIGN.md`, Measure and wrapping).
 * A label is the text of a control, a heading, a name of a fact or a `Text` with `fit="label"`. A sentence may wrap.
 */
export function readLabelFaults(typed: readonly string[]): string[] {
  const styleOf = (element: Element) => getComputedStyle(element)
  const ownersOf = (element: Element): Element[] => element.parentElement ? [element, ...ownersOf(element.parentElement)] : [element]
  const hidden = (owner: Element) => {
    const style = styleOf(owner)
    const box = owner.getBoundingClientRect()
    return style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0
      || owner.matches('.sr-only, [inert]') || (style.overflow !== 'visible' && Math.min(box.width, box.height) <= 1)
  }
  const shortens = (element: Element) => styleOf(element).textOverflow === 'ellipsis' || styleOf(element).webkitLineClamp !== 'none'
  const cut = (element: Element) => element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1
  const personTyped = (owner: Element, text: string) => typed.some((value) => text.includes(value))
    || owner.closest('[data-fit="user"], [data-personal-text], [contenteditable="true"], input, textarea') !== null
  const labelOf = (owner: Element) => owner.closest([
    'button', 'a[href]', 'label', 'legend', 'dt', 'th', 'h1', 'h2', 'h3', 'h4', '[data-fit="label"]',
    '[role="button"]', '[role="tab"]', '[role="menuitem"]', '[role="menuitemradio"]', '[role="menuitemcheckbox"]', '[role="radio"]', '[role="switch"]', '[role="option"]', '[role="checkbox"]', '[role="link"]',
  ].join(', '))
  const linesOf = (node: Text) => {
    const range = document.createRange()
    range.selectNodeContents(node)
    const tops: number[] = []
    for (const line of range.getClientRects()) {
      if (line.width < 1) continue
      if (!tops.some((top) => Math.abs(top - line.top) < line.height / 2)) tops.push(line.top)
    }
    return tops.length
  }
  const name = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 80)
  const faults: string[] = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    const text = node.textContent.trim()
    const owner = node.parentElement
    if (!text || !owner || owner.closest('script, style, noscript, option, svg, template') || ownersOf(owner).some(hidden)) continue
    if (personTyped(owner, text)) continue
    const shortener = ownersOf(owner).slice(0, -2).find(shortens)
    if (shortener && cut(shortener)) faults.push(`"${name(text)}" ends in an ellipsis`)
    const label = labelOf(owner)
    if (!label || owner.closest('[data-fit="prose"], p, .k-big')) continue
    const lines = linesOf(node)
    if (lines > 1) faults.push(`the label "${name(text)}" takes ${lines} lines`)
  }
  return [...new Set(faults)]
}
