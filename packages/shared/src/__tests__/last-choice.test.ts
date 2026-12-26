import { describe, expect, it } from 'vitest'
import { createLastChoiceSaver } from '../utils/last-choice'

type Theme = 'light' | 'dark'

function server(start: Theme) {
  const state = { held: start, sent: [] as Theme[], open: 0, mostOpen: 0 }
  const answers: ((fails?: boolean) => void)[] = []
  const save = (value: Theme) => new Promise<void>((resolve, reject) => {
    state.sent.push(value)
    state.open += 1
    state.mostOpen = Math.max(state.mostOpen, state.open)
    answers.push((fails = false) => {
      state.open -= 1
      if (fails) { reject(new Error('no answer')); return }
      state.held = value
      resolve()
    })
  })
  return { state, save, answer: async (fails?: boolean) => { answers.shift()?.(fails); await new Promise((resolve) => setTimeout(resolve, 0)) } }
}

function press(start: Theme) {
  const remote = server(start)
  const saver = createLastChoiceSaver<Theme>()
  const screen = { shown: start }
  const failed: Theme[] = []
  const choose = (value: Theme) => {
    const previous = screen.shown
    screen.shown = value
    saver({ value, previous, save: remote.save, onFail: (held) => { failed.push(held); screen.shown = held } })
  }
  return { ...remote, choose, screen, failed }
}

describe('a choice that changes faster than the server answers', () => {
  it('sends one request at a time, and only the last of the choices that waited', async () => {
    const theme = press('dark')
    theme.choose('light')
    theme.choose('dark')
    theme.choose('light')
    theme.choose('dark')
    expect(theme.state.sent).toEqual(['light'])
    await theme.answer()
    expect(theme.state.sent).toEqual(['light', 'dark'])
    await theme.answer()
    expect(theme.state).toMatchObject({ held: 'dark', mostOpen: 1 })
    expect(theme.screen.shown).toBe('dark')
  })

  it('saves a later choice after the first one ended', async () => {
    const theme = press('dark')
    theme.choose('light')
    await theme.answer()
    theme.choose('dark')
    await theme.answer()
    expect(theme.state.held).toBe('dark')
  })

  it('keeps the newer choice on the screen when an older one fails', async () => {
    const theme = press('dark')
    theme.choose('light')
    theme.choose('dark')
    theme.choose('light')
    await theme.answer(true)
    expect(theme.failed).toEqual([])
    await theme.answer()
    expect(theme.state.held).toBe('light')
    expect(theme.screen.shown).toBe('light')
  })

  it('shows what the server holds when the last choice fails', async () => {
    const theme = press('dark')
    theme.choose('light')
    theme.choose('dark')
    await theme.answer()
    await theme.answer(true)
    expect(theme.failed).toEqual(['light'])
    expect(theme.screen.shown).toBe(theme.state.held)
  })

  it('shows the first value when every choice fails', async () => {
    const theme = press('dark')
    theme.choose('light')
    theme.choose('dark')
    theme.choose('light')
    await theme.answer(true)
    await theme.answer(true)
    expect(theme.screen.shown).toBe('dark')
  })
})
