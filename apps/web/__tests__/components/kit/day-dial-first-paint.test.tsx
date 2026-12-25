import { describe, expect, it } from 'vitest'
import { renderToString } from 'react-dom/server'
import type { DialHabit } from '@orbit/shared/contracts/kit'
import { DayDial } from '@/components/kit/day-dial'

const habits: DialHabit[] = ['Water', 'Vitamin', 'House', 'Run', 'Read'].map((title, at) => ({ id: `h${at}`, title, emoji: '💧', done: false }))
const nothing = () => undefined

describe('the first paint of the day', () => {
  it.each(['phone', 'small', 'wide'])('gives each habit its own place on a %s screen before the script runs', (layout) => {
    const host = document.createElement('div')
    host.innerHTML = renderToString(<DayDial habits={habits} habitOf={(id) => habits.find((habit) => habit.id === id)} front="h1" onFront={nothing} onOpen={nothing} onToggleParts={nothing} onCheck={nothing} checkLabel={(id) => id} label="Day" />)
    const moons = [...host.querySelectorAll<HTMLElement>('[data-habit-id]')]
    expect(moons).toHaveLength(habits.length)
    expect(new Set(moons.map((moon) => moon.style.getPropertyValue(`--dial-y-${layout}`))).size).toBe(habits.length)
    expect(host.querySelector(`[data-for="${layout}"] path`)).not.toBeNull()
  })
})
