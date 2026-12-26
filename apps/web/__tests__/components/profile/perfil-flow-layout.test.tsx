import type { ReactElement } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { DeleteAccountFlow } from '@/app/(app)/profile/_components/delete-account-flow'
import { FreshStartFlow } from '@/app/(app)/profile/_components/fresh-start-flow'
import { SupportFlow } from '@/app/(app)/support/_components/support-flow'
import { ApiKeyCreateFlow } from '@/components/profile/api-key-create-flow'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { compileAppStylesheet, stubViewportMedia } from '@/__tests__/support/flow-layout'
import { RULE_LOCALES, RULE_WIDTHS, controlRuleProblems, openRulePage } from '@/__tests__/support/control-rules'

vi.mock('@/lib/posthog', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/posthog')>(), captureGuidedFlowEvent: vi.fn() }))
vi.mock('@/components/ui/flow-screen', () => ({ FlowScreen: ({ children }: { children: React.ReactNode }) => <div className="flex min-h-0 flex-1 flex-col">{children}</div> }))
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

const noop = () => {}
const support = { email: 'ada@example.com', subject: null, message: '', appVersion: '1.3.154', messageMaxLength: 4000, messageOverLimitHint: null, validationMessage: null, error: null, subjectError: null, messageError: null, isSending: false, isOnline: true, disabledReason: null, messageFocusRequest: 0, subjectFocusRequest: 0, onSubjectSelect: noop, onMessageChange: noop, onMessageBlur: noop, onSend: noop, onEdit: noop, onClose: noop } as const
const flows: Record<string, (copy: typeof ptBR) => ReactElement> = {
  'start over, lists': (copy) => <FreshStartFlow step="info" deletedItems={[copy.profile.freshStart.deleteHabits]} preservedItems={[copy.profile.freshStart.deleteHabits]} confirmText="" onConfirmTextChange={noop} loading={false} error="" offline={false} onContinue={noop} onBack={noop} onClose={noop} onReset={noop} />,
  'start over, confirmation': () => <FreshStartFlow step="confirm" deletedItems={[]} preservedItems={[]} confirmText="" onConfirmTextChange={noop} loading={false} error="" offline={false} onContinue={noop} onBack={noop} onClose={noop} onReset={noop} />,
  'delete account': (copy) => <DeleteAccountFlow warnings={[copy.profile.deleteAccount.warningFree, copy.profile.deleteAccount.warningFree, copy.profile.deleteAccount.warningFree]} offline={false} loading={false} error="" canSend onClose={noop} onSend={noop} />,
  'support, subject': () => <SupportFlow {...support} />,
  'support, message': () => <SupportFlow {...support} subject="problem" />,
  'API key, name': () => <ApiKeyCreateFlow scoped={false} busy={false} error={null} isReadOnly={false} onReadOnlyChange={noop} expiresAt="" onExpiryChange={noop} createdKey={null} onCreate={() => Promise.resolve(null)} onCreateGrantRequired={noop} onCreated={noop} onClose={noop} />,
  'API key, access': () => <ApiKeyCreateFlow scoped={false} busy={false} error={null} isReadOnly={false} onReadOnlyChange={noop} expiresAt="" onExpiryChange={noop} createdKey={null} onCreate={() => Promise.resolve(null)} onCreateGrantRequired={noop} onCreated={noop} onClose={noop} />,
  'API key, expiry': () => <ApiKeyCreateFlow scoped={false} busy={false} error={null} isReadOnly={false} onReadOnlyChange={noop} expiresAt="" onExpiryChange={noop} createdKey={null} onCreate={() => Promise.resolve(null)} onCreateGrantRequired={noop} onCreated={noop} onClose={noop} />,
  'API key, key shown': () => <ApiKeyCreateFlow scoped={false} busy={false} error={null} isReadOnly={false} onReadOnlyChange={noop} expiresAt="" onExpiryChange={noop} createdKey={{ id: 'key-1', name: 'Laptop', key: 'orb_'.concat('0123456789abcdef'.repeat(4)), keyPrefix: 'orb_0123', createdAtUtc: '2026-12-23T00:00:00Z' } as never} onCreate={() => Promise.resolve(null)} onCreateGrantRequired={noop} onCreated={noop} onClose={noop} />,
}
const drives: Record<string, (copy: typeof ptBR) => void> = {
  'API key, access': (copy) => { fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Laptop' } }); fireEvent.click(screen.getByRole('button', { name: copy.common.continue })) },
  'API key, expiry': (copy) => { drives['API key, access']!(copy); fireEvent.click(screen.getByRole('radio', { name: copy.orbitMcp.permReadWrite })) },
}
const cases = RULE_WIDTHS.flatMap((width) => RULE_LOCALES.flatMap((locale) => Object.keys(flows).map((flow) => ({ width, locale, flow }))))

function markupOf(flow: string, locale: 'en' | 'pt-BR') {
  const copy = locale === 'en' ? en as typeof ptBR : ptBR
  const view = render(<NextIntlClientProvider locale={locale} messages={copy} timeZone="UTC"><QueryClientProvider client={new QueryClient()}>{flows[flow]!(copy)}</QueryClientProvider></NextIntlClientProvider>)
  drives[flow]?.(copy)
  const markup = view.container.innerHTML
  view.unmount()
  return markup
}

describe('Perfil flow rules in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => { stylesheet = await compileAppStylesheet() }, 30_000)
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each(cases)('shows each control of $flow, 44 or more, inside the margin, over nothing, with no cut word, at $width px in $locale', async ({ width, locale, flow }) => {
    stubViewportMedia(width)
    const problems = await controlRuleProblems(browser, stylesheet, width, markupOf(flow, locale))
    expect(problems, problems.join('\n')).toEqual([])
  }, 60_000)

  it.each(['support, message', 'API key, name'].flatMap((flow) => RULE_LOCALES.map((locale) => ({ flow, locale }))))('keeps the field and the main button of $flow in view with the keyboard open in $locale', async ({ flow, locale }) => {
    stubViewportMedia(360)
    const page = await openRulePage(browser, stylesheet, 360, markupOf(flow, locale))
    try {
      await page.setViewportSize({ width: 360, height: 360 })
      // WHY: on a busy CI runner the page can lay out at the old height when the field scrolls, so the desk has nothing to scroll yet and the field stays under the main button. https://playwright.dev/docs/api/class-page#page-wait-for-function
      await page.waitForFunction(() => window.innerHeight === 360 && matchMedia('(max-height: 520px)').matches)
      await page.locator('textarea, input').first().focus()
      await page.evaluate(async () => {
        const field = document.querySelector('textarea, input')!
        for (let still = 0, frames = 0, last = Number.NaN; still < 5 && frames < 300; frames += 1) {
          field.scrollIntoView({ block: 'nearest' })
          await new Promise(requestAnimationFrame)
          const { top } = field.getBoundingClientRect()
          still = top === last ? still + 1 : 0
          last = top
        }
      })
      const view = await page.evaluate(() => {
        const field = document.querySelector('textarea, input')!.getBoundingClientRect()
        const scrollerOf = (element: Element) => { for (let parent = element.parentElement; parent; parent = parent.parentElement) if (/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) return parent; return null }
        const buttons = [...document.querySelectorAll<HTMLElement>('button[data-variant]')].filter((button) => button.textContent.trim()).map((button) => {
          const rect = button.getBoundingClientRect()
          const scroller = scrollerOf(button)
          const hidden = scroller ? Math.max(0, rect.bottom - scroller.getBoundingClientRect().bottom) : 0
          const room = scroller ? scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop : 0
          return { name: button.textContent.trim(), bottom: rect.bottom, hidden, room, short: scroller ? scroller.clientHeight : 0 }
        })
        const covering = [...document.querySelectorAll<HTMLElement>('button[data-variant]')].filter((button) => button.textContent.trim()).map((button) => button.getBoundingClientRect().top)
        return { field: { top: field.top, bottom: field.bottom }, buttons, covering, height: window.innerHeight }
      })
      expect(view.field.top, 'field top').toBeGreaterThanOrEqual(0)
      expect(view.field.bottom, 'field bottom').toBeLessThanOrEqual(view.height)
      expect(view.buttons.length, 'main button').toBeGreaterThan(0)
      for (const button of view.buttons) {
        const seen = button.bottom <= view.height
        expect(seen || (button.hidden <= button.short && button.room >= button.hidden), `${button.name} in view or one short scroll away`).toBe(true)
      }
      for (const top of view.covering) expect(view.field.bottom, 'the field ends above the main button').toBeLessThanOrEqual(top + 0.5)
    } finally { await page.close() }
  }, 60_000)
})
