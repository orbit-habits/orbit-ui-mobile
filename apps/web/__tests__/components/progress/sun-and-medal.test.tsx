import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { expect, it } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import { createMockAchievement } from '@orbit/shared/__tests__/factories'
import { sunRayShape } from '@orbit/shared/utils'
import { SunChart } from '@/components/progress/sun'
import { Medal } from '@/components/progress/medal'

const rays = Array.from({ length: 30 }, (_, index) => {
  const { from, to } = sunRayShape(index, 30, 0.5, 300, 60)
  return { key: `day-${index}`, startDate: `day-${index}`, from, to, rate: 0.5, last: index === 29, reading: `Day ${index}` }
})

function Sun() {
  const [selected, setSelected] = useState<string | null>(null)
  return <SunChart rays={rays as Parameters<typeof SunChart>[0]['rays']} label="Sun" size={300} hole={60} selected={selected} onSelect={setSelected} />
}

it('takes one Tab stop, and the arrows, Home and End read the days', () => {
  render(<Sun />)
  const days = screen.getAllByRole('button')
  expect(days.filter((day) => day.getAttribute('tabindex') === '0')).toEqual([days[29]])
  const go = (key: string) => { fireEvent.keyDown(document.activeElement!, { key }) }
  days[29]!.focus()
  go('ArrowLeft')
  expect(days[28]).toHaveFocus()
  expect(days[28]).toHaveAttribute('aria-pressed', 'true')
  go('Home')
  expect(days[0]).toHaveFocus()
  go('End')
  expect(days[29]).toHaveFocus()
  expect(days.filter((day) => day.getAttribute('tabindex') === '0')).toEqual([days[29]])
})

it('writes on a medal what it was for', () => {
  const { name, description } = en.gamification.achievements.first_orbit
  render(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><Medal achievement={createMockAchievement({ id: 'first_orbit' })} name={name} description={description} /></NextIntlClientProvider>)
  expect(screen.getByText(description)).toBeInTheDocument()
})
