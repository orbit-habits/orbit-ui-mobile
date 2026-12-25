import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, it, vi } from 'vitest'
import * as Menu from '@/components/ui/dropdown-menu'
import '@/components/ui/dropdown-menu-content'

const layouts = vi.hoisted(() => {
  const told = new Map<Element, ((width: number) => void)[]>()
  globalThis.ResizeObserver = class {
    constructor(private readonly tell: ResizeObserverCallback) {}
    observe(element: Element) {
      told.set(element, [...told.get(element) ?? [], (width) => { this.tell([{ target: element, contentRect: { width } }] as unknown as ResizeObserverEntry[], this as unknown as ResizeObserver) }])
    }
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  return told
})

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

function Example() {
  const [open, setOpen] = useState(false)
  return <Menu.Root open={open} onOpenChange={setOpen}>
    <Menu.Trigger asChild><button type="button">More</button></Menu.Trigger>
    <Menu.Content title="Habit actions" presentation="sheet" items={[{ id: 'edit', label: 'Edit', icon: 'pencil' }]} />
  </Menu.Root>
}

it('opens with the page width of the last layout and never asks the browser for a new layout itself', async () => {
  render(<Example />)
  act(() => { layouts.get(document.documentElement)?.forEach((tell) => tell(390)) })
  const readers: string[] = []
  Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, get: () => { readers.push(new Error('read').stack?.split('\n')[2] ?? ''); return 390 } })

  await userEvent.click(screen.getByRole('button', { name: 'More' }))

  expect(await screen.findByRole('menuitem', { name: 'Edit' })).toBeInTheDocument()
  expect(readers.filter((reader) => /dropdown-menu-content|page-width/.test(reader))).toEqual([])
  Reflect.deleteProperty(document.documentElement, 'clientWidth')
})
