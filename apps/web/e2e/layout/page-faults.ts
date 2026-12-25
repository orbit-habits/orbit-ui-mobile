/** Reads the faults that a person sees on a page: a page wider than the window, words cut or outside the window, a control that something covers, and a sentence that fits but scrolls. */
export function readPageFaults(): string[] {
  const windowWidth = document.documentElement.clientWidth
  const styleOf = (element: Element) => getComputedStyle(element)
  const name = (element: Element) => (element.getAttribute('aria-label') ?? element.textContent).trim().slice(0, 60)
  const ownersOf = (element: Element): Element[] => element.parentElement ? [element, ...ownersOf(element.parentElement)] : [element]
  const hidden = (owner: Element) => {
    const style = styleOf(owner)
    const box = owner.getBoundingClientRect()
    return style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0
      || owner.matches('[aria-hidden="true"], [inert]') || (style.overflow !== 'visible' && Math.min(box.width, box.height) <= 1)
  }
  const shown = (element: Element) => !ownersOf(element).some(hidden)
  const scrolls = (element: Element) => [styleOf(element).overflowX, styleOf(element).overflowY].some((overflow) => ['auto', 'scroll'].includes(overflow))
  const slides = (element: Element) => ['auto', 'scroll'].includes(styleOf(element).overflowX) && element.scrollWidth > element.clientWidth
  const shortens = (element: Element) => styleOf(element).textOverflow === 'ellipsis' || styleOf(element).webkitLineClamp !== 'none'
  const clips = (element: Element) => ['hidden', 'clip'].includes(styleOf(element).overflowX)
  const clipperOf = (element: Element) => {
    const first = ownersOf(element).slice(0, -2).find((owner) => scrolls(owner) || shortens(owner) || clips(owner))
    return first && !scrolls(first) && !shortens(first) ? first.getBoundingClientRect() : undefined
  }
  const linesOf = (element: Element) => [...element.childNodes]
    .filter((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== '')
    .flatMap((node) => {
      const range = document.createRange()
      range.selectNodeContents(node)
      return [...range.getClientRects()].filter((line) => line.width >= 1)
    })
  const outside = (box: DOMRect, left: number, right: number) => box.left < left - 1 || box.right > right + 1
  const wordFaults = (element: Element) => {
    const lines = linesOf(element)
    if (lines.length === 0 || element.matches('script, style, option') || !shown(element)) return []
    const clipper = clipperOf(element)
    const leaves = !ownersOf(element).slice(1).some(slides) && lines.some((line) => outside(line, 0, windowWidth))
    const cut = clipper !== undefined && lines.some((line) => outside(line, clipper.left, clipper.right))
    return [leaves ? `"${name(element)}" leaves the window` : '', cut ? `"${name(element)}" is cut at the side` : '']
  }
  const controlFaults = (control: Element) => {
    if (!shown(control) || control.matches(':disabled') || control.matches('a[href="#orbit-main"]')) return []
    control.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
    const box = control.getBoundingClientRect()
    const comesWithFocus = styleOf(control).position === 'fixed' && box.bottom <= 0
    if (comesWithFocus || Math.min(box.width, box.height) <= 1) return []
    const line = control.getClientRects()[0]!
    const at = (across: number, down: number) => document.elementFromPoint(line.left + line.width * across, line.top + line.height * down)
    const answers = (point: Element | null) => point !== null && ((control.closest('label') ?? control).contains(point) || point.contains(control))
    const hit = at(0.5, 0.5)
    const covered = hit !== null && ![hit, at(0.2, 0.5), at(0.8, 0.5), at(0.75, 0.75)].some(answers)
    return [
      outside(box, 0, windowWidth) ? `the control "${name(control)}" leaves the window` : '',
      covered ? `"${name(hit) || hit.tagName}" covers the control "${name(control)}"` : '',
      hit === null ? `the control "${name(control)}" cannot come into the window` : '',
    ]
  }
  const sentenceFaults = (sentence: Element) => {
    const end = sentence.getBoundingClientRect().bottom - sentence.scrollTop + 1
    const fits = [...sentence.children].every((part) => part.getBoundingClientRect().bottom <= end)
    return [fits && scrolls(sentence) && sentence.scrollHeight > sentence.clientHeight ? `"${name(sentence)}" fits but scrolls` : '']
  }
  const width = document.documentElement.scrollWidth
  const faults = [
    width > windowWidth ? `the page is ${width} wide in a window of ${windowWidth}` : '',
    ...[...document.body.querySelectorAll('*')].flatMap(wordFaults),
    ...[...document.body.querySelectorAll('button, a[href], input, textarea, [role="radio"], [role="switch"]')].flatMap(controlFaults),
    ...[...document.body.querySelectorAll('.k-mid')].flatMap(sentenceFaults),
  ]
  return [...new Set(faults.filter(Boolean))]
}
