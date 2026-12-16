// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { build } from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import type axe from 'axe-core'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { typeRoles } from '@orbit/shared/theme'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { loadAppFonts } from '@/__tests__/support/app-fonts'

const token = `${'longaddress'.repeat(12)}@example.com`
const labels = [token, `Read ${token} daily`]

describe('expanded RadioRow personal text in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  let componentScript: string
  const axeScript = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')

  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
    const result = await build({
      stdin: {
        contents: `import React, { useLayoutEffect, useState } from 'react';
          import { createRoot } from 'react-dom/client';
          import { RadioGroup } from './components/ui/radio-group';
          import { RadioRow } from './components/ui/select-check';
          import { EditorParentField } from './components/habits/editor-parent-field';
          import { EditorParentOwner } from './__tests__/support/editor-parent-owner';
          import portuguese from '../../packages/shared/src/i18n/pt-BR.json';
          import { ListRow } from './components/ui/list-row';
          import { CheckRow } from './components/ui/check-row';
          import { CalendarSyncEventRow } from './components/calendar-sync/calendar-sync-event-row';
          import { useTranslations } from 'next-intl';
          import { PersonalTextDetails } from './components/ui/personal-text-details';
          import { PickerRow } from './components/ui/picker-row';
          import { GoalLinkingField } from './components/habits/goal-linking-field';
          import { HabitDrill } from './components/habits/habit-list/habit-drill';
          import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
          import { goalKeys } from '@orbit/shared/query';
          import { createMockGoal } from '../../packages/shared/src/__tests__/factories';
          import { HabitRow } from './components/habits/habit-row';
          import { createMockHabit } from '../../packages/shared/src/__tests__/factories';
          import { SupportReplyEmail } from './app/(app)/support/_components/support-reply-email';
          import { NextIntlClientProvider } from 'next-intl';
          import messages from '../../packages/shared/src/i18n/en.json';
          function CalendarEvent({ label }) {
            const t = useTranslations();
            const [selected, select] = useState(false);
            return <CalendarSyncEventRow event={{ id: 'event', title: label, calendarName: label + '.source', startDate: '2026-07-01', startTime: '09:00', endTime: '10:00', isRecurring: false, recurrenceRule: null, reminders: [] }} weekStartDay={1} selected={selected} isReviewMode={false} suggestionId={null} dismissPending={false} onToggle={() => { select(!selected); document.getElementById('commits').textContent += 'toggle'; }} onDismiss={() => {}} t={t} />;
          }
          function Subjects() {
            const [selected, select] = useState(0);
            const [parentOpen, setParentOpen] = useState(false);
            const [parentId, setParentId] = useState('destination-0');
            const label = document.getElementById('root').dataset.label;
            const composition = document.getElementById('root').dataset.composition;
            const language = document.getElementById('root').dataset.locale || 'en';
            const copy = language === 'pt-BR' ? portuguese : messages;
            useLayoutEffect(() => {
              requestAnimationFrame(() => {
                const root = document.getElementById('root');
                const scroller = [...root.querySelectorAll('[data-personal-text], [data-personal-text] > span')].find(element => element.scrollWidth > element.clientWidth);
                root.dataset.firstFrameOverflow = String(Boolean(scroller));
                root.dataset.firstFrameTabIndex = scroller?.getAttribute('tabindex') ?? 'missing';
              });
            }, []);
            if (composition === 'editorParentOwner') {
              const locale = document.getElementById('root').dataset.locale || 'en';
              return <NextIntlClientProvider locale={locale} messages={locale === 'pt-BR' ? portuguese : messages} timeZone="UTC"><EditorParentOwner label={label} /></NextIntlClientProvider>;
            }
            if (composition.startsWith('editorParent')) {
              const locale = document.getElementById('root').dataset.locale || 'en';
              const copy = locale === 'pt-BR' ? portuguese : messages;
              const options = [{ id: null, label: copy.habits.moveParent.toRoot, emoji: null, depth: 0, childCount: 0, disabled: false, reason: null }, ...Array.from({ length: 10 }, (_, index) => ({ id: 'destination-' + index, label: label + ' ' + index, emoji: null, depth: 0, childCount: 0, disabled: false, reason: null }))];
              const state = composition === 'editorParentLoading' ? 'loading' : composition === 'editorParentError' ? 'error' : undefined;
              const parent = { open: parentOpen, selected: parentId, baseline: null, options: state ? [] : options, state, value: options.find(option => option.id === parentId)?.label || copy.habits.moveParent.toRoot, dirty: true, change: {}, lockedGeneral: null, show: () => setParentOpen(true), close: () => setParentOpen(false), select: setParentId, retry: async () => [], validate: () => null };
              return <NextIntlClientProvider locale={locale} messages={copy} timeZone="UTC"><EditorParentField parent={parent} disabled={false} guided={false} onRetryDetail={() => {}} /></NextIntlClientProvider>;
            }
            if (composition === 'calendarEvent') return <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC"><CalendarEvent label={label} /></NextIntlClientProvider>;
            if (composition === 'calendarCheck') return <CheckRow placement="column" textMode="personal" label={label} checked={false} labelExpanded={selected === 1} labelControls="calendar-name" onOpenLabel={() => { select(selected === 0 ? 1 : 0); document.getElementById('commits').textContent += 'toggle'; }} onChange={() => {}} />;
            if (composition === 'expandedStack') return <ListRow title={label} description={label} textMode="personal" personalExpanded onClick={() => {}} accessibilityLabel={label} />;
            if (composition === 'collapsedStack') return <ListRow title={label} description={label} textMode="personal" onClick={() => {}} accessibilityLabel={label} />;
            if (composition === 'plainStack') return <ListRow title={label} description={label} wrapTitle onClick={() => {}} accessibilityLabel={label} />;
            if (composition === 'support') return <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC"><SupportReplyEmail email={label} /></NextIntlClientProvider>;
            if (composition === 'habit') return <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC"><HabitRow habit={createMockHabit({ title: label })} selectMode selected hasChildren childProgress={{ done: 0, total: 2 }} meta={['0 of 2', { kind: 'overdue', label: 'Overdue' }]} /></NextIntlClientProvider>;
            if (composition === 'settingsMetadata') return <ListRow accessibilityLabel={label} title={label} textMode="personal" description="Details" trailing={<span>Value</span>} />;
            if (composition === 'settingsImage') return <ListRow title={label} textMode="personal" trailing={<span role="img" aria-label="Special value" />} />;
            if (composition === 'settingsRegion') return <ListRow title={label} textMode="personal" trailing={<span role="region" aria-label="Additional information"><span>{label}</span></span>} />;
            if (composition === 'settingsEvolvingRegion') return <><ListRow title={label} textMode="personal" trailing={<span role={selected ? 'region' : undefined} aria-label={selected ? 'Additional information' : undefined}><span>{label}</span></span>}/><button onClick={() => select(1)}>Show details</button></>;
            if (composition === 'settingsEvolvingLink') return <><ListRow title={label} textMode="personal" trailing={<a href={selected ? '/details' : undefined}>{label}</a>}/><button onClick={() => select(1)}>Show details</button></>;
            if (composition === 'settingsEvolvingEditor') return <><ListRow title={label} textMode="personal" trailing={<span contentEditable={selected ? true : undefined} suppressContentEditableWarning>{label}</span>}/><button onClick={() => select(1)}>Show details</button></>;
            if (composition === 'settingsGroupMetadata') return <ListRow accessibilityLabel={label} title={label} textMode="personal" description="Details" />;
            if (composition === 'disabledRadio') return <RadioRow label={label} textMode="personal" disabled />;
            if (composition === 'disabledList') return <ListRow title={label} textMode="personal" personalExpanded disabled />;
            if (composition === 'list') return <ListRow title={label} textMode="personal" />;
            if (composition === 'settings') return <ListRow title={label} textMode="personal" />;
            if (composition === 'settingsGroup') return <ListRow title={label} textMode="personal" />;
            if (composition === 'goalPicker') {
              const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
              client.setQueryData(goalKeys.lists(), [createMockGoal({ title: label })]);
              return <NextIntlClientProvider locale={language} messages={copy} timeZone="UTC"><QueryClientProvider client={client}><GoalLinkingField selectedGoalIds={[]} atGoalLimit={false} onToggleGoal={() => document.getElementById('commits').textContent += 'toggle'} /></QueryClientProvider></NextIntlClientProvider>;
            }
            if (composition === 'drill') {
              const drill = { drillStack: ['parent'], currentParentId: 'parent', currentParent: createMockHabit({ title: label }), drillChildren: [], hasUnfilteredChildren: false, canRevealCompletedChildren: false, completedCount: 0, drillLoading: false, drillError: '', drillBack: () => document.getElementById('commits').textContent += 'back', getDrillChildren: () => [] };
              return <NextIntlClientProvider locale={language} messages={copy} timeZone="UTC"><div className="relative mx-auto w-full max-w-[740px]"><HabitDrill drill={drill} t={(key) => copy.common[key.split('.').pop()] || key} renderHabitCard={() => null} onAddSubHabit={() => {}} /></div></NextIntlClientProvider>;
            }
            if (composition === 'pickerDetails') return <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC"><PickerRow name={label} selected disabled={false} onToggle={() => document.getElementById('commits').textContent += 'toggle'} value="3" /></NextIntlClientProvider>;
            if (composition === 'details') return <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC"><PersonalTextDetails>{label}</PersonalTextDetails></NextIntlClientProvider>;
            return <RadioGroup aria-label="Subjects" onCommit={() => document.getElementById('commits').textContent += 'commit'}>
              <RadioRow label={label} textMode="personal" selected={selected === 0} onSelect={() => select(0)} />
              <RadioRow label="Second" selected={selected === 1} onSelect={() => select(1)} />
            </RadioGroup>;
          }
          createRoot(document.getElementById('root')).render(<Subjects />);`,
        resolveDir: process.cwd(), loader: 'tsx',
      },
      bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic',
      plugins: [{ name: 'calendar-profile', setup(bundler) {
        bundler.onResolve({ filter: /^@sentry\/nextjs$/ }, () => ({ path: '@sentry/nextjs', namespace: 'editor-sentry' }))
        bundler.onLoad({ filter: /.*/, namespace: 'editor-sentry' }, () => ({ contents: "export * from '@sentry/browser';", loader: 'js', resolveDir: process.cwd() }))
        bundler.onLoad({ filter: /hooks\/use-time-format\.ts$/ }, () => ({ contents: "export function useTimeFormat() { return { displayTime: (time) => time }; }", loader: 'js' }))
        bundler.onLoad({ filter: /hooks\/use-profile\.ts$/ }, () => ({ contents: "export const useHasProAccess = () => true; export const useProfile = () => ({ profile: { hasProAccess: true, uses24HourClock: true, timeZone: 'UTC', weekStartDay: 1, language: 'en' } });", loader: 'js' }))
        bundler.onLoad({ filter: /hooks\/use-flag\.ts$/ }, () => ({ contents: "export const useFlag = () => false;", loader: 'js' }))
        bundler.onLoad({ filter: /hooks\/use-config\.ts$/ }, () => ({ contents: "import { DEFAULT_CONFIG } from '@orbit/shared/types/config'; export const useConfig = () => ({ config: DEFAULT_CONFIG });", loader: 'js', resolveDir: process.cwd() }))
        bundler.onLoad({ filter: /hooks\/use-reminder-permission\.ts$/ }, () => ({ contents: "export const useReminderPermission = () => ({ requestPermission: () => {}, toggleReminder: () => {}, showNotice: false });", loader: 'js' }))
        bundler.onLoad({ filter: /lib\/server-fetch\.ts$/ }, () => ({ contents: "export { readEditorParentFixture as serverAuthFetch } from './__tests__/support/editor-parent-owner'; export async function serverAuthMutate() { throw new Error('Unexpected geometry fixture write'); }", loader: 'js', resolveDir: process.cwd() }))
        bundler.onLoad({ filter: /lib\/api-fetch\.ts$/ }, () => ({ contents: "export { readEditorParentFixture as fetchJson } from './__tests__/support/editor-parent-owner'; export const translateApiFetchMessage = key => key; export const fetchWithUpgradeGuidance = (...args) => fetch(...args);", loader: 'js', resolveDir: process.cwd() }))
        bundler.onLoad({ filter: /next\/dist\/client\/components\/navigation\.js$/ }, () => ({ contents: "export const useRouter = () => ({ push: () => {} }); export const unstable_isUnrecognizedActionError = () => false;", loader: 'js' }))
      } }],
      define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
    })
    componentScript = result.outputFiles[0]!.text
  }, 30_000)
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  async function mount(label: string, mode: 'light' | 'dark' = 'light', composition = 'radio', locale: 'en' | 'pt-BR' = 'en') {
    const page = await browser.newPage({ viewport: { width: 320, height: 915 }, reducedMotion: 'reduce' })
    const variables = Object.entries(resolveWebThemeVariables('orange', mode)).map(([name, value]) => `${name}:${value}`).join(';')
    await page.setContent(`<!doctype html><html lang="en" class="${mode}"><head><title>Subjects</title><style>${stylesheet}\n:root{${variables}}</style></head><body><main><div id="root"></div><output id="commits"></output></main></body></html>`)
    await page.locator('#root').evaluate((root, text) => { (root as HTMLElement).dataset.label = text }, label)
    await page.locator('#root').evaluate((root, kind) => { (root as HTMLElement).dataset.composition = kind }, composition)
    await page.locator('#root').evaluate((root, language) => { (root as HTMLElement).dataset.locale = language }, locale)
    await page.addScriptTag({ content: componentScript })
    if (composition === 'goalPicker') await page.getByRole('button').click()
    if (['details', 'pickerDetails', 'goalPicker', 'drill'].includes(composition)) await page.locator('[data-personal-text]').first().waitFor({ timeout: 2_000 })
    else if (composition === 'editorParentOwner') await page.locator('form fieldset').first().waitFor({ timeout: 2_000 })
    else await page.getByRole(composition === 'radio' ? 'radio' : 'button', { name: label, exact: !['support', 'habit', 'calendarEvent'].includes(composition) && !composition.startsWith('editorParent') }).waitFor({ timeout: 2_000 })
    await page.evaluate(() => new Promise<void>((resolveFrame) => requestAnimationFrame(() => requestAnimationFrame(() => resolveFrame()))))
    return page
  }

  const wideCases = ['goalPicker', 'drill'].flatMap((composition) => (['en', 'pt-BR'] as const).flatMap((locale) =>
    ['sentence', 'token'].map((kind) => ({ composition, locale, kind }))))
  it.each(wideCases)('discloses only clipped $kind text in $composition after reflow in $locale', async ({ composition, locale, kind }) => {
    const label = kind === 'token' ? token : 'Read the books I chose to learn about all the places and people around the world before breakfast every morning'
    const copy = locale === 'en' ? (await import('@orbit/shared/i18n/en.json')).default : (await import('@orbit/shared/i18n/pt-BR.json')).default
    const page = await mount(label, 'light', composition, locale)
    try {
      await loadAppFonts(page)
      const disclosure = page.getByRole('button', { name: copy.common.showFullText.replace('{name}', label), exact: true })
      await expect.poll(() => disclosure.count()).toBe(1)
      await disclosure.click()
      const fullText = page.getByRole('dialog', { name: label, exact: true })
      expect(await fullText.locator('[data-personal-text-expanded]').last().textContent()).toBe(label)
      expect(await page.locator('#commits').textContent()).toBe('')
      await fullText.getByRole('button', { name: copy.common.close, exact: true }).click()
      await page.setViewportSize({ width: 1352, height: 915 })
      await expect.poll(() => disclosure.count()).toBe(kind === 'token' ? 1 : 0)
      const text = page.locator('[data-personal-text]').filter({ hasText: label }).first()
      const geometry = await text.evaluate((element) => ({
        height: element.clientHeight, scrollHeight: element.scrollHeight,
        width: element.clientWidth, scrollWidth: element.scrollWidth,
      }))
      expect(geometry.scrollHeight > geometry.height || geometry.scrollWidth > geometry.width, JSON.stringify(geometry)).toBe(kind === 'token')
      await page.setViewportSize({ width: 320, height: 915 })
      await expect.poll(() => disclosure.count()).toBe(1)
      expect(await page.locator('#commits').textContent()).toBe('')
    } finally { await page.close() }
  })

  it('renders fitting disclosure text without a button or chevron at phone width', async () => {
    const page = await mount('Read for 20 minutes', 'dark', 'details')
    try {
      expect(await page.getByRole('button').count()).toBe(0)
      expect(await page.locator('#root svg').count()).toBe(0)
      expect(await page.locator('[data-personal-text]').textContent()).toBe('Read for 20 minutes')
    } finally { await page.close() }
  })

  it.each([320, 412])('expands clamped text and removes its control after reflow at %s', async (width) => {
    const label = 'Read the books I chose to learn about all the places and people around the world before breakfast every morning'
    const page = await mount(label, 'light', 'details')
    try {
      await page.setViewportSize({ width, height: 915 })
      const control = page.getByRole('button', { name: label, exact: true })
      await control.waitFor()
      expect(await page.locator('#root svg').count()).toBe(1)
      await control.click()
      expect(await control.getAttribute('aria-expanded')).toBe('true')
      expect(await page.locator('[data-personal-text-expanded]').count()).toBe(1)
      expect(await page.locator('#root').evaluate((root) => root.scrollWidth <= root.clientWidth)).toBe(true)
      await page.setViewportSize({ width: 1600, height: 915 })
      await expect.poll(() => page.getByRole('button', { name: label, exact: true }).count()).toBe(0)
      expect(await page.locator('[data-personal-text-expanded]').count()).toBe(0)
      await page.setViewportSize({ width, height: 915 })
      await expect.poll(() => control.count()).toBe(1)
      expect(await control.getAttribute('aria-expanded')).toBe('false')
    } finally { await page.close() }
  })

  it.each(['Read', token])('gates the picker disclosure on its visible label overflow: %s', async (label) => {
    const page = await mount(label, 'dark', 'pickerDetails')
    try {
      const disclosure = page.getByRole('button', { name: `Show full text: ${label}`, exact: true })
      await expect.poll(() => disclosure.count()).toBe(label === 'Read' ? 0 : 1)
      expect(await page.locator('#commits').textContent()).toBe('')
      if (label !== 'Read') {
        await disclosure.click()
        await page.getByRole('dialog', { name: label, exact: true }).waitFor()
        expect(await page.locator('#commits').textContent()).toBe('')
      }
    } finally { await page.close() }
  })

  it.each([
    { width: 320, locale: 'pt-BR', mode: 'dark', size: 16 },
    { width: 320, locale: 'en', mode: 'light', size: 32 },
    { width: 412, locale: 'en', mode: 'dark', size: 16 },
    { width: 412, locale: 'pt-BR', mode: 'light', size: 32 },
    { width: 1280, locale: 'pt-BR', mode: 'light', size: 16 },
    { width: 1280, locale: 'en', mode: 'dark', size: 32 },
  ] as const)('keeps the complete editor parent field and Save/Cancel footer reachable at $width $locale $mode $size', async ({ width, locale, mode, size }) => {
    const label = 'A complete destination name with enough words to fill several lines'
    const page = await mount(label, mode, 'editorParentOwner', locale)
    try {
      const copy = locale === 'en' ? (await import('@orbit/shared/i18n/en.json')).default : (await import('@orbit/shared/i18n/pt-BR.json')).default
      await page.setViewportSize({ width, height: 640 })
      await page.addStyleTag({ content: `:root { font-size: ${size}px; }` })
      await loadAppFonts(page)
      const control = page.getByRole('button', { name: copy.habits.form.parentHabit, exact: false })
      await control.evaluate((element) => element.scrollIntoView({ block: 'center' }))
      await control.focus()
      await control.press('Enter')
      const picker = page.getByRole('dialog', { name: copy.habits.form.parentHabit, exact: true })
      await picker.waitFor()
      const last = picker.getByRole('radio').last()
      await last.focus()
      await last.press('Space')
      await picker.getByRole('button', { name: copy.common.close, exact: true }).click()
      await expect.poll(() => picker.count()).toBe(0)
      expect(await control.evaluate((element) => element === document.activeElement)).toBe(true)
      const fieldBounds = await control.boundingBox()
      expect(fieldBounds!.height).toBeGreaterThanOrEqual(48)
      expect(fieldBounds!.x).toBeGreaterThanOrEqual(0)
      expect(fieldBounds!.x + fieldBounds!.width).toBeLessThanOrEqual(width)
      expect(fieldBounds!.y).toBeGreaterThanOrEqual(0)
      const footer = page.locator('[data-slot="sheet-actions"]')
      const save = footer.getByRole('button', { name: copy.common.save, exact: true })
      const cancel = footer.getByRole('button', { name: copy.common.cancel, exact: true })
      for (const action of [cancel, save]) {
        await action.focus()
        const bounds = await action.boundingBox()
        expect(bounds!.x).toBeGreaterThanOrEqual(0)
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width)
        expect(bounds!.y).toBeGreaterThanOrEqual(0)
        expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(640)
      }
      const footerBounds = await footer.boundingBox()
      expect(fieldBounds!.y + fieldBounds!.height).toBeLessThanOrEqual(footerBounds!.y)
    } finally { await page.close() }
  })

  it.each([
    { width: 320, locale: 'pt-BR', mode: 'dark', size: 16 },
    { width: 320, locale: 'en', mode: 'light', size: 32 },
    { width: 412, locale: 'en', mode: 'dark', size: 16 },
    { width: 412, locale: 'pt-BR', mode: 'light', size: 32 },
    { width: 1280, locale: 'pt-BR', mode: 'light', size: 16 },
    { width: 1280, locale: 'en', mode: 'dark', size: 32 },
  ] as const)('contains the editor parent field and picker at $width $locale $mode $size', async ({ width, locale, mode, size }) => {
    const label = 'A complete destination name with enough words to fill several lines';
    const page = await mount(label, mode, 'editorParent', locale)
    try {
      await page.setViewportSize({ width, height: 640 })
      await page.addStyleTag({ content: `:root { font-size: ${size}px; } #root { max-width: 740px; margin-inline: auto; padding: 16px; }` })
      await loadAppFonts(page)
      const control = page.getByRole('button', { name: label, exact: false })
      const field = await control.boundingBox()
      expect(field!.height).toBeGreaterThanOrEqual(48)
      await control.focus()
      await control.press('Enter')
      const copy = locale === 'en' ? (await import('@orbit/shared/i18n/en.json')).default : (await import('@orbit/shared/i18n/pt-BR.json')).default
      const dialog = page.getByRole('dialog', { name: copy.habits.form.parentHabit, exact: true })
      await dialog.waitFor()
      const radios = dialog.getByRole('radio')
      expect(await radios.count()).toBe(11)
      expect(await dialog.locator('[data-slot="sheet-actions"]').count()).toBe(0)
      const dimensions = await radios.evaluateAll((rows) => rows.map((row) => ({ width: row.getBoundingClientRect().width, height: row.getBoundingClientRect().height, left: row.getBoundingClientRect().left, right: row.getBoundingClientRect().right })))
      for (const dimension of dimensions) {
        expect(dimension.height).toBeGreaterThanOrEqual(48)
        expect(dimension.left).toBeGreaterThanOrEqual(0)
        expect(dimension.right).toBeLessThanOrEqual(width)
      }
      const first = radios.nth(1)
      await first.focus()
      await first.press('End')
      await expect.poll(() => radios.last().evaluate((row) => row === document.activeElement)).toBe(true)
      await dialog.getByRole('button', { name: copy.common.close, exact: true }).click()
      await expect.poll(() => dialog.count()).toBe(0)
      expect(await control.evaluate((element) => element === document.activeElement)).toBe(true)
    } finally { await page.close() }
  })

  it.each(['expandedStack', 'plainStack', 'collapsedStack'])('uses readable leading for two-line $composition text at doubled text size', async (composition) => {
    const page = await mount('Pessoa com nome completo', 'light', composition)
    try {
      await page.setViewportSize({ width: 412, height: 915 })
      await page.addStyleTag({ content: ':root { font-size: 32px; }' })
      await loadAppFonts(page)
      for (const slot of ['list-row-title', 'list-row-description']) {
        const text = page.locator(`[data-slot="${slot}"][data-fit], [data-slot="${slot}"] > [data-fit]`)
        await expect.poll(() => text.evaluate((element) => {
          const style = getComputedStyle(element)
          return parseFloat(style.lineHeight) / parseFloat(style.fontSize)
        })).toBeGreaterThanOrEqual(1.4)
        const geometry = await text.evaluate((element) => ({ lines: element.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight), height: element.clientHeight, scrollHeight: element.scrollHeight }))
        expect(geometry.lines).toBeCloseTo(2, 1)
        expect(geometry.scrollHeight).toBeLessThanOrEqual(geometry.height)
      }
    } finally { await page.close() }
  })

  it.each(['expandedStack', 'plainStack'])('uses readable leading for three-line $composition text and compacts again when widened', async (composition) => {
    const label = 'Pessoa com um nome completo escrito no próprio perfil e uma descrição longa que continua em várias linhas'
    const page = await mount(label, 'light', composition)
    try {
      for (const slot of ['list-row-title', 'list-row-description']) {
        const text = page.locator(`[data-slot="${slot}"][data-fit], [data-slot="${slot}"] > [data-fit]`)
        await expect.poll(() => text.evaluate((element) => {
          const style = getComputedStyle(element)
          return parseFloat(style.lineHeight) / parseFloat(style.fontSize)
        })).toBeGreaterThanOrEqual(1.4)
        expect(await text.evaluate((element) => element.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight))).toBeGreaterThan(2)
      }
      await page.setViewportSize({ width: 2000, height: 915 })
      for (const slot of ['list-row-title', 'list-row-description']) {
        await expect.poll(() => page.locator(`[data-slot="${slot}"][data-fit], [data-slot="${slot}"] > [data-fit]`).evaluate((element) => {
          const style = getComputedStyle(element)
          return parseFloat(style.lineHeight) / parseFloat(style.fontSize)
        })).toBeCloseTo(composition === 'expandedStack' && slot === 'list-row-title' ? typeRoles.row.lineHeight : 1.25, 5)
      }
    } finally { await page.close() }
  })

  const cases = labels.flatMap((label) => (['light', 'dark'] as const).map((mode) => ({ label, mode })))
  it.each(cases)('keeps all four sides of the focused outline clear in $mode for $label', async ({ label, mode }) => {
    const page = await mount(label, mode)
    try {
      const overflowing = page.locator('[data-personal-text], [data-personal-text] > span')
      const handle = await overflowing.evaluateAll((elements) => elements.findIndex((element) => element.scrollWidth > element.clientWidth))
      const text = overflowing.nth(handle)
      await page.keyboard.press('Tab')
      await page.keyboard.press('Tab')
      expect(await text.evaluate((element) => document.activeElement === element)).toBe(true)
      await expect.poll(() => text.evaluate((element) => getComputedStyle(element).outlineWidth)).toBe('2px')
      const outline = await text.evaluate((element) => {
        const style = getComputedStyle(element)
        const bounds = element.getBoundingClientRect()
        const outset = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset)
        const clips: string[] = []
        for (let parent = element.parentElement; parent; parent = parent.parentElement) {
          const ancestorStyle = getComputedStyle(parent)
          const rectangle = parent.getBoundingClientRect()
          const left = rectangle.left + parent.clientLeft
          const top = rectangle.top + parent.clientTop
          const clipping = /^(auto|scroll|hidden|clip)$/u
          if (clipping.test(ancestorStyle.overflowX) && (bounds.left - outset < left - 1 || bounds.right + outset > left + parent.clientWidth + 1)) clips.push(`${parent.tagName}:x`)
          if (clipping.test(ancestorStyle.overflowY) && (bounds.top - outset < top - 1 || bounds.bottom + outset > top + parent.clientHeight + 1)) clips.push(`${parent.tagName}:y`)
          if (parent.getAttribute('role') === 'radiogroup') break
        }
        return { width: style.outlineWidth, offset: style.outlineOffset, style: style.outlineStyle, shadow: style.boxShadow, clips, visible: element.matches(':focus-visible'), color: style.outlineColor, primary: style.getPropertyValue('--primary') }
      })
      expect(outline.width, JSON.stringify(outline)).toBe('2px')
      expect(outline.offset).toBe('2px')
      expect(outline.style).toBe('solid')
      expect(outline.shadow).toBe('none')
      expect(outline.clips).toEqual([])
    } finally { await page.close() }
  })

  it.each(labels)('makes overflowing text keyboard reachable on its first frame for %s', async (label) => {
    const page = await mount(label)
    try {
      expect(await page.locator('#root').getAttribute('data-first-frame-overflow')).toBe('true')
      expect(await page.locator('#root').getAttribute('data-first-frame-tab-index')).toBe('0')
    } finally { await page.close() }
  })

  it.each(labels)('gives only the overflowing text a named tab stop and keeps radio navigation separate for %s', async (label) => {
    const page = await mount(label)
    try {
      const text = page.locator('[data-personal-text], [data-personal-text] > span')
      const overflowIndex = await text.evaluateAll((elements) => elements.findIndex((element) => element.scrollWidth > element.clientWidth))
      const overflowing = text.nth(overflowIndex)
      expect(await overflowing.getAttribute('tabindex')).toBe('0')
      expect(await overflowing.getAttribute('aria-label')).toBe(label)
      await page.keyboard.press('Tab')
      expect(await page.getByRole('radio', { name: label, exact: true }).evaluate((element) => document.activeElement === element)).toBe(true)
      await page.keyboard.press('Tab')
      expect(await overflowing.evaluate((element) => document.activeElement === element)).toBe(true)
      await page.keyboard.press('ArrowRight')
      await expect.poll(() => overflowing.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0)
      expect(await page.getByRole('radio', { name: label, exact: true }).getAttribute('aria-checked')).toBe('true')
      expect(await page.locator('#commits').textContent()).toBe('')
      await page.getByRole('radio', { name: label, exact: true }).focus()
      await page.keyboard.press('ArrowDown')
      await expect.poll(() => page.getByRole('radio', { name: 'Second', exact: true }).getAttribute('aria-checked')).toBe('true')
      expect(await page.getByRole('radio', { name: 'Second', exact: true }).evaluate((element) => document.activeElement === element)).toBe(true)
      expect(await page.locator('[data-personal-text] [tabindex="0"], [data-personal-text][tabindex="0"]').count()).toBe(0)
    } finally { await page.close() }
  })

  it.each(labels)('passes axe with all five WCAG tags for %s', async (label) => {
    const page = await mount(label)
    try {
      await page.addScriptTag({ content: axeScript })
      const violations = await page.evaluate(async () => {
        const results = await (window as typeof window & { axe: typeof axe }).axe.run(document.querySelector('main')!, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
        })
        return results.violations.map((violation) => ({ id: violation.id, targets: violation.nodes.map((node) => node.target) }))
      })
      expect(violations).toEqual([])
    } finally { await page.close() }
  })

  it.each(labels.flatMap((label) => ['list', 'details', 'settings', 'settingsGroup', 'calendarCheck', ...(label === token ? ['support', 'calendarEvent'] : [])].map((composition) => ({ label, composition }))))('keeps expanded $composition actions separate from scrolling for $label', async ({ label, composition }) => {
    const page = await mount(label, 'light', composition)
    try {
      await page.getByRole('button', { name: composition === 'calendarEvent' ? 'View details' : label, exact: composition !== 'support' }).click()
      const text = page.getByRole('region', { name: label, exact: true })
      await text.waitFor()
      expect(await text.getAttribute('tabindex')).toBe('0')
      expect(await text.evaluate((element) => element.closest('button, a, [role="radio"]'))).toBeNull()
      await page.addScriptTag({ content: axeScript })
      const violations = await page.evaluate(async () => {
        const results = await (window as typeof window & { axe: typeof axe }).axe.run(document.querySelector('main')!, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
        })
        return results.violations.map((violation) => violation.id)
      })
      expect(violations).toEqual([])
      await page.getByRole('button', { name: composition === 'calendarEvent' ? 'View details' : label, exact: composition !== 'support' }).focus()
      await page.keyboard.press('Enter')
      expect(await page.getByRole('region', { name: label, exact: true }).count()).toBe(0)
    } finally { await page.close() }
  })


  it.each(['calendarCheck', 'calendarEvent'].flatMap((composition) => ['Enter', 'Space'].map((key) => ({ composition, key }))))('keeps $composition scroll targets independent from $key activation', async ({ composition, key }) => {
    const label = `${'longaddress'.repeat(20)}@example.com`
    const page = await mount(label, 'light', composition)
    try {
      const disclosure = page.getByRole('button', { name: composition === 'calendarEvent' ? 'View details' : label, exact: true })
      const selection = page.locator('[aria-pressed]')
      await disclosure.click()
      const names = composition === 'calendarEvent' ? [label, `${label}.source`] : [label]
      for (const name of names) {
        const region = page.getByRole('region', { name, exact: true })
        await region.focus()
        await page.keyboard.press('ArrowRight')
        await expect.poll(() => region.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0)
        await page.keyboard.press(key)
        expect(await disclosure.getAttribute('aria-expanded')).toBe('true')
        if (composition === 'calendarEvent') expect(await selection.getAttribute('aria-pressed')).toBe('false')
        expect(await page.locator('#commits').textContent()).toBe(composition === 'calendarEvent' ? '' : 'toggle')
        expect(await region.evaluate((element) => element.closest('button, a, [role="checkbox"]'))).toBeNull()
      }
      const control = composition === 'calendarEvent' ? selection : disclosure
      const bounds = (await control.boundingBox())!
      if (composition === 'calendarCheck') {
        await page.mouse.click(bounds.x + 8, bounds.y - 8)
        expect(await control.getAttribute('aria-expanded')).toBe('true')
        expect(await page.locator('#commits').textContent()).toBe('toggle')
      }
      await page.mouse.click(bounds.x + 8, bounds.y + 8)
      expect(await control.getAttribute(composition === 'calendarEvent' ? 'aria-pressed' : 'aria-expanded')).toBe(composition === 'calendarEvent' ? 'true' : 'false')
      await control.focus()
      await page.keyboard.press(key)
      expect(await control.getAttribute(composition === 'calendarEvent' ? 'aria-pressed' : 'aria-expanded')).toBe(composition === 'calendarEvent' ? 'false' : 'true')
      expect(await page.locator('#commits').textContent()).toBe(composition === 'calendarEvent' ? 'toggletoggle' : 'toggletoggletoggle')
    } finally { await page.close() }
  })


  it.each(['settingsMetadata', 'settingsGroupMetadata', 'settingsImage', 'settingsRegion'])('preserves supporting content beside the split %s action', async (composition) => {
    const page = await mount('Fits', 'light', composition)
    try {
      const tree = await page.locator('#root').ariaSnapshot()
      expect(tree.split('Fits')).toHaveLength(2)
      for (const value of composition === 'settingsRegion' ? ['Additional information'] : composition === 'settingsImage' ? ['Special value'] : composition === 'settingsMetadata' ? ['Details', 'Value'] : ['Details']) {
        expect(tree.split(value)).toHaveLength(2)
      }
    } finally { await page.close() }
  })

  it('exposes a supporting region when its semantics change in place', async () => {
    const page = await mount('Fits', 'light', 'settingsEvolvingRegion')
    try {
      await page.getByRole('button', { name: 'Show details', exact: true }).click()
      await page.getByRole('region', { name: 'Additional information', exact: true }).waitFor({ timeout: 2_000 })
      expect((await page.locator('#root').ariaSnapshot()).split('Fits')).toHaveLength(2)
    } finally { await page.close() }
  })

  it.each(['settingsEvolvingLink', 'settingsEvolvingEditor'])('exposes supporting %s content when it becomes interactive in place', async (composition) => {
    const page = await mount('Fits', 'light', composition)
    try {
      await page.getByRole('button', { name: 'Show details', exact: true }).click()
      const content = composition === 'settingsEvolvingLink' ? page.getByRole('link', { name: 'Fits', exact: true }) : page.locator('[contenteditable="true"]:not([aria-hidden="true"])')
      await content.waitFor({ timeout: 2_000 })
      await content.focus()
      expect(await content.evaluate((element) => document.activeElement === element)).toBe(true)
      expect((await page.locator('#root').ariaSnapshot()).split('Fits')).toHaveLength(3)
    } finally { await page.close() }
  })

  it('keeps selected habit progress and state in the action name when its title overflows', async () => {
    const page = await mount(token, 'light', 'habit')
    try {
      const action = page.locator('[data-habit-row-body]')
      expect(await action.ariaSnapshot()).toContain('0 of 2')
      expect(await action.ariaSnapshot()).toContain('Overdue')
      const tree = await page.locator('[data-personal-text-action]').ariaSnapshot()
      expect(tree.split('0 of 2')).toHaveLength(2)
      expect(tree.split('Overdue')).toHaveLength(2)
      expect(await page.getByRole('region', { name: token, exact: true }).count()).toBe(1)
    } finally { await page.close() }
  })

  it.each(['radio', 'disabledRadio'])('keeps the split %s visual text out of the reading order', async (composition) => {
    const page = await mount('Fits', 'light', composition)
    try {
      const tree = await page.locator('#root').ariaSnapshot()
      expect(tree).not.toContain('- text:')
      expect(tree.split('Fits')).toHaveLength(composition === 'radio' ? 2 : 3)
    } finally { await page.close() }
  })

  it.each(['list', 'details', 'settings', 'settingsGroup', 'support'])('announces the split %s content once and preserves its expanded scroll region', async (composition) => {
    const page = await mount(token, 'light', composition)
    try {
      const collapsed = await page.locator('#root').ariaSnapshot()
      expect(collapsed.split(token)).toHaveLength(2)
      await page.getByRole('button').click()
      const region = page.getByRole('region', { name: token, exact: true })
      await region.waitFor()
      await region.focus()
      expect(await region.evaluate((element) => document.activeElement === element)).toBe(true)
      const expanded = await page.locator('#root').ariaSnapshot()
      expect(expanded.split(token)).toHaveLength(3)
      expect(expanded).not.toContain('- text:')
    } finally { await page.close() }
  })

  it('keeps disabled personal list content dimmed beside its disabled action', async () => {
    const page = await mount('Fits', 'light', 'disabledList')
    try {
      expect(await page.getByRole('button', { name: 'Fits' }).isDisabled()).toBe(true)
      expect(await page.locator('[data-personal-text-content]').evaluate((element) => getComputedStyle(element).opacity)).toBe('0.5')
    } finally { await page.close() }
  })

  it.each(['no-preference', 'reduce'] as const)('scales personal radio text and its action together with motion=%s', async (reducedMotion) => {
    const page = await mount('Fits')
    try {
      await page.emulateMedia({ reducedMotion })
      const radio = page.getByRole('radio', { name: 'Fits' })
      const text = page.locator('[data-personal-text]')
      const originalTextWidth = await text.evaluate((element) => element.getBoundingClientRect().width)
      const originalActionWidth = await radio.evaluate((element) => element.getBoundingClientRect().width)
      const point = await radio.evaluate((element) => { const bounds = element.getBoundingClientRect(); return { x: bounds.left + 5, y: bounds.top + 5 } })
      await page.mouse.move(point.x, point.y)
      await page.mouse.down()
      const scale = reducedMotion === 'reduce' ? 1 : 0.96
      await expect.poll(() => text.evaluate((element, width) => element.getBoundingClientRect().width / width, originalTextWidth)).toBeCloseTo(scale, 2)
      await expect.poll(() => radio.evaluate((element, width) => element.getBoundingClientRect().width / width, originalActionWidth)).toBeCloseTo(scale, 2)
      await page.mouse.up()
      await expect.poll(() => text.evaluate((element, width) => element.getBoundingClientRect().width / width, originalTextWidth)).toBeCloseTo(1, 2)
    } finally { await page.close() }
  })

  it.each(['Fits', 'Fits here'])('adds no text tab stop when expanded text fits: %s', async (label) => {
    const page = await mount(label)
    try {
      expect(await page.locator('[data-personal-text] [tabindex="0"], [data-personal-text][tabindex="0"]').count()).toBe(0)
      await page.keyboard.press('Tab')
      await page.keyboard.press('Tab')
      expect(await page.getByRole('radio').evaluateAll((elements) => elements.some((element) => element === document.activeElement))).toBe(false)
    } finally { await page.close() }
  })
})
