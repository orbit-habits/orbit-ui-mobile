import type { SceneSpec } from '../index.js'

const names = ['sky', 'title', 'hub', 'plus', 'desk', 'moon', 'cell', 'room', 'lane', 'now', 'huge', 'ring', 'step', 'big']
/** A phone: every named element is a box in a column, and the bar and the sheet are absent unless asked. */
export const phone = (extra: string[] = []) => ({
  size: () => ({ width: 390, height: 780 }),
  measure: (name: string, i = 0) => {
    if (!names.concat(extra).includes(name) || i > 7) return null
    if (name === 'sky') return { left: 26, top: 90, width: 338, height: 330 }
    if (name === 'plus') return { left: 175, top: 720, width: 44, height: 44 }
    return { left: 26 + i * 40, top: 120 + i * 60, width: 80, height: 44 }
  },
})

export const CASES: [string, SceneSpec][] = [
  ['perch', { act: 'perch', options: { target: 'title', looks: [['desk', 0.5, 0.5]] } }],
  ['guide', { act: 'guide', options: { name: 'plant' } }],
  ['prize', { act: 'prize', options: { name: 'shoe' } }],
  ['onTitle', { act: 'onTitle', options: { looks: [] } }],
  ['walk', { act: 'walk', options: { target: 'cell' } }],
  ['dial', { act: 'dial', options: { props: ['shoe', null, 'clock', 'bottle'] } }],
  ['center', { act: 'center', options: {} }],
  ['home', { act: 'home', options: {} }],
  ['things', { act: 'things', options: { target: 'cell', names: ['glass', 'book'] } }],
  ['system', { act: 'system', options: {} }],
  ['hello', { act: 'hello', options: {} }],
  ['line', { act: 'line', options: {} }],
  ['lift', { act: 'lift', options: {} }],
  ['beside', { act: 'beside', options: { name: 'glass' } }],
  ['alarm', { act: 'alarm', options: {} }],
  ['mail', { act: 'mail', options: { way: 'out' } }],
  ['present', { act: 'present', options: {} }],
  ['cup', { act: 'cup', options: {} }],
  ['frost', { act: 'frost', options: { thaw: true } }],
  ['chain', { act: 'chain', options: { state: 'cut' } }],
  ['nap', { act: 'nap', options: {} }],
  ['sorry', { act: 'sorry', options: {} }],
  ['busy', { act: 'busy', options: {} }],
  ['tumble', { act: 'tumble', options: {} }],
  ['search', { act: 'search', options: {} }],
  ['split', { act: 'split', options: {} }],
  ['flag', { act: 'flag', options: { target: 'cell' } }],
  ['stairs', { act: 'stairs', options: { target: 'step' } }],
  ['done', { act: 'done', options: {} }],
  ['tiles', { act: 'tiles', options: { target: 'cell', names: ['shoe', 'house', 'clock'] } }],
  ['device', { act: 'device', options: { what: 'phone' } }],
  ['goalFlag', { act: 'goalFlag', options: {} }],
  ['thing', { act: 'thing', options: { target: 'hub', name: 'clock' } }],
]
