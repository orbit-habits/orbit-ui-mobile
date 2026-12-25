import { useLayoutEffect } from 'react'
import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { DeferredModal } from '@/components/ui/deferred-modal'

function page() {
  const steps: string[] = []
  function Press({ open }: Readonly<{ open: boolean }>) {
    useLayoutEffect(() => { steps.push(open ? 'press' : 'closed') }, [open])
    return null
  }
  function Form() {
    steps.push('form')
    return <form aria-label="form" />
  }
  const at = (open: boolean) => <><Press open={open} /><DeferredModal open={open}>{open ? <Form /> : null}</DeferredModal></>
  return { steps, at }
}

it('shows the press before it builds the sheet', () => {
  const { steps, at } = page()
  const { rerender } = render(at(false))
  steps.length = 0
  rerender(at(true))
  expect(steps.slice(0, 2)).toEqual(['press', 'form'])
  expect(screen.getByRole('form')).toBeInTheDocument()
})

it('takes the sheet away in the same step as the close', () => {
  const { steps, at } = page()
  const { rerender } = render(at(true))
  steps.length = 0
  rerender(at(false))
  expect(steps).toEqual(['closed'])
  expect(screen.queryByRole('form')).toBeNull()
})
