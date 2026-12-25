import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { NextIntlClientProvider } from 'next-intl'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { contrastOnSurface } from '@orbit/shared/__tests__/contrast'
import { SupportFlow } from '@/app/(app)/support/_components/support-flow'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { expectLabelsFit, markUserText } from '@/e2e/layout/label-fit-contract'
import { resolveWebThemeVariables } from '@/lib/theme-dom'

const replyEmail = `${'W'.repeat(48)}@example.com`
const doNothing = () => {}

vi.mock('@/components/ui/flow-screen', () => ({ FlowScreen: ({ children }: { children: React.ReactNode }) => <div data-flow-screen className="flex min-h-0 flex-1 flex-col">{children}</div> }))
vi.mock('@/lib/posthog', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/posthog')>(), captureGuidedFlowEvent: vi.fn() }))

function supportMarkup(locale: 'en' | 'pt-BR', email: string) {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={locale === 'pt-BR' ? ptBR : en}>
      <SupportFlow
        step="message" email={email} subject="problem" message="" appVersion={null}
        messageMaxLength={5000} messageOverLimitHint={null} validationMessage={null} error={null}
        subjectError={null} messageError={null} isSending={false} isOnline
        disabledReason={null} subjectFocusRequest={0} messageFocusRequest={0}
        onSubjectSelect={doNothing} onMessageChange={doNothing} onMessageBlur={doNothing}
        onSend={doNothing} onEdit={doNothing} onBack={doNothing} onClose={doNothing}
      />
    </NextIntlClientProvider>,
  )
}

describe('support flow geometry in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string

  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  for (const locale of ['pt-BR', 'en'] as const) {
    it.each([320, 360, 384, 412])(`keeps labels whole and reply text within two lines in ${locale} at %ipx`, async (width) => {
      const page = await browser.newPage({ viewport: { width, height: 900 } })
      try {
        await page.setContent(`<style>${stylesheet}body { padding: 24px; }</style>${supportMarkup(locale, replyEmail)}`)
        await loadAppFonts(page)
        await markUserText(page, [replyEmail])
        await expectLabelsFit(page, page.locator('[data-flow-screen]'), [replyEmail])
        const email = page.getByText(replyEmail, { exact: true })
        const geometry = await email.evaluate((element) => {
          const content = element.closest('[data-personal-text-content]')!
          const style = getComputedStyle(content)
          const textStyle = getComputedStyle(element)
          return {
            width: element.getBoundingClientRect().width,
            available: content.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight),
            lines: element.clientHeight / Number.parseFloat(textStyle.lineHeight),
            clamp: textStyle.webkitLineClamp,
            clipped: element.scrollHeight > element.clientHeight,
          }
        })
        expect(geometry.width).toBeCloseTo(geometry.available, 0)
        expect(geometry.lines).toBeLessThanOrEqual(2)
        if (geometry.clipped) expect(geometry.clamp).toBe('2')
        for (const mode of ['light', 'dark'] as const) {
          const variables = resolveWebThemeVariables('purple', mode)
          await page.addStyleTag({ content: `:root { ${Object.entries(variables).map(([name, value]) => `${name}: ${value};`).join(' ')} }` })
          const control = page.getByRole('button', { name: replyEmail, exact: false })
          await page.mouse.move(0, 0)
          const readFill = () => control.evaluate((element) => {
            for (const animation of element.getAnimations()) animation.finish()
            const canvas = document.createElement('canvas')
            const context = canvas.getContext('2d')!
            context.fillStyle = getComputedStyle(document.body).backgroundColor
            context.fillRect(0, 0, 1, 1)
            context.fillStyle = getComputedStyle(element).backgroundColor
            context.fillRect(0, 0, 1, 1)
            const [red, green, blue] = context.getImageData(0, 0, 1, 1).data
            return `rgb(${red},${green},${blue})`
          })
          const resting = await readFill()
          await control.hover()
          const hovered = await readFill()
          expect(contrastOnSurface(hovered, [resting])).toBeGreaterThanOrEqual(1.25)
          expect(contrastOnSurface(variables['--fg-1']!, [hovered])).toBeGreaterThanOrEqual(4.5)
          expect(contrastOnSurface(variables['--fg-2']!, [hovered])).toBeGreaterThanOrEqual(4.5)
        }
      } finally {
        await page.close()
      }
    })
  }
})
