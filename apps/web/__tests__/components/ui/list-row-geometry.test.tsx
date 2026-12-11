import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { render, within } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { PROFILE_SUBMENUS } from '@orbit/shared/utils/profile-navigation'
import { INTERACTION_FILL_CLEARANCE } from '@orbit/shared/theme'
import { AccountNavigationRow } from '@/app/(app)/profile/_components/account-navigation-row'
import { ProfileAccountContent } from '@/app/(app)/profile/_components/profile-account-content'
import { ListRow } from '@/components/ui/list-row'
import { bundleSlipAlertSection } from '@/__tests__/support/profile-settings-browser'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-shell-notice-slot', () => ({ useShellNoticeSlot: vi.fn() }))
vi.mock('@/hooks/use-flag', () => ({ useFlag: () => false }))
vi.mock('@/lib/posthog', () => ({ getAnalyticsOptOut: () => null, subscribeAnalyticsOptOut: () => () => {}, setAnalyticsOptOut: vi.fn() }))
vi.mock('@/app/(app)/profile/_components/use-data-export', () => ({ useDataExport: () => ({ isExporting: false, exportDone: false, exportError: null, exportData: vi.fn(), clearExportDone: vi.fn() }) }))
vi.mock('@/app/(app)/profile/_components/edit-name-sheet', () => ({ EditNameSheet: () => null }))
vi.mock('@/app/(app)/profile/_components/fresh-start-modal', () => ({ FreshStartModal: () => null }))
vi.mock('@/app/(app)/profile/_components/delete-account-modal', () => ({ DeleteAccountModal: () => null }))

describe('account navigation row', () => {
  it.each([
    createMockProfile({ name: 'Ana', email: 'a@b.co' }),
    createMockProfile({ name: 'Pessoa com um nome completo escrito no próprio perfil', email: `${'longaddress'.repeat(12)}@example.com` }),
    undefined,
  ])('offers only the Conta link with the full accessible account text', (profile) => {
    const { container } = render(<NextIntlClientProvider locale="pt-BR" messages={ptBR} timeZone="UTC">
      <AccountNavigationRow profile={profile} submenu={PROFILE_SUBMENUS[0]!} />
    </NextIntlClientProvider>)
    const row = within(container)
    expect(row.getAllByRole('link')).toHaveLength(1)
    expect(row.getByRole('link')).toHaveAttribute('href', '/profile/account')
    expect(row.getByRole('link')).toHaveAccessibleName(`${profile?.name ?? ptBR.profile.submenus.account}, ${profile?.email ?? ''}, conta`)
    expect(row.queryByRole('button', { name: /Ver detalhes/ })).not.toBeInTheDocument()
    expect(row.queryAllByRole('button')).toHaveLength(0)
    expect(row.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('personal ListRow text in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  let slipAlertScript: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    slipAlertScript = bundleSlipAlertSection()
    const source = resolve('app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each([320, 360, 384, 412].flatMap((width) => [{ locale: 'en', words: en, width }, { locale: 'pt-BR', words: ptBR, width }]))('keeps the avoid-habit explanation fully visible at $width in $locale', async ({ words, width }) => {
    const markup = renderToStaticMarkup(<div style={{ padding: 16 }}>
      <ListRow placement="column" title={words.habits.form.habitTypeAvoid} description={words.habits.form.habitTypeAvoidHint} toggle={{ checked: true, onChange: vi.fn() }} />
    </div>)
    const page = await browser.newPage({ viewport: { width, height: 800 } })
    try {
      await page.setContent(`<style>${stylesheet}</style>${markup}`)
      await loadAppFonts(page)
      const geometry = await page.evaluate(() => {
        const description = document.querySelector<HTMLElement>('[data-slot="list-row-description"]')!
        const range = document.createRange()
        range.selectNodeContents(description)
        const rects = Array.from(range.getClientRects())
        const bounds = description.getBoundingClientRect()
        return { lines: new Set(rects.map((rect) => rect.top)).size, fits: rects.every((rect) => rect.left >= bounds.left && rect.right <= bounds.right + 1 && rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1), visible: description.clientWidth >= description.scrollWidth }
      })
      expect(geometry.lines).toBeGreaterThan(0)
      expect(geometry.lines).toBeLessThanOrEqual(2)
      expect(geometry).toMatchObject({ fits: true, visible: true })
    } finally { await page.close() }
  })

  it.each([320, 360, 384, 412].flatMap((width) => [1, 2].flatMap((textScale) => [en, ptBR].map((words) => ({ width, textScale, words })))))('keeps paused feature titles and descriptions unclipped at $width, scale $textScale', async ({ width, textScale, words }) => {
    const paused = words.trial.expired
    const markup = renderToStaticMarkup(<div style={{ padding: 24 }}>
      {[paused.astraCeiling, paused.calendarSync, paused.retrospective, paused.proactiveAstra].map((title) => <ListRow key={title} readOnly textMode="label" title={title} description={paused.paused} />)}
    </div>)
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}:root { font-size: ${16 * textScale}px; }</style>${markup}`)
      await loadAppFonts(page)
      const texts = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('[data-slot="list-row-title"], [data-slot="list-row-description"]')).map((element) => ({ text: element.textContent, height: element.clientHeight, scrollHeight: element.scrollHeight })))
      expect(texts).toHaveLength(8)
      for (const text of texts) expect(text.scrollHeight, text.text!).toBeLessThanOrEqual(text.height)
    } finally { await page.close() }
  })

  it.each([600, 840, 1100, 1352].flatMap((width) => [1, 2].flatMap((textScale) => ['Ana', 'Ana Silva'].map((name) => ({ width, textScale, name })))))('matches the composed Conta and Perfil rows at $width, scale $textScale for $name', async ({ width, textScale, name }) => {
    const profile = createMockProfile({ name, email: 'ana@example.com' })
    const { container } = render(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <div data-case="account"><ProfileAccountContent profile={profile} patchProfile={vi.fn()} /></div>
      <div data-case="navigation"><AccountNavigationRow profile={profile} submenu={PROFILE_SUBMENUS[0]!} /></div>
      <div data-case="plain"><ListRow title={name} description={profile.email} wrapTitle onClick={vi.fn()} /></div>
    </NextIntlClientProvider>)
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}:root { font-size: ${16 * textScale}px; }</style>${container.innerHTML}`)
      await loadAppFonts(page)
      const rows = await page.evaluate(() => ['account', 'navigation', 'plain'].map((kind) => {
        const row = document.querySelector(`[data-case="${kind}"] .orbit-list-row-shell`)!
        const title = row.querySelector('[data-slot="list-row-title"]')!
        const description = row.querySelector('[data-slot="list-row-description"]')!
        return { height: row.getBoundingClientRect().height, titleHeight: title.getBoundingClientRect().height, descriptionHeight: description.getBoundingClientRect().height }
      }))
      for (const row of rows) {
        if (textScale === 1) expect(row.height).toBeGreaterThanOrEqual(68)
        else expect(row.height).toBeGreaterThan(68)
      }
      if (textScale === 1) { expect(rows[0]!.height).toBeCloseTo(69.7, 0); expect(rows[2]!.height).toBe(68) }
      expect(rows[0]).toEqual(rows[1])
    } finally { await page.close() }
  })

  it.each([412, 1352].flatMap((width) => [1, 2].map((textScale) => ({ width, textScale }))))('aligns locked slip-alert accessories to the first line at $width, scale $textScale', async ({ width, textScale }) => {
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}:root { font-size: ${16 * textScale}px; }</style><main id="root" style="padding:24px"></main>`)
      await loadAppFonts(page)
      await page.addScriptTag({ content: slipAlertScript })
      await page.getByRole('button').waitFor()
      await loadAppFonts(page)
      await page.waitForFunction(() => {
        const title = document.querySelector<HTMLElement>('[data-slot="list-row-title"]')!
        const wrapped = title.getBoundingClientRect().height > parseFloat(getComputedStyle(title).lineHeight) + 0.5
        return wrapped === title.hasAttribute('data-row-multiline')
      })
      const geometry = await page.evaluate(() => {
        const title = document.querySelector<HTMLElement>('[data-slot="list-row-title"]')!
        const bounds = title.getBoundingClientRect()
        const lineHeight = parseFloat(getComputedStyle(title).lineHeight)
        const firstLineCentre = bounds.top + lineHeight / 2
        const accessories = ['list-row-icon', 'list-row-chevron'].map((slot) => {
          const accessory = document.querySelector(`[data-slot="${slot}"]`)!.getBoundingClientRect()
          return { slot, offset: Math.abs(accessory.top + accessory.height / 2 - firstLineCentre) }
        })
        const badge = document.querySelector('[data-slot="list-row-trailing"]')!.getBoundingClientRect()
        const description = document.querySelector('[data-slot="list-row-description"]')!.getBoundingClientRect()
        const row = document.querySelector('.orbit-list-row-shell')!.getBoundingClientRect()
        return { accessories, badge: { top: badge.top, bottom: badge.bottom, left: badge.left, right: badge.right, height: badge.height, offset: Math.abs(badge.top + badge.height / 2 - firstLineCentre) }, descriptionBottom: description.bottom, titleBottom: bounds.bottom, row: { bottom: row.bottom, left: row.left, right: row.right } }
      })
      for (const accessory of geometry.accessories) expect(accessory.offset, accessory.slot).toBeLessThanOrEqual(1)
      expect(geometry.badge.height).toBeGreaterThan(0)
      expect(geometry.badge.left).toBeGreaterThanOrEqual(geometry.row.left)
      expect(geometry.badge.right).toBeLessThanOrEqual(geometry.row.right)
      expect(geometry.badge.bottom).toBeLessThanOrEqual(geometry.row.bottom)
      if (geometry.badge.top >= geometry.titleBottom) expect(geometry.badge.top - geometry.descriptionBottom).toBeCloseTo(12, 1)
      else expect(geometry.badge.offset).toBeLessThanOrEqual(1)
    } finally { await page.close() }
  })

  it.each([412, 1352])('shares the inset, trailing edge and block padding at %s', async (width) => {
    const markup = renderToStaticMarkup(<ListRow title="Tags" value="3" trailing={<span>Pro</span>} onClick={vi.fn()} />)
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style>${markup}`)
      const geometry = await page.getByRole('button', { name: /Tags/ }).evaluate((body) => {
        const style = getComputedStyle(body)
        const content = body.firstElementChild!
        const first = content.firstElementChild!.getBoundingClientRect()
        const last = content.lastElementChild!.getBoundingClientRect()
        const bounds = body.getBoundingClientRect()
        return { start: first.left - bounds.left, end: bounds.right - last.right, padding: style.paddingBlock, minimum: style.minHeight, chevronWidth: last.width }
      })
      expect(geometry).toEqual({ start: 16, end: 16, padding: '12px', minimum: '52px', chevronWidth: 24 })
    } finally { await page.close() }
  })

  it.each((['light', 'dark'] as const).flatMap((mode) => [412, 1352].map((width) => ({ mode, width }))))('matches the column fill, focus and hit bounds in $mode at $width', async ({ mode, width }) => {
    const markup = renderToStaticMarkup(<ListRow title="Tags" placement="column" onClick={vi.fn()} />)
    const page = await browser.newPage({ viewport: { width, height: 915 }, reducedMotion: 'reduce' })
    try {
      const variables = Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<html class="${mode}" style="${variables}"><style>${stylesheet}</style><body><button id="focus-start">Start</button><main style="padding:16px">${markup}</main></body></html>`)
      const control = page.getByRole('button', { name: 'Tags', exact: true })
      const fill = control.locator('[data-press-fill]')
      const bounds = (await control.boundingBox())!
      const painted = (await fill.boundingBox())!
      expect(painted.x).toBe(INTERACTION_FILL_CLEARANCE)
      expect(width - painted.x - painted.width).toBe(INTERACTION_FILL_CLEARANCE)
      expect(painted.height).toBe(bounds.height)
      await control.evaluate((element) => { element.addEventListener('click', () => element.setAttribute('data-activated', 'true')) })
      for (const x of [bounds.x - 16 + 2, bounds.x + bounds.width + 16 - 2]) {
        await control.evaluate((element) => element.removeAttribute('data-activated'))
        await page.mouse.click(x, painted.y + painted.height / 2)
        expect(await control.getAttribute('data-activated')).toBe('true')
      }
      await page.mouse.move(0, 0)
      await page.locator('#focus-start').focus()
      await page.keyboard.press('Tab')
      expect(await control.evaluate((element) => element.matches(':focus-visible'))).toBe(true)
      const focus = await fill.evaluate((element) => {
        const style = getComputedStyle(element)
        const body = getComputedStyle(element.parentElement!)
        return { outline: style.outlineWidth, offset: style.outlineOffset, radius: style.borderRadius, fill: style.backgroundColor, bodyOutline: body.outlineStyle }
      })
      expect(focus).toMatchObject({ outline: '2px', offset: '-2px', radius: '12px', bodyOutline: 'none' })
      await expect.poll(() => fill.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)')
      await control.evaluate((element) => element.removeAttribute('data-activated'))
      await page.keyboard.press('Space')
      expect(await control.getAttribute('data-activated')).toBe('true')
    } finally { await page.close() }
  })

  it.each((['light', 'dark'] as const).flatMap((mode) => (['body', 'action'] as const).map((kind) => ({ mode, kind }))))('paints the $kind touch press fill in $mode', async ({ mode, kind }) => {
    const markup = renderToStaticMarkup(<ListRow title="Open day" description="Selected day" accessibilityLabel="Open day" href="/?date=2026-09-04"
      action={{ icon: 'chevron-down', label: 'View details', onPress: vi.fn() }} />)
    const page = await browser.newPage({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' })
    try {
      const variables = Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<html class="${mode}" style="${variables}"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${stylesheet}</style><body>${markup}</body></html>`)
      await page.bringToFront()
      expect(await page.evaluate(() => matchMedia('(hover: none)').matches)).toBe(true)
      const session = await page.context().newCDPSession(page)
      const body = page.getByRole('link', { name: 'Open day' })
      const action = page.getByRole('button', { name: 'View details' })
      const control = kind === 'body' ? body : action
      await control.scrollIntoViewIfNeeded()
      await control.evaluate((element) => {
        element.setAttribute('data-test-touch-control', 'true')
        element.addEventListener('touchstart', () => element.setAttribute('data-test-touch-held', 'true'), { passive: true })
        for (const event of ['touchend', 'touchcancel']) element.addEventListener(event, (touch) => {
          touch.preventDefault()
          element.removeAttribute('data-test-touch-held')
        }, { passive: false })
      })
      const box = (await control.boundingBox())!
      await session.send('DOM.enable')
      await session.send('CSS.enable')
      const { root } = await session.send('DOM.getDocument', { depth: 0 })
      const { nodeId } = await session.send('DOM.querySelector', { nodeId: root.nodeId, selector: '[data-test-touch-control]' })
      try {
        try {
          await session.send('Input.dispatchTouchEvent', {
            type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
          })
          await expect.poll(() => control.getAttribute('data-test-touch-held')).toBe('true')
        } finally {
          await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        }
        await expect.poll(() => control.getAttribute('data-test-touch-held')).toBeNull()
        await session.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['active'] })
        await expect.poll(() => control.evaluate((element, pseudo) => {
          const probe = document.createElement('span')
          probe.style.background = 'var(--bg-hover)'
          probe.style.position = 'fixed'
          probe.style.pointerEvents = 'none'
          document.body.append(probe)
          const expected = getComputedStyle(probe).backgroundColor
          probe.remove()
          return getComputedStyle(pseudo ? element.closest('.orbit-list-row-shell')! : element, pseudo).backgroundColor === expected
        }, kind === 'body' ? '::before' : null), { message: 'touch press paints --bg-hover without hover media support' }).toBe(true)
        if (kind === 'action') expect(await control.evaluate((element) => getComputedStyle(element.closest('.orbit-list-row-shell')!, '::before').backgroundColor), 'row fill while the action is pressed').toBe('rgba(0, 0, 0, 0)')
        const corners = await control.evaluate((element) => {
          const style = getComputedStyle(element)
          return [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomLeftRadius, style.borderBottomRightRadius]
        })
        if (control === body) {
          expect(corners).toEqual(['12px', '12px', '12px', '12px'])
          const secondary = await body.locator('[data-slot="list-row-description"]').evaluate((element) => {
            const probe = document.createElement('span')
            probe.style.color = 'var(--fg-2)'
            document.body.append(probe)
            const expected = getComputedStyle(probe).color
            probe.remove()
            return { color: getComputedStyle(element).color, expected }
          })
          expect(secondary.color).toBe(secondary.expected)
        } else {
          expect(corners.every((corner) => Number.parseFloat(corner) >= box.width / 2)).toBe(true)
          expect(await body.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
        }
      } finally {
        await session.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] })
        await session.detach()
      }
    } finally { await page.close() }
  })

  it.each([1, 2])('gives the composed account row two-line geometry at %s text scale', async (textScale) => {
    const { container } = render(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <div style={{ width: 288 }}><AccountNavigationRow profile={createMockProfile({ name: 'Ana', email: 'a@b.co' })} submenu={PROFILE_SUBMENUS[0]!} /></div>
    </NextIntlClientProvider>)
    const page = await browser.newPage()
    try {
      await page.setContent(`<style>${stylesheet}:root { font-size: ${16 * textScale}px; --fg-3: #777777; }</style>${container.innerHTML}`)
      await loadAppFonts(page)
      const measured = await page.locator('.orbit-list-row-body').evaluate((body) => {
        const email = body.querySelector('[data-slot="list-row-description"]')!
        const style = getComputedStyle(body)
        const emailStyle = getComputedStyle(email)
        return { height: body.getBoundingClientRect().height, minimum: parseFloat(style.minHeight), paddingTop: style.paddingTop, paddingBottom: style.paddingBottom, fontSize: parseFloat(emailStyle.fontSize), color: emailStyle.color }
      })
      expect(measured).toMatchObject({ minimum: 68, paddingTop: '12px', paddingBottom: '12px', fontSize: 14 * textScale, color: 'rgb(119, 119, 119)' })
      if (textScale === 1) expect(Math.abs(measured.height - 69.7)).toBeLessThanOrEqual(1)
      else expect(measured.height).toBeGreaterThan(68)
    } finally { await page.close() }
  })

  it.each([undefined, true, false].flatMap((inset) => ['Ana', 'Ana Silva'].map((name) => ({ inset, name }))))('keeps the personal text start inset $inset for $name without removing other padding', async ({ inset, name }) => {
    const { container } = render(<div style={{ width: 288 }}>
      <ListRow title={name} description="a@b.co" textMode="personal" personalExpanded personalTextInsetStart={inset} onClick={vi.fn()} />
    </div>)
    const page = await browser.newPage()
    try {
      await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      await loadAppFonts(page)
      const geometry = await page.evaluate(() => {
        const body = document.querySelector('.orbit-list-row-body')!
        return ['list-row-title', 'list-row-description'].map((slot) => {
          const text = document.querySelector(`[data-slot="${slot}"]`)!
          const range = document.createRange()
          range.selectNodeContents(text)
          const padded = text.hasAttribute('data-personal-text-expanded') && !text.parentElement!.hasAttribute('data-personal-text') && text.parentElement!.style.whiteSpace ? text.parentElement! : text
          const style = getComputedStyle(padded)
          return { inset: range.getBoundingClientRect().left - body.getBoundingClientRect().left, paddingEnd: parseFloat(style.paddingInlineEnd), paddingTop: parseFloat(style.paddingTop), paddingBottom: parseFloat(style.paddingBottom) }
        })
      })
      for (const text of geometry) expect(text).toMatchObject({ inset: inset === false ? 16 : 20, paddingEnd: inset === false ? 0 : 4, paddingTop: 0, paddingBottom: 0 })
    } finally { await page.close() }
  })

  it('keeps each name word on one line in a 288px column and clamps the title to two lines', async () => {
    const name = 'Pessoa com um nome completo escrito no próprio perfil'
    const { container } = render(<div style={{ width: 288 }}>
      <ListRow title={name} description={name} textMode="personal" chevron={false} onClick={vi.fn()} />
    </div>)
    const page = await browser.newPage()
    try {
      await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      await loadAppFonts(page)
      const geometry = await page.evaluate(() => {
        const title = document.querySelector<HTMLElement>('[data-slot="list-row-title"]')!
        return [title, document.querySelector<HTMLElement>('[data-slot="list-row-description"]')!].map((element) => {
          const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
          const texts: Node[] = []
          while (walker.nextNode()) texts.push(walker.currentNode)
          const words = texts.flatMap((text) => Array.from(text.textContent!.matchAll(/\S+/g)).map((match) => {
            const range = document.createRange()
            range.setStart(text, match.index)
            range.setEnd(text, match.index + match[0].length)
            return { word: match[0], lines: range.getClientRects().length }
          }))
          const style = getComputedStyle(element)
          return { words, height: element.getBoundingClientRect().height, lineHeight: parseFloat(style.lineHeight), clamp: style.webkitLineClamp, overflow: style.overflow }
        })
      })
      for (const block of geometry) {
        for (const word of block.words) expect(word.lines, word.word).toBe(1)
        expect(block.height).toBeLessThanOrEqual(2 * block.lineHeight + 1)
        expect(block.clamp).toBe('2')
        expect(block.overflow).toBe('hidden')
      }
    } finally { await page.close() }
  })

  it.each([`${'longaddress'.repeat(12)}@example.com`, `Ler ${'palavralonga'.repeat(12)} todos os dias`])('keeps oversized tokens intact with tail ellipsis: %s', async (email) => {
    const { container } = render(<div style={{ width: 288 }}>
      <ListRow title={email} description={email} textMode="personal" chevron={false} onClick={vi.fn()} />
    </div>)
    const page = await browser.newPage()
    try {
      await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      await loadAppFonts(page)
      const geometry = await page.evaluate(() => {
        const title = document.querySelector<HTMLElement>('[data-slot="list-row-title"]')!
        return [title, document.querySelector<HTMLElement>('[data-slot="list-row-description"]')!].map((element) => {
          const range = document.createRange()
          range.selectNodeContents(element)
          const style = getComputedStyle(element)
          const words = Array.from(element.textContent!.matchAll(/\S+/g)).map((match) => {
            const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
            while (walker.nextNode()) {
              const node = walker.currentNode
              const start = node.textContent!.indexOf(match[0])
              if (start < 0) continue
              const word = document.createRange()
              word.setStart(node, start)
              word.setEnd(node, start + match[0].length)
              return new Set(Array.from(word.getClientRects()).map((rect) => rect.top)).size
            }
            return 0
          })
          return { words, lines: new Set(Array.from(range.getClientRects()).map((rect) => rect.top)).size, height: element.getBoundingClientRect().height, lineHeight: parseFloat(style.lineHeight) }
        })
      })
      for (const block of geometry) {
        expect(block.words.every((lines) => lines === 1)).toBe(true)
        expect(block.height).toBeLessThanOrEqual(2 * block.lineHeight + 1)
        if (!email.includes(' ')) expect(block.height).toBeCloseTo(block.lineHeight, 0)
      }
    } finally { await page.close() }
  })
})
