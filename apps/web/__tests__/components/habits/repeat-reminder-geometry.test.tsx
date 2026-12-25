import { execFileSync } from 'node:child_process'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { compileHabitRowStylesheet } from '@/__tests__/support/habit-row-standard-geometry'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { HABIT_REMINDER_PRESETS } from '@orbit/shared/utils'
import { REPEAT_REMINDER_INTERVALS } from '@orbit/shared/utils/repeat-reminders'
import { readControlHitArea } from '@/test-support/control-hit-area'

function bundleRepeatSurfaces() {
  const contents = `import React, { useState } from 'react';
    import { createRoot } from 'react-dom/client';
    import { NextIntlClientProvider, useTranslations } from 'next-intl';
    import en from '../../packages/shared/src/i18n/en.json';
    import ptBR from '../../packages/shared/src/i18n/pt-BR.json';
    import { createMockHabit } from '../../packages/shared/src/__tests__/factories';
    import { HabitRow } from './components/habits/habit-row';
    import { RepeatReminderFields } from './components/habits/habit-form-fields/repeat-reminder-fields';
    import { SetTimeReminders } from './components/habits/habit-form-fields/set-time-reminders';
    import { Sheet } from './components/ui/sheet';
    import { useSheetHost } from './hooks/use-sheet-host';
    import { PillButton } from './components/ui/pill-button';
    const root = document.getElementById('root');
    const locale = root.dataset.locale;
    function TimingSheet() {
      const t = useTranslations();
      const [offsets, setOffsets] = useState([0, 15, 30]);
      const [clocks, setClocks] = useState([{ when: 'day_before', time: '18:00' }]);
      const { sheetRef, closeSheet } = useSheetHost();
      return <Sheet ref={sheetRef} open title={t('habits.flow.reminderKind.question')} onClose={() => {}}
        actions={<PillButton onClick={() => closeSheet()}>{t('common.done')}</PillButton>}>
        <fieldset className="m-0 flex min-w-0 flex-col gap-6 border-0 p-0">
          <SetTimeReminders hasTime offsets={offsets} clocks={clocks} hideDayBefore={false} onOffsetsChange={setOffsets} onClocksChange={setClocks} onRefuse={() => {}} />
        </fieldset>
      </Sheet>;
    }
    function Surfaces() {
      const [repeat, setRepeat] = useState({ intervalMinutes: 480, activeStart: '20:00', activeEnd: '06:00', startAtUtc: '2026-10-29T00:00:00Z' });
      return <main style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
        <section id="repeat-form"><RepeatReminderFields value={repeat} timeZone="UTC" onChange={setRepeat} /></section>
        {[0, 1].map(depth => <HabitRow key={depth} habit={createMockHabit({ title: 'Water', repeatReminder: repeat, nextReminderAtUtc: '2026-10-29T04:00:00Z' })} depth={depth} actions={{ onEdit: () => {} }} />)}
      </main>;
    }
    createRoot(root).render(<NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ptBR} timeZone="UTC">{root.dataset.timing ? <TimingSheet /> : <Surfaces />}</NextIntlClientProvider>);`
  const options = { stdin: { contents, resolveDir: process.cwd(), loader: 'tsx' }, bundle: true, write: false, format: 'iife', platform: 'browser', conditions: ['browser'], alias: { '@sentry/nextjs': '@sentry/react' }, jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' } }
  const script = `import { build } from 'esbuild';
    const options = ${JSON.stringify(options)};
    options.plugins = [{ name: 'repeat-boundaries', setup(build) {
      build.onResolve({ filter: /use-profile$/ }, args => ({ path: args.path, namespace: 'repeat-boundary' }));
      build.onLoad({ filter: /.*/, namespace: 'repeat-boundary' }, () => ({ loader: 'js', contents: 'export const useProfile = () => ({ profile: { uses24HourClock: true, timeZone: "UTC" } }); export const useHasProAccess = () => true;' }));
    }}];
    const result = await build(options); process.stdout.write(result.outputFiles[0].text);`
  return execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 })
}

type Tab = Awaited<ReturnType<Browser['newPage']>>

async function setPageContent(page: Tab, html: string) {
  await page.route('https://orbit.test/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>orbit</title>' }))
  await page.goto('https://orbit.test/')
  await page.setContent(html)
}

describe('repeat reminder compact surfaces', () => {
  let launch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  let bundle: string
  registerChromeLaunchHook(beforeAll, async (pending) => { launch = pending; browser = await pending })
  beforeAll(async () => { stylesheet = await compileHabitRowStylesheet(); bundle = bundleRepeatSurfaces() })
  afterAll(async () => { await closeChrome(launch) })

  it.each([320, 1280].flatMap(width => [1, 2].flatMap(scale => (['en', 'pt-BR'] as const).flatMap(locale => (['light', 'dark'] as const).map(mode => ({ width, scale, locale, mode }))))))(
    'keeps every reminder inside the sheet, whole and easy to press, at $width and $scale in $locale/$mode', async ({ width, scale, locale, mode }) => {
    const page = await browser.newPage({ viewport: { width, height: 915 }, reducedMotion: 'reduce' })
    try {
      const tokens = Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value}`).join(';')
      await setPageContent(page, `<!doctype html><style>${stylesheet}:root{${tokens};font-size:${16 * scale}px}body{margin:0;background:var(--bg)}</style><div id="root" data-locale="${locale}" data-timing="true"></div>`)
      await loadAppFonts(page)
      await page.addScriptTag({ content: bundle })
      const messages = locale === 'en' ? en : ptBR
      const timing = page.getByRole('dialog', { name: messages.habits.flow.reminderKind.question, exact: true })
      const answers = timing.getByRole('checkbox')
      await expect.poll(() => answers.count()).toBe(HABIT_REMINDER_PRESETS.length + 1)
      expect(await timing.getByRole('checkbox', { checked: true }).count()).toBe(4)
      const boxes = await answers.evaluateAll((elements) => elements.map((element) => {
        const box = element.getBoundingClientRect()
        const frame = element.closest('fieldset fieldset')!.getBoundingClientRect()
        return { height: box.height, fits: box.left >= frame.left - 1 && box.right <= frame.right + 1, whole: element.scrollWidth <= element.clientWidth + 1 }
      }))
      for (const box of boxes) {
        expect(box.height).toBeGreaterThanOrEqual(44)
        expect(box).toMatchObject({ fits: true, whole: true })
      }
    } finally { await page.close() }
  })

  it.each([412, 1280])('keeps the custom reminder Add target reachable in the reminder sheet at %spx', async (width) => {
    const page = await browser.newPage({ viewport: { width, height: 915 }, reducedMotion: 'reduce' })
    try {
      const tokens = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
      await setPageContent(page, `<!doctype html><style>${stylesheet}:root{${tokens};font-size:16px}body{margin:0;background:var(--bg)}</style><div id="root" data-locale="pt-BR" data-timing="true"></div>`)
      await loadAppFonts(page)
      await page.addScriptTag({ content: bundle })
      const timing = page.getByRole('dialog', { name: ptBR.habits.flow.reminderKind.question, exact: true })
      await timing.getByRole('button', { name: ptBR.habits.form.reminderAddOffset, exact: true }).click()
      await timing.getByRole('textbox', { name: ptBR.habits.form.reminderCustomLabel }).fill('45')
      const add = timing.getByRole('button', { name: ptBR.common.add, exact: true })
      await add.scrollIntoViewIfNeeded()
      await add.hover()
      const hit = await add.evaluate(readControlHitArea)
      const blocker = await add.evaluate(element => {
        const bounds = element.getBoundingClientRect()
        return document.elementFromPoint(bounds.left + bounds.width / 2, bounds.bottom + 1.99)?.outerHTML
      })
      expect(hit.checks, blocker).toEqual([true, true, true, true])
      expect(hit.width).toBeGreaterThanOrEqual(44)
      expect(hit.height).toBeGreaterThanOrEqual(44)
      await add.click()
      expect(await timing.getByText(ptBR.habits.form.reminderCustomLabel, { exact: true }).count()).toBe(0)
      expect(await timing.getByRole('checkbox', { name: `45 ${ptBR.habits.form.reminderMinutes}`, exact: true, checked: true }).count()).toBe(1)
    } finally { await page.close() }
  })

  it.each(([320, 360, 384, 412]).flatMap(width => (['en', 'pt-BR'] as const).flatMap(locale => (['light', 'dark'] as const).map(mode => ({ width, locale, mode })))))(
    'fits complete labels with one focus indicator at $width in $locale/$mode', async ({ width, locale, mode }) => {
      const page = await browser.newPage({ viewport: { width, height: 2200 }, reducedMotion: 'reduce' })
      try {
        const tokens = Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value}`).join(';')
        await setPageContent(page, `<!doctype html><style>${stylesheet}:root{${tokens};font-size:16px}body{margin:0;padding:16px;background:var(--bg)}</style><div id="root" data-locale="${locale}"></div>`)
        await loadAppFonts(page)
        await page.addScriptTag({ content: bundle })
        await page.waitForFunction(() => document.querySelectorAll('[data-testid="habit-row"]').length === 2)
        await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
        const messages = locale === 'en' ? en : ptBR
        const interval = page.getByRole('radiogroup', { name: messages.habits.form.repeatInterval, exact: true }).getByRole('radio', { checked: true })
        await page.keyboard.press('Tab')
        await interval.focus()
        await page.waitForFunction(() => [...document.querySelectorAll('[role="radio"]')].some(element => element.matches(':focus-visible') && getComputedStyle(element).outlineStyle !== 'none'))
        const focus = await interval.evaluate((element) => {
          const probe = document.createElement('span')
          probe.style.color = 'var(--fg-1)'
          element.parentElement!.append(probe)
          const ink = getComputedStyle(probe).color
          probe.remove()
          const style = getComputedStyle(element)
          const rings = [null, '::before', '::after'].flatMap(pseudo => [...getComputedStyle(element, pseudo).boxShadow.matchAll(/\b0px 0px 0px ([1-9]\d*)px/g)].map(ring => `${pseudo ?? 'element'} ${ring[1]}px`))
          return { outline: { style: style.outlineStyle, width: style.outlineWidth, offset: style.outlineOffset, color: style.outlineColor }, ink, rings }
        })
        expect(focus.outline).toEqual({ style: 'solid', width: '2px', offset: '2px', color: focus.ink })
        expect(focus.rings).toEqual([])
        const geometry = await page.evaluate(() => {
          const controls = [...document.querySelectorAll('#repeat-form [role="radio"]')].map(element => element.getBoundingClientRect())
          const next = [...document.querySelectorAll('[data-habit-row-meta-token]')].filter(element => /04:00/.test(element.textContent))
          return { scrollWidth: document.documentElement.scrollWidth, intervalCount: controls.length,
            next: next.map(element => { const range = document.createRange(); range.selectNodeContents(element.firstChild!); const rect = element.getBoundingClientRect(); return { lines: range.getClientRects().length, left: rect.left, right: rect.right, overflow: getComputedStyle(element).textOverflow } }),
            controlsFit: controls.every(rect => rect.left >= 16 && rect.right <= innerWidth - 16),
          }
        })
        expect(geometry.scrollWidth).toBeLessThanOrEqual(width)
        expect(geometry.controlsFit).toBe(true)
        expect(geometry.intervalCount).toBe(REPEAT_REMINDER_INTERVALS.length)
        expect(geometry.next).toHaveLength(2)
        for (const next of geometry.next) { expect(next.right).toBeLessThanOrEqual(width - 16); expect(next.left).toBeGreaterThanOrEqual(16); expect(next.overflow).not.toBe('ellipsis'); expect(next.lines).toBe(1) }
      } finally { await page.close() }
    },
  )
})
