import { StyleSheet } from 'react-native'
import { measureProfileRow } from '@/__tests__/support/profile-row-geometry'

export const TARGET = 44
/** The smallest line of a sentence in the drawings: a word of a sentence is the inline exception of WCAG 2.5.8 and its box is as high as its line. */
export const SENTENCE_LINE_MIN = 34
const EPSILON = 0.5

type Host = Parameters<typeof measureProfileRow>[0]
type Row = Host | string

export interface ControlBox { inline?: boolean; name: string; left: number; top: number; right: number; bottom: number; targetWidth: number; targetHeight: number; clips: { top: number; bottom: number }[] }
export interface View { width: number; top: number; bottom: number }

function textOf(row: Row): string {
  return typeof row === 'string' ? row : (row.children ?? []).map(textOf).join('')
}

function hit(row: Host) {
  const slop = row.props.hitSlop
  if (typeof slop === 'number') return { width: slop * 2, height: slop * 2 }
  return { width: (slop?.left ?? 0) + (slop?.right ?? 0), height: (slop?.top ?? 0) + (slop?.bottom ?? 0) }
}

/** Every control that a person presses or types in, with its box in points, as the layout of the screen puts it. */
export function controlBoxes(tree: Host, width: number, options: { endScrolls?: boolean; fontScale?: number } = {}): ControlBox[] {
  const named = new Map<string, { inline: boolean; name: string; extra: { width: number; height: number }; scrolls: string[] }>()
  const scrolls = new Map<string, string[]>()
  function tagKid(row: Row, scroll: string | null, index: number): Row {
    if (typeof row === 'string' || scroll === null) return row
    const own = typeof row.props.testID === 'string' && row.props.testID.startsWith('box:')
    const id = own ? row.props.testID as string : `kid:${scroll}:${index}`
    scrolls.get(scroll)!.push(id)
    return own ? row : { ...row, props: { ...row.props, testID: id } }
  }
  function tag(row: Row, parents: string[], inline = false): Row {
    if (typeof row === 'string') return row
    const control = row.type === 'Pressable' || row.type === 'TextInput'
    const scroller = row.type === 'ScrollView'
    const id = `box:${named.size + scrolls.size}`
    const inSentence = inline || row.props.testID === 'sentence'
    if (control) named.set(id, { inline: inSentence, name: row.props.accessibilityLabel ?? (textOf(row) || row.type), extra: hit(row), scrolls: parents })
    if (scroller) scrolls.set(id, [])
    const style = typeof row.props.style === 'function' ? row.props.style({ pressed: false }) : row.props.style
    if (StyleSheet.flatten(style ?? {}).opacity === 0) return { ...row, children: null }
    return { ...row, props: { ...row.props, testID: control || scroller ? id : row.props.testID }, children: row.children?.map((child, index) => tagKid(tag(child, scroller ? [...parents, id] : parents, inSentence), scroller ? id : null, index)) ?? null }
  }
  const measured = measureProfileRow(tag(tree, []) as Host, width, options.fontScale ?? 1)
  const box = (id: string) => measured.boxes.find((candidate) => candidate.testID === id)!
  const shift = (id: string) => {
    if (!options.endScrolls) return 0
    const content = Math.max(...scrolls.get(id)!.map((kid) => box(kid).bottom))
    return Math.max(0, content - box(id).bottom)
  }
  return [...named].map(([id, { inline, name, extra, scrolls: inside }]) => {
    const own = box(id)
    const moved = inside.reduce((sum, scroll) => sum + shift(scroll), 0)
    return { inline, name, left: own.left, top: own.top - moved, right: own.right, bottom: own.bottom - moved, targetWidth: own.width + extra.width, targetHeight: own.height + extra.height, clips: inside.map(box) }
  })
}

function targetTooSmall(control: ControlBox): boolean {
  const narrow = !control.inline && control.targetWidth < TARGET - EPSILON
  return narrow || control.targetHeight < (control.inline ? SENTENCE_LINE_MIN : TARGET) - EPSILON
}

/** What breaks the rule that every control is in view, is 44 points or more, and covers no other control. */
export function controlProblems(controls: ControlBox[], view: View): string[] {
  const problems: string[] = []
  const visible = controls.filter((control) => control.right - control.left > 0 && control.bottom - control.top > 0)
  for (const control of visible) {
    const top = Math.max(view.top, ...control.clips.map((clip) => clip.top))
    const bottom = Math.min(view.bottom, ...control.clips.map((clip) => clip.bottom))
    if (control.left < -EPSILON || control.right > view.width + EPSILON) problems.push(`${control.name}: outside the width (${control.left} to ${control.right} of ${view.width})`)
    if (control.top < top - EPSILON || control.bottom > bottom + EPSILON) problems.push(`${control.name}: not in view (${control.top} to ${control.bottom}, view ${top} to ${bottom})`)
    if (targetTooSmall(control)) problems.push(`${control.name}: target ${control.targetWidth} by ${control.targetHeight}`)
  }
  const inside = (a: ControlBox, b: ControlBox) => a.left >= b.left - EPSILON && a.right <= b.right + EPSILON && a.top >= b.top - EPSILON && a.bottom <= b.bottom + EPSILON
  for (const [index, a] of visible.entries()) {
    for (const b of visible.slice(index + 1)) {
      const across = Math.min(a.right, b.right) - Math.max(a.left, b.left)
      const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
      if (across > EPSILON && down > EPSILON && !inside(a, b) && !inside(b, a)) problems.push(`${a.name} covers ${b.name}`)
    }
  }
  return problems
}
