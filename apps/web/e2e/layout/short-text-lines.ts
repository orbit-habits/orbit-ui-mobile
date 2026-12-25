/** Reads the short texts of a page that break into more than one line, or that end in an ellipsis: a number with its unit, a count, a date, a time, a label, a menu name, a value or a short title. The text that a person wrote is no part of it. */
export function readBrokenShortTexts(): string[] {
  const LONGEST = 28
  const MOST_WORDS = 4
  const textOf = (element: Element) => element.textContent.trim().replace(/\s+/g, ' ')
  const isShort = (text: string) => text !== '' && text.length <= LONGEST && text.split(' ').length <= MOST_WORDS
  const isInline = (element: Element) => getComputedStyle(element).display.startsWith('inline')
  const isShown = (element: Element) => {
    const box = element.getBoundingClientRect()
    return box.width > 1 && box.height > 1 && element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
  }
  const linesOf = (element: Element) => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const parts = [...range.getClientRects()].filter((part) => part.width > 2 && part.height > 6).sort((first, second) => first.top - second.top)
    let bottom = -Infinity
    let lines = 0
    for (const part of parts) {
      if (part.top > bottom - 4) lines++
      bottom = Math.max(bottom, part.bottom)
    }
    return lines
  }
  const isCut = (element: Element) => getComputedStyle(element).textOverflow === 'ellipsis' && element.scrollWidth > element.clientWidth + 1
  const isBlockOfText = (element: Element) => !isInline(element) && [...element.querySelectorAll('*')].every(isInline)
  const isOneValue = (element: Element) => element.matches('[data-sentence-word]')
  const faults = [...document.body.querySelectorAll('*')]
    .filter((element) => !element.closest('script, style, svg, .sr-only, [data-personal-text], [data-short-text-free]'))
    .filter((element) => isShort(textOf(element)) && isShown(element) && (isBlockOfText(element) || isOneValue(element)))
    .flatMap((element) => {
      const lines = linesOf(element)
      return [
        lines > 1 ? `"${textOf(element)}" takes ${lines} lines` : '',
        isCut(element) ? `"${textOf(element)}" is cut` : '',
      ]
    })
  return [...new Set(faults.filter(Boolean))]
}
