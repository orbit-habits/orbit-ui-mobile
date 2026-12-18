import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

describe('measured prompt sheet in Chromium', () => {
  let browser: Browser
  let launch: BrowserLaunch | undefined
  let stylesheet: string
  let script: string
  registerChromeLaunchHook(beforeAll, async (pending) => { launch = pending; browser = await pending })
  beforeAll(async () => {
    const source = resolve('app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
    script = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import { build } from 'esbuild';
      import { readFileSync } from 'node:fs';
      const result = await build({
        stdin: { contents: readFileSync(0, 'utf8'), resolveDir: process.cwd(), loader: 'tsx' },
        bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic',
        alias: { '@sentry/nextjs': '@sentry/browser' },
        define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
      });
      process.stdout.write(result.outputFiles[0].text);
    `], { input: `import React from 'react';
      import { createRoot } from 'react-dom/client';
      import { createTranslator, NextIntlClientProvider } from 'next-intl';
      import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
      import { referralKeys } from '@orbit/shared/query';
      import { MilestoneShareView } from './components/milestone-share/milestone-share-view';
      import en from '@orbit/shared/i18n/en.json';
      import pt from '@orbit/shared/i18n/pt-BR.json';
      import { PromptSheet } from './components/ui/prompt-sheet';
      const { locale, sheet } = JSON.parse(document.getElementById('configuration').textContent);
      const messages = locale === 'en' ? en : pt;
      const copy = messages.onboarding.wizard;
      const t = createTranslator({ locale, messages });
      const value = { count: 365, level: 100 };
      window.closeName = messages.common.close;
      window.milestoneError = t('milestoneShare.shareError');
      window.milestoneLabels = ['milestoneShare.share', 'milestoneShare.download', 'milestoneShare.later'].map((key) => t(key));
      window.promptTitles = ['onboarding.wizard.calendarTitle', 'onboarding.wizard.calendarQuestion', 'onboarding.wizard.importTitle', 'marketingConsent.prompt.title',
        'referral.prompt.streakTitle', 'referral.prompt.levelTitle', 'milestoneShare.title', 'reviewMoment.streakTitle', 'reviewMoment.levelTitle'].map((key) => t(key, value));
      const consent = messages.marketingConsent.prompt;
      const longestReward = [t('referral.reward.proDays', { proDays: 30 }), t('referral.reward.discount', { discountPercent: 20 }), t('referral.reward.neutral')].sort((a, b) => b.length - a.length)[0];
      const sheets = {
        calendar: { title: copy.calendarQuestion, sentence: copy.calendarDescription, primaryLabel: copy.calendarButton, secondaryLabel: messages.common.later },
        import: { title: copy.importTitle, sentence: copy.importDescription, primaryLabel: copy.importButton, secondaryLabel: copy.importNotNow },
        consent: { title: consent.title, sentence: consent.body, primaryLabel: consent.accept, secondaryLabel: consent.decline },
        referral: { orbitState: 'feliz', title: t('referral.prompt.levelTitle', value), sentence: longestReward, primaryLabel: t('referral.prompt.cta'), secondaryLabel: t('referral.prompt.later') },
      };
      navigator.share = async () => { if (sheet.endsWith('error')) throw new Error('share failed'); };
      navigator.canShare = () => true;
      const queryClient = new QueryClient();
      queryClient.setQueryData(referralKeys.all, { code: 'ORBIT234' });
      const milestoneActions = ({ share }) => ({ primaryLabel: t('milestoneShare.share'), onPrimary: share, secondaryLabel: t('milestoneShare.download'), onSecondary: () => {}, tertiaryLabel: t('milestoneShare.later'), onTertiary: () => {} });
      createRoot(document.getElementById('root')).render(<QueryClientProvider client={queryClient}><NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
        {sheet.startsWith('milestone') || sheet.startsWith('achievement') || sheet === 'guided'
          ? <MilestoneShareView variant={sheet.startsWith('achievement') ? { kind: 'achievement', achievementId: 'first_habit', iconKey: 'first_habit', rarity: 'Rare' } : { kind: 'streak', streak: 365 }} guided={sheet === 'guided'} celebrationInFlight={false} renderActions={milestoneActions} onClosed={() => {}} />
          : <PromptSheet {...sheets[sheet]} onPrimary={() => {}} onSecondary={() => {}} onClose={() => {}} />}
      </NextIntlClientProvider></QueryClientProvider>);`, encoding: 'utf8', maxBuffer: 30 * 1024 * 1024 })
  })
  afterAll(async () => { await closeChrome(launch) })

  const rows = (['calendar', 'import', 'consent', 'referral', 'milestone', 'milestone-error', 'achievement', 'achievement-error'] as const).flatMap((sheet) => [[320, 568], [375, 667], [1280, 800]].flatMap(([width, height]) => (['en', 'pt-BR'] as const).map((locale) => ({ sheet, width: width!, height: height!, locale }))))
  const isMilestone = ({ sheet }: (typeof rows)[number]) => sheet.startsWith('milestone') || sheet.startsWith('achievement')
  const measureRow = async ({ sheet, width, height, locale }: (typeof rows)[number]) => {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
    try {
      const variables = Object.entries(resolveWebThemeVariables('purple', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<html class="dark" style="${variables}"><style>${stylesheet}</style><body><div id="root"></div><script id="configuration" type="application/json">${JSON.stringify({ locale, sheet })}</script></body></html>`)
      await loadAppFonts(page)
      await page.addScriptTag({ content: script })
      await page.locator('[data-prompt-sheet]').waitFor()
      if (sheet.endsWith('-error')) {
        await page.locator('footer button').first().click()
        await page.locator('[data-prompt-sheet] [role="alert"]').waitFor()
        await page.waitForFunction(() => !document.querySelector('footer button[disabled]'))
      }
      await page.waitForFunction(() => {
        const preview = document.querySelector<HTMLElement>('[data-milestone-card-preview]')
        const card = preview?.querySelector('[data-testid="milestone-share-card"]')
        return !preview || (preview.style.height !== '' && Math.abs(card!.getBoundingClientRect().width - 360 * Number(preview.dataset.previewScale)) < 0.5)
      })
      return await page.evaluate(() => {
        const prompt = document.querySelector('[data-prompt-sheet]')!
        const dialog = prompt.closest('[role="dialog"]')!
        const centre = (element: Element) => { const box = element.getBoundingClientRect(); return box.left + box.width / 2 }
        const body = prompt.closest('[data-slot="sheet-body"]')!
        const titlesThatWrap = () => {
          const heading = prompt.querySelector('span[aria-hidden]')!
          return (window as unknown as { promptTitles: string[] }).promptTitles.filter((title) => {
            heading.textContent = title
            return heading.getBoundingClientRect().height > 37
          })
        }
        const close = dialog.querySelector('.orbit-sheet-close')!.getBoundingClientRect()
        const buttonLabels = [...dialog.querySelectorAll('footer button')].map((button) => {
          const label = button.querySelector('[data-fit="label"]')!
          const range = document.createRange()
          range.selectNodeContents(label)
          const frame = button.getBoundingClientRect()
          const box = label.getBoundingClientRect()
          return {
            text: label.textContent,
            lines: new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size,
            cut: label.scrollWidth > label.clientWidth || box.left < frame.left || box.right > frame.right,
          }
        })
        return {
          orbit: prompt.querySelector('svg')!.getBoundingClientRect().width,
          orbitState: prompt.getAttribute('data-orbit-state'),
          cardOverflow: [...prompt.querySelectorAll('[data-testid="milestone-share-card"]')].map((card) => card.getBoundingClientRect().width - prompt.getBoundingClientRect().width),
          axis: centre(dialog),
          column: [...prompt.children, ...prompt.querySelectorAll('[data-testid="milestone-share-card"]'), ...dialog.querySelectorAll('footer button')].map(centre),
          buttonLabels,
          expectedClose: (window as unknown as { closeName: string }).closeName,
          expectedError: (window as unknown as { milestoneError: string }).milestoneError,
          expectedLabels: (window as unknown as { milestoneLabels: string[] }).milestoneLabels,
          alerts: [...dialog.querySelectorAll('[role="alert"]')].map((alert) => ({ inBody: prompt.contains(alert), text: alert.textContent })),
          sentences: prompt.querySelectorAll('span[data-fit="prose"]').length,
          scale: document.querySelector<HTMLElement>('[data-milestone-card-preview]')?.dataset.previewScale,
          closeName: dialog.querySelector('.orbit-sheet-close')!.getAttribute('aria-label'),
          closeInset: dialog.getBoundingClientRect().right - close.right,
          hidden: body.scrollHeight - body.clientHeight,
          wrapped: titlesThatWrap(),
        }
      })
    } finally {
      await page.close()
    }
  }
  type Measured = Awaited<ReturnType<typeof measureRow>>
  const expectLayout = (row: (typeof rows)[number], measured: Measured) => {
    for (const centre of measured.column) expect(Math.abs(centre - measured.axis)).toBeLessThanOrEqual(1)
    expect(measured.column.length).toBeGreaterThanOrEqual(4)
    expect(measured.orbit).toBe(row.height < 600 ? 48 : 96)
    expect(measured.orbitState).toBe(row.sheet === 'referral' || isMilestone(row) ? 'feliz' : 'parado')
    expect(measured.cardOverflow).toHaveLength(isMilestone(row) ? 1 : 0)
    for (const overflow of measured.cardOverflow) expect(overflow).toBeLessThanOrEqual(0.5)
    expect(measured.buttonLabels).toHaveLength(isMilestone(row) ? 3 : 2)
    expect(measured.buttonLabels.filter((label) => label.lines !== 1 || label.cut)).toEqual([])
    expect(measured.closeInset).toBe(24)
    expect(measured.closeName).toBe(measured.expectedClose)
    if (isMilestone(row)) expect(measured.buttonLabels.map((label) => label.text)).toEqual(measured.expectedLabels)
    expect(measured.wrapped).toEqual([])
    if (isMilestone(row)) {
      const failed = row.sheet.endsWith('-error')
      expect(measured.alerts).toEqual(failed ? [{ inBody: true, text: measured.expectedError }] : [])
      expect(measured.sentences).toBe(2)
    }
  }
  const expectFit = (row: (typeof rows)[number], measured: Measured) => {
    expect(measured.hidden).toBe(0)
    if (isMilestone(row)) expect(Number(measured.scale)).toBeGreaterThan(0)
  }

  it('keeps the width fit of the guided milestone dialog at 320 by 568', async () => {
    const page = await browser.newPage({ viewport: { width: 320, height: 568 }, reducedMotion: 'reduce' })
    try {
      const variables = Object.entries(resolveWebThemeVariables('purple', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<html class="dark" style="${variables}"><style>${stylesheet}</style><body><div id="root"></div><script id="configuration" type="application/json">${JSON.stringify({ locale: 'en', sheet: 'guided' })}</script></body></html>`)
      await loadAppFonts(page)
      await page.addScriptTag({ content: script })
      await page.locator('[data-milestone-share-dialog]').waitFor()
      await page.waitForFunction(() => document.querySelector<HTMLElement>('[data-milestone-card-preview]')?.style.height !== '')
      const { scale, widthFit } = await page.evaluate(() => {
        const preview = document.querySelector<HTMLElement>('[data-milestone-card-preview]')!
        return { scale: Number(preview.dataset.previewScale), widthFit: Math.min(1, preview.clientWidth / 360) }
      })
      expect(scale).toBeCloseTo(widthFit, 3)
    } finally {
      await page.close()
    }
  })

  it.each(rows)('holds one centre line, the close control at the end edge, each title and button label on one line, the card inside its column, the close control named and no scroll in the $sheet sheet at $width in $locale', async (row) => {
    const measured = await measureRow(row)
    expectLayout(row, measured)
    expectFit(row, measured)
  })
})
