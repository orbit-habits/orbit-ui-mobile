import { act, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { PersonalTextAction } from '@/components/ui/personal-text-action'

const row = (fact: string, label = 'Read a book') => <PersonalTextAction label={label} control={<button type="button"><span>Read a book</span><em>{fact}</em></button>} />
const settle = () => act(() => new Promise<void>((resolve) => { setTimeout(resolve) }))

it('hides the drawn copy of a name one time, and shows it when it is a copy no more', async () => {
  const view = render(row('Daily'))
  const drawn = screen.getByText('Read a book')
  expect(drawn).toHaveAttribute('aria-hidden', 'true')
  let writes = 0
  const watch = new MutationObserver((records) => { writes += records.length })
  watch.observe(view.container, { subtree: true, attributes: true, attributeFilter: ['aria-hidden'] })

  view.rerender(row('Weekly'))
  await settle()
  expect(screen.getByText('Weekly')).not.toHaveAttribute('aria-hidden')
  expect(drawn).toHaveAttribute('aria-hidden', 'true')
  expect(writes).toBe(0)

  view.rerender(row('Weekly', 'Run'))
  await settle()
  expect(drawn).not.toHaveAttribute('aria-hidden')
  watch.disconnect()
})
