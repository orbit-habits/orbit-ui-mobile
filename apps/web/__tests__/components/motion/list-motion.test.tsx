import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ContentFade, ListMotionItem, ListPresence, ListScope } from '@/components/motion/list-motion'

const preference = vi.hoisted(() => ({ reduced: false }))
vi.mock('@/hooks/use-viewport-match', () => ({ useViewportMatch: () => preference.reduced }))

beforeEach(() => { preference.reduced = false })

describe('list motion', () => {
  it('makes a departing row inert while the replacement accepts input immediately', async () => {
    const onPress = vi.fn()
    const view = render(<ListPresence><ListMotionItem key="old"><button>Old</button></ListMotionItem></ListPresence>)
    view.rerender(<ListPresence><ListMotionItem key="new"><button onClick={onPress}>New</button></ListMotionItem></ListPresence>)
    const departing = view.container.querySelector('[data-list-motion][inert]')
    expect(departing).toHaveAttribute('aria-hidden', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'New' }))
    expect(onPress).toHaveBeenCalledOnce()
    await waitFor(() => expect(screen.queryByText('Old')).toBeNull())
  })

  it('removes a row at once when the list scope changes in the render that drops it', () => {
    const rows = (names: string[]) => names.map((name) => <ListMotionItem key={name}><button>{name}</button></ListMotionItem>)
    const view = render(<ListScope scope="all"><ListPresence>{rows(['Walk', 'Run'])}</ListPresence></ListScope>)
    view.rerender(<ListScope scope="walk"><ListPresence>{rows(['Walk'])}</ListPresence></ListScope>)
    expect(screen.queryByText('Run')).toBeNull()
    expect(view.container.querySelector('[data-list-motion][inert]')).toBeNull()
  })

  it('keeps the exit for a row that leaves while the list scope stays the same', () => {
    const rows = (names: string[]) => names.map((name) => <ListMotionItem key={name}><button>{name}</button></ListMotionItem>)
    const view = render(<ListScope scope="all"><ListPresence>{rows(['Walk', 'Run'])}</ListPresence></ListScope>)
    view.rerender(<ListScope scope="all"><ListPresence>{rows(['Walk'])}</ListPresence></ListScope>)
    expect(screen.getByText('Run').closest('[data-list-motion]')).toHaveAttribute('inert')
  })

  it('shows a row that appears because the list scope changed at once, without the enter motion', () => {
    const rows = (names: string[]) => names.map((name) => <ListMotionItem key={name}><button>{name}</button></ListMotionItem>)
    const view = render(<ListScope scope="walk"><ListPresence>{rows(['Walk'])}</ListPresence></ListScope>)
    view.rerender(<ListScope scope="all"><ListPresence>{rows(['Walk', 'Run'])}</ListPresence></ListScope>)
    const returning = screen.getByText('Run').closest<HTMLElement>('[data-list-motion]')!
    expect(returning.style.opacity).toBe('1')
    expect(returning.style.transform).toBe('none')
  })

  it('keeps the enter motion for a row that appears while the list scope stays the same', () => {
    const rows = (names: string[]) => names.map((name) => <ListMotionItem key={name}><button>{name}</button></ListMotionItem>)
    const view = render(<ListScope scope="all"><ListPresence>{rows(['Walk'])}</ListPresence></ListScope>)
    view.rerender(<ListScope scope="all"><ListPresence>{rows(['Walk', 'Run'])}</ListPresence></ListScope>)
    expect(screen.getByText('Run').closest<HTMLElement>('[data-list-motion]')!.style.opacity).toBe('0')
  })

  it.each([[true, 'translateY(12px)'], [false, 'translateY(12px)']])('keeps the preset shift of a new row whether the other rows glide: %s', (layoutMotion, transform) => {
    const rows = (names: string[]) => names.map((name) => <ListMotionItem key={name} layoutMotion={layoutMotion}><button>{name}</button></ListMotionItem>)
    const view = render(<ListPresence>{rows(['Walk'])}</ListPresence>)
    view.rerender(<ListPresence>{rows(['Walk', 'Run'])}</ListPresence>)
    expect(screen.getByText('Run').closest<HTMLElement>('[data-list-motion]')!.style.transform).toBe(transform)
  })

  it('keeps the enter motion for a row that appears one render after the list scope changed', () => {
    const rows = (names: string[]) => names.map((name) => <ListMotionItem key={name}><button>{name}</button></ListMotionItem>)
    const view = render(<ListScope scope="walk"><ListPresence>{rows(['Walk'])}</ListPresence></ListScope>)
    view.rerender(<ListScope scope="all"><ListPresence>{rows(['Walk'])}</ListPresence></ListScope>)
    view.rerender(<ListScope scope="all"><ListPresence>{rows(['Walk', 'Run'])}</ListPresence></ListScope>)
    expect(screen.getByText('Run').closest<HTMLElement>('[data-list-motion]')!.style.opacity).toBe('0')
  })

  it('finishes a departing row with a short fade when reduced motion is enabled during its exit', async () => {
    const view = render(<ListPresence><ListMotionItem key="old"><button>Old</button></ListMotionItem></ListPresence>)
    const replacement = <ListPresence><ListMotionItem key="new"><button>New</button></ListMotionItem></ListPresence>
    view.rerender(replacement)
    expect(screen.getByText('Old')).toBeInTheDocument()
    preference.reduced = true
    view.rerender(<ListPresence><ListMotionItem key="new"><button>New</button></ListMotionItem></ListPresence>)
    await waitFor(() => expect(screen.queryByText('Old')).toBeNull())
    await waitFor(() => expect(screen.getByRole('button', { name: 'New' })).toBeVisible())
  })

  it('fades content through one CSS keyframe that reduced motion removes', () => {
    const view = render(<ContentFade><p>Habits</p></ContentFade>)
    const fade = view.container.querySelector('[data-content-fade]')!
    expect(fade).not.toHaveAttribute('style')
    const css = readFileSync(resolve(process.cwd(), 'app/globals.css'), 'utf8')
    expect(css).toMatch(/\.content-fade \{ animation: content-crossfade var\(--dur-press\) var\(--ease-standard\); \}/)
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.content-fade \{ animation: none; \}/)
  })
})
