import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { BottomTabBar } from '@/components/navigation/bottom-tab-bar'
import { DestinationIcon } from '@/components/navigation/destination-icon'
import { DESTINATION_ICONS, SHELL_DESTINATION_IDS } from '@orbit/shared/utils'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

const hrefs = { hoje: '/', calendario: '/calendar', progresso: '/progress', perfil: '/profile' }
const cases = [en, ptBR].flatMap((messages) => [320, 360, 412, 840].flatMap((width) => [1, 2].map((textScale) => ({ messages, width, textScale }))))

function Bar({ messages, activeId = 'hoje' }: Readonly<{ messages: typeof en; activeId?: string }>) {
  return <BottomTabBar label={messages.nav.mainNavigation} activeId={activeId} onSelect={vi.fn()} createLabel={messages.nav.createHabit} onCreate={vi.fn()}
    items={SHELL_DESTINATION_IDS.map((id) => ({ id, href: hrefs[id], label: messages.nav[DESTINATION_ICONS[id].commandId], icon: ({ active }) => <DestinationIcon destination={id} color={active ? 'var(--primary)' : 'var(--fg-3)'} /> }))} />
}

describe('Bottom tab bar geometry in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it('names each destination and the create control for a screen reader, and marks the current one', () => {
    const { container } = render(<Bar messages={en} activeId="progresso" />)
    const names = [...container.querySelectorAll('nav a, nav button')].map((control) => control.getAttribute('aria-label'))
    expect(names).toEqual([en.nav.today, en.nav.calendar, en.nav.createHabit, en.nav.progress, en.nav.profile])
    expect(container.querySelectorAll('[aria-current="page"]')).toHaveLength(1)
    expect(container.querySelector('[aria-current="page"]')).toHaveAttribute('aria-label', en.nav.progress)
  })

  it.each(cases)('keeps five 44 px controls apart, whole and inside the window at $width with text scale $textScale', async ({ messages, width, textScale }) => {
    const { container } = render(<Bar messages={messages} />)
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: 740 } })
    try {
      await page.setContent(`<!DOCTYPE html><html style="font-size:${16 * textScale}px"><style>${stylesheet}</style>${container.innerHTML}</html>`)
      const controls = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('nav a, nav button')].map((control) => {
        const box = control.getBoundingClientRect()
        return { name: control.getAttribute('aria-label'), left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height }
      }))
      expect(controls).toHaveLength(5)
      for (const [index, control] of controls.entries()) {
        expect(control.width, control.name ?? '').toBeGreaterThanOrEqual(44)
        expect(control.height, control.name ?? '').toBeGreaterThanOrEqual(44)
        expect(control.left, control.name ?? '').toBeGreaterThanOrEqual(0)
        expect(control.right, control.name ?? '').toBeLessThanOrEqual(width)
        expect(control.bottom, control.name ?? '').toBeLessThanOrEqual(740)
        const next = controls[index + 1]
        if (next) expect(next.left - control.right, `${control.name} to ${next.name}`).toBeGreaterThanOrEqual(0)
      }
    } finally { await page.close() }
  })
})
