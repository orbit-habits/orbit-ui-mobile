import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { appStyleSource } from '@/__tests__/support/app-style-source'
import { cleanup, render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { astraOfferFixture } from '@orbit/shared/test-support/astra-offer-fixtures'
import { AstraOffer } from '@/components/chat/astra-offer'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('@/hooks/use-astra-offer', () => ({ useAstraOffer: () => ({ visible: true, pending: false, failed: false, disabled: false, dismissDisabled: false, act: vi.fn(), dismiss: vi.fn() }) }))
vi.mock('@/components/referral/referral-drawer', () => ({ ReferralDrawer: () => null }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: undefined }) }))

const cases = [320, 412].flatMap(width => (['openSurface', 'continueChat'] as const).map(kind => ({ width, kind })))

describe('offer slot production geometry', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async launch => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(appStyleSource(source), { from: source })).css
  })
  afterEach(cleanup)
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each(cases)('keeps both actions whole, 44 or more and reachable by keyboard at $width for $kind', async ({ width, kind }) => {
    const label = kind === 'openSurface' ? 'Ver configurações da Astra' : 'Usar em um hábito'
    const { container } = render(<NextIntlClientProvider locale="pt-BR" messages={ptBR}>
      <div style={{ padding: 24 }}><AstraOffer action={{ ...astraOfferFixture, kind, label }} /></div>
    </NextIntlClientProvider>)
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      const variables = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<html class="dark" style="${variables}"><style>${stylesheet}</style><body>${container.innerHTML}</body></html>`)
      await loadAppFonts(page)
      const geometry = await page.locator('[data-astra-offer]').evaluate(slot => ({
        slotFits: slot.scrollWidth <= slot.clientWidth + 1 && slot.getBoundingClientRect().right <= innerWidth,
        actions: [...slot.querySelectorAll('button')].map(button => {
          const bounds = button.getBoundingClientRect()
          return { name: button.getAttribute('aria-label') ?? button.textContent, height: bounds.height, width: bounds.width, whole: button.scrollWidth <= button.clientWidth + 1 }
        }),
      }))
      expect(geometry.slotFits, JSON.stringify(geometry)).toBe(true)
      expect(geometry.actions).toHaveLength(2)
      for (const action of geometry.actions) {
        expect(action.whole, JSON.stringify(action)).toBe(true)
        expect(action.height).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN)
        expect(action.width).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN)
      }
      for (const name of [label, ptBR.chat.offers.dismiss]) {
        await page.keyboard.press('Tab')
        expect(await page.getByRole('button', { name }).evaluate(button => document.activeElement === button)).toBe(true)
      }
    } finally { await page.close() }
  })
})
