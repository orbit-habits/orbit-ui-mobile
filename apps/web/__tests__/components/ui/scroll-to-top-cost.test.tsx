import { act, fireEvent, render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import { expect, it } from 'vitest'
import { ScrollToTopButton } from '@/components/ui/scroll-to-top-button'
import { ShellScrollerProvider, useShellScrollerRegistration } from '@/components/shell/shell-scroller-context'

function Scroller() {
  return <main ref={useShellScrollerRegistration()} data-testid="scroller" />
}

it('reads the place of the scroll one time, before the list of the page draws its rows', () => {
  const steps: string[] = []
  const { getByTestId } = render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ShellScrollerProvider><Scroller /><ScrollToTopButton /></ShellScrollerProvider>
    </NextIntlClientProvider>,
  )
  const scroller = getByTestId('scroller')
  Object.defineProperty(scroller, 'scrollTop', { get: () => { steps.push('read'); return 900 } })
  // eslint-disable-next-line local/no-scroll-listener-motion -- the test stands in for the list, to prove the order of the two reads
  scroller.addEventListener('scroll', () => steps.push('rows'))
  act(() => { fireEvent.scroll(scroller) })
  expect(steps).toEqual(['read', 'rows'])
})
