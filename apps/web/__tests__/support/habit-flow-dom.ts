import { act, fireEvent, screen } from '@testing-library/react'

export const text = (node: Element) => node.textContent.replaceAll(/\s+/g, ' ').trim()
export const labelOf = (node: Element) => {
  const named = node.getAttribute('aria-label')
  if (named !== null) return named
  const clone = node.cloneNode(true) as Element
  clone.querySelectorAll('small').forEach((part) => part.remove())
  return text(clone)
}
const matches = (label: string, name: string | RegExp) => (typeof name === 'string' ? label === name || label.startsWith(`${name}, `) : name.test(label))
export const controls = () => [...document.querySelectorAll<HTMLElement>('button, [role="button"], [role="radio"], [role="checkbox"]')]
export const control = (name: string | RegExp) => controls().find((node) => matches(labelOf(node), name))
export const heading = () => text(document.querySelector('h1') ?? document.body)
export const presses = () => controls().map((node) => labelOf(node)).join(' | ')

export async function tap(name: string | RegExp) {
  const target = control(name)
  if (!target) throw new Error(`no control named ${String(name)}; heading "${heading()}"; found: ${presses()}`)
  await act(async () => { fireEvent.click(target) })
}
export async function type(label: string, value: string) {
  await act(async () => { fireEvent.change(screen.getByLabelText(label), { target: { value } }) })
}
export async function primary() {
  const action = document.querySelector<HTMLElement>('[data-scene="ways"] button[data-variant="primary"]')
  if (!action) throw new Error(`no primary action; heading "${heading()}"; found: ${presses()}`)
  await act(async () => { fireEvent.click(action) })
}
export const settle = () => act(async () => { await new Promise<void>((resolve) => { setTimeout(resolve, 30) }) })
export async function advance() {
  const action = document.querySelector<HTMLElement>('[data-scene="ways"] button[data-variant="primary"]') ?? document.querySelector<HTMLElement>('[data-scene="ways"] button')
  if (!action) throw new Error(`no action; heading "${heading()}"; found: ${presses()}`)
  await act(async () => { fireEvent.click(action) })
}

export type Part = 'what' | 'type' | 'when' | 'time' | 'duration' | 'remind' | 'slip'
export const partWord = (part: Part) => document.querySelector<HTMLElement>(`[data-sentence-word][data-part="${part}"]`)
export async function tapPart(part: Part) {
  const target = partWord(part)
  if (!target) throw new Error(`no word for ${part}; heading "${heading()}"; found: ${presses()}`)
  await act(async () => { fireEvent.click(target) })
}
export const checked = (name: string | RegExp) => control(name)?.getAttribute('aria-checked') === 'true'
