/** The size of a list in the page: the width of its rows and the size of 1rem, both in px. The width is 0 until the browser places the list. */
export interface RowRoom {
  width: number
  rem: number
}

/** The letters of a text: its family, its weight, its size in px and the space between two letters in em. */
export interface TextFace {
  family: 'sans' | 'display'
  weight: number
  size: number
  tracking?: number
}

const NEAR = 0.01
const FAMILY = { sans: '--font-sans', display: '--font-display' } as const
const WIDEST_LETTER = 1.05
const KNOWN_FACES = 24
const known = new Map<string, Map<string, number>>()
let pen: CanvasRenderingContext2D | null | undefined
const families: Partial<Record<TextFace['family'], string>> = {}

function familyOf(family: TextFace['family']) {
  return families[family] ??= getComputedStyle(document.documentElement).getPropertyValue(FAMILY[family]).trim() || 'sans-serif'
}

function fontsReady() {
  return 'fonts' in document && document.fonts.status === 'loaded'
}

/** The width of a text on one line, from the letters of its font, so nothing asks the browser to place the page. https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/measureText */
export function textWidth(text: string, { family, weight, size, tracking = 0 }: TextFace): number {
  pen ??= document.createElement('canvas').getContext('2d')
  if (!pen) return text.length * size / 2
  const font = `${weight} ${size}px ${familyOf(family)}`
  if (pen.font !== font) pen.font = font
  return pen.measureText(text).width + text.length * tracking * size
}

interface TextRules { tail?: number; wholeWords?: boolean }

function wrap(text: string, width: number, face: TextFace, { tail = 0, wholeWords = false }: TextRules) {
  if (text.length * face.size * WIDEST_LETTER + tail <= width) return 1
  if (textWidth(text, face) + tail <= width + NEAR) return 1
  const words = text.match(wholeWords ? /\s+|\S+/gu : /\s+|[^\s-]*-+|[^\s-]+/gu) ?? []
  let lines = 1
  let used = 0
  words.forEach((word, index) => {
    const size = textWidth(word, face)
    if (/^\s/u.test(word)) { used += size; return }
    const drawn = index === words.length - 1 ? size + tail : size
    const needed = wholeWords ? Math.min(drawn, width) : drawn
    if (used > 0 && used + needed > width + NEAR) { lines += 1; used = 0 }
    const over = Math.max(0, Math.ceil((needed - NEAR) / width) - 1)
    lines += over
    used += needed - over * width
  })
  return lines
}

function linesIn(name: string) {
  const lines = known.get(name) ?? new Map<string, number>()
  if (known.has(name)) return lines
  if (known.size >= KNOWN_FACES) known.clear()
  known.set(name, lines)
  return lines
}

/** The number of lines of a text in a width. A line break of the text starts a line. A long word breaks at any letter, or stays on its line with `wholeWords`. `tail` is the room of a mark that follows the last word. */
export function textLines(text: string, width: number, face: TextFace, rules: TextRules = {}): number {
  if (width <= 0) return 1
  const count = () => text.split('\n').reduce((sum, part) => sum + wrap(part.trim(), width, face, rules), 0)
  if (!fontsReady()) return count()
  const lines = linesIn([face.family, face.weight, face.size, face.tracking, width, rules.tail, rules.wholeWords].join())
  const before = lines.get(text)
  if (before !== undefined) return before
  const now = count()
  lines.set(text, now)
  return now
}
