import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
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
      import en from '@orbit/shared/i18n/en.json';
      import pt from '@orbit/shared/i18n/pt-BR.json';
      import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
      import { referralKeys } from '@orbit/shared/query';
      import { PromptSheet } from './components/ui/prompt-sheet';
      import { MilestoneShareView } from './components/milestone-share/milestone-share-view';
      const { locale, sheet } = JSON.parse(document.getElementById('configuration').textContent);
      const messages = locale === 'en' ? en : pt;
      const copy = messages.onboarding.wizard;
      const t = createTranslator({ locale, messages });
      const value = { count: 365, level: 100 };
      window.promptTitles = ['onboarding.wizard.calendarTitle', 'onboarding.wizard.calendarQuestion', 'onboarding.wizard.importTitle', 'marketingConsent.prompt.title',
        'referral.prompt.streakTitle', 'referral.prompt.levelTitle', 'milestoneShare.title', 'reviewMoment.streakTitle', 'reviewMoment.levelTitle'].map((key) => t(key, value));
      const consent = messages.marketingConsent.prompt;
      const longestReward = [t('referral.reward.proDays', { proDays: 30 }), t('referral.reward.discount', { discountPercent: 20 }), t('referral.reward.neutral')].sort((a, b) => b.length - a.length)[0];
      const longest = (lines) => lines.sort((a, b) => b.length - a.length)[0];
      const reviewSentences = ['appStore', 'googlePlay'].flatMap((store) => ['reviewMoment.streakBody', 'reviewMoment.levelBody'].map((key) => t(key, { ...value, store })));
      const sheets = {
        calendar: { title: copy.calendarQuestion, sentence: copy.calendarDescription, primaryLabel: copy.calendarButton, secondaryLabel: messages.common.later },
        import: { title: copy.importTitle, sentence: copy.importDescription, primaryLabel: copy.importButton, secondaryLabel: copy.importNotNow },
        consent: { title: consent.title, sentence: consent.body, primaryLabel: consent.accept, secondaryLabel: consent.decline },
        referral: { orbitState: 'feliz', title: t('referral.prompt.levelTitle', value), sentence: longestReward, primaryLabel: t('referral.prompt.cta'), secondaryLabel: t('referral.prompt.later') },
        review: { orbitState: 'feliz', title: longest([t('reviewMoment.streakTitle', value), t('reviewMoment.levelTitle', value)]), sentence: longest(reviewSentences), primaryLabel: t('reviewMoment.cta'), secondaryLabel: t('reviewMoment.notNow') },
      };
      const queryClient = new QueryClient();
      queryClient.setQueryData(referralKeys.all, { code: 'ORBIT234' });
      navigator.canShare = () => true;
      navigator.share = async () => { throw new Error('share failed'); };
      const milestoneActions = ({ share }) => ({ primaryLabel: t('milestoneShare.share'), onPrimary: share, secondaryLabel: t('milestoneShare.download'), onSecondary: () => {}, tertiaryLabel: t('milestoneShare.later'), onTertiary: () => {} });
      const milestone = sheet === 'milestone' || sheet === 'achievement' || sheet === 'guided';
      createRoot(document.getElementById('root')).render(<QueryClientProvider client={queryClient}><NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
        {milestone
          ? <MilestoneShareView variant={sheet === 'achievement' ? { kind: 'achievement', achievementId: 'first_habit', iconKey: 'first_habit', rarity: 'Rare' } : { kind: 'streak', streak: 365 }} guided={sheet === 'guided'} celebrationInFlight={false} renderActions={milestoneActions} onClosed={() => {}} />
          : <PromptSheet {...sheets[sheet]} onPrimary={() => {}} onSecondary={() => {}} onClose={() => {}} />}
      </NextIntlClientProvider></QueryClientProvider>);`, encoding: 'utf8', maxBuffer: 30 * 1024 * 1024 })
  })
  afterAll(async () => { await closeChrome(launch) })

  async function openSheet({ sheet, width, height, locale }: { sheet: string; width: number; height: number; locale: string }) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
    const variables = Object.entries(resolveWebThemeVariables('purple', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
    await page.setContent(`<html class="dark" style="${variables}"><style>${stylesheet}</style><body><div id="root"></div><script id="configuration" type="application/json">${JSON.stringify({ locale, sheet })}</script></body></html>`)
    await loadAppFonts(page)
    await page.addScriptTag({ content: script })
    return page
  }

  const offerRows = [
    ...(['calendar', 'import', 'consent', 'referral', 'review'] as const).flatMap((sheet) => [[320, 568], [360, 640], [375, 667], [1280, 800]].map(([width, height]) => ({ sheet, width: width!, height: height! }))),
    ...[623, 624].map((height) => ({ sheet: 'referral' as const, width: 320, height })),
  ].flatMap((row) => (['en', 'pt-BR'] as const).map((locale) => ({ ...row, locale })))

  it.each(offerRows)('holds one centre line, the close control at the end edge, each title and button label on one line and no scroll in the $sheet sheet at $width by $height in $locale', async ({ sheet, width, height, locale }) => {
    const page = await openSheet({ sheet, width, height, locale })
    try {
      await page.locator('[data-prompt-sheet]').waitFor()
      const measured = await page.evaluate(() => {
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
          axis: centre(dialog),
          column: [...prompt.children, ...dialog.querySelectorAll('footer button')].map(centre),
          buttonLabels,
          closeInset: dialog.getBoundingClientRect().right - close.right,
          hidden: body.scrollHeight - body.clientHeight,
          toButtons: dialog.querySelector('footer button')!.getBoundingClientRect().top - prompt.getBoundingClientRect().bottom,
          wrapped: titlesThatWrap(),
        }
      })
      for (const centre of measured.column) expect(Math.abs(centre - measured.axis)).toBeLessThanOrEqual(1)
      expect(measured.column.length).toBeGreaterThanOrEqual(4)
      expect(measured.orbit).toBe(height < 624 ? 48 : 96)
      expect(Math.abs(measured.toButtons - (height < 624 ? 24 : 40))).toBeLessThanOrEqual(1)
      expect(measured.buttonLabels).toHaveLength(2)
      expect(measured.buttonLabels.filter((label) => label.lines !== 1 || label.cut)).toEqual([])
      expect(measured.closeInset).toBe(24)
      expect(measured.hidden).toBe(0)
      expect(measured.wrapped).toEqual([])
    } finally {
      await page.close()
    }
  })

  const milestoneRows = [
    ...(['milestone', 'achievement'] as const).flatMap((sheet) => ['sentence', 'share error'].flatMap((slot) => [[320, 568], [375, 667], [1280, 800]].map(([width, height]) => ({ sheet, slot, width: width!, height: height! })))),
    ...[[320, 600], [320, 700], [320, 701], [375, 600]].map(([width, height]) => ({ sheet: 'milestone' as const, slot: 'sentence', width: width!, height: height! })),
  ].flatMap((row) => (['en', 'pt-BR'] as const).map((locale) => ({ ...row, locale })))

  it.each(milestoneRows)('fits the card with no scroll, draws Orbit at 48 in the header row at 700 or less tall and at 96 above, on one centre line, clear of the close control and the title, in the $sheet sheet with the $slot at $width by $height in $locale', async ({ sheet, slot, width, height, locale }) => {
    const copy = (locale === 'en' ? en : ptBR).milestoneShare
    const failed = slot === 'share error'
    const page = await openSheet({ sheet, width, height, locale })
    try {
      await page.locator('[data-prompt-sheet]').waitFor()
      if (failed) {
        await page.locator('footer button').first().click()
        await page.locator('[data-prompt-sheet] [role="alert"]').waitFor()
      }
      await page.waitForFunction(() => {
        const preview = document.querySelector<HTMLElement>('[data-milestone-card-preview]')!
        const card = preview.querySelector('[data-testid="milestone-share-card"]')!
        const dialog = preview.closest<HTMLElement>('[role="dialog"]')!
        const scale = Number(preview.dataset.previewScale)
        const fillsSheet = dialog.offsetHeight >= Number.parseFloat(getComputedStyle(dialog).maxHeight) - 1.5
        const fillsColumn = scale >= Math.min(1, preview.clientWidth / 360) - 0.001
        return preview.style.height !== '' && Math.abs(card.getBoundingClientRect().width - 360 * scale) < 0.5 && (fillsSheet || fillsColumn)
      })
      const measured = await page.evaluate(() => {
        const prompt = document.querySelector('[data-prompt-sheet]')!
        const dialog = prompt.closest('[role="dialog"]')!
        const box = (element: Element) => element.getBoundingClientRect()
        const centre = (element: Element) => box(element).left + box(element).width / 2
        const orbits = [...dialog.querySelectorAll('svg[data-asset="orbit-mascot"]')].filter((svg) => box(svg).width >= 48)
        const orbit = orbits[0]!
        const heading = prompt.querySelector('span[aria-hidden]')!
        const sentence = heading.nextElementSibling!
        const close = dialog.querySelector('.orbit-sheet-close')!
        const overlaps = (a: DOMRect, b: DOMRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
        const buttons = [...dialog.querySelectorAll('footer button')]
        const body = prompt.closest('[data-slot="sheet-body"]')!
        const card = box(prompt.querySelector('[data-testid="milestone-share-card"]')!)
        return {
          hidden: body.scrollHeight - body.clientHeight,
          cardHeight: card.height,
          scale: Number(prompt.querySelector<HTMLElement>('[data-milestone-card-preview]')!.dataset.previewScale),
          sentence: sentence.textContent,
          proseBlocks: prompt.querySelectorAll('[data-fit="prose"]').length,
          alerts: [...dialog.querySelectorAll('[role="alert"]')].map((alert) => ({ inBody: body.contains(alert), text: alert.textContent })),
          cardOutside: Math.max(box(prompt).left - card.left, card.right - box(prompt).right),
          orbits: orbits.map((svg) => box(svg).width),
          inHeader: dialog.querySelector('header')!.contains(orbit),
          axis: centre(dialog),
          column: [orbit, heading, sentence, prompt.querySelector('[data-testid="milestone-share-card"]')!, ...buttons].map(centre),
          takesPress: (() => { const frame = box(orbit); const hit = document.elementFromPoint(frame.left + frame.width / 2, frame.top + frame.height / 2); return Boolean(hit && orbit.parentElement!.contains(hit)) })(),
          overlapsClose: overlaps(box(orbit), box(close)),
          overlapsTitle: overlaps(box(orbit), box(heading)),
          orbitBottom: box(orbit).bottom,
          titleTop: box(heading).top,
          headerBottom: box(dialog.querySelector('header')!).bottom,
          gaps: [box(sentence).top - box(heading).bottom, box(prompt.lastElementChild!).top - box(sentence).bottom],
          toButtons: (() => { dialog.querySelector('[data-slot="sheet-body"]')!.scrollTop = 1e6; return box(buttons[0]!).top - box(prompt.lastElementChild!).bottom })(),
          closeName: close.getAttribute('aria-label'),
          labels: buttons.map((button) => {
            const label = button.querySelector('[data-fit="label"]')!
            const range = document.createRange()
            range.selectNodeContents(label)
            return { text: label.textContent, lines: new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size, cut: label.scrollWidth > label.clientWidth }
          }),
        }
      })
      expect(measured.hidden).toBe(0)
      expect(measured.scale).toBeGreaterThan(0)
      expect(measured.cardOutside).toBeLessThanOrEqual(0.5)
      if (width === 320) expect(measured.cardHeight).toBeGreaterThanOrEqual(56)
      if (width === 375 && height === 667) expect(measured.cardHeight).toBeGreaterThanOrEqual(120)
      expect(measured.sentence).toBe(failed ? copy.shareError : copy.body)
      expect(measured.alerts).toEqual(failed ? [{ inBody: true, text: copy.shareError }] : [])
      expect(measured.proseBlocks).toBe(2)
      const short = height <= 700
      expect(measured.orbits).toEqual([short ? 48 : 96])
      expect(measured.inHeader).toBe(short)
      for (const centre of measured.column) expect(Math.abs(centre - measured.axis)).toBeLessThanOrEqual(1)
      expect(measured.column).toHaveLength(7)
      if (short) expect(measured.takesPress).toBe(false)
      expect(measured.overlapsClose).toBe(false)
      expect(measured.overlapsTitle).toBe(false)
      expect(measured.orbitBottom).toBeLessThanOrEqual(measured.titleTop)
      expect(measured.gaps.slice(0, 2)).toEqual(short ? [8, 8] : [12, 12])
      expect(Math.abs(measured.toButtons - (short ? 16 : 40))).toBeLessThanOrEqual(1)
      if (short) expect(Math.abs(measured.titleTop - measured.headerBottom)).toBeLessThanOrEqual(1)
      expect(measured.closeName).toBe((locale === 'en' ? en : ptBR).common.close)
      expect(measured.labels.map((label) => label.text)).toEqual([copy.share, copy.download, copy.later])
      expect(measured.labels.filter((label) => label.lines !== 1 || label.cut)).toEqual([])
    } finally {
      await page.close()
    }
  })

  it('keeps the width fit of the guided milestone dialog at 320 by 568', async () => {
    const page = await openSheet({ sheet: 'guided', width: 320, height: 568, locale: 'en' })
    try {
      await page.waitForFunction(() => Boolean(document.querySelector<HTMLElement>('[data-milestone-share-dialog] [data-milestone-card-preview]')?.style.height))
      const { scale, widthFit } = await page.evaluate(() => {
        const preview = document.querySelector<HTMLElement>('[data-milestone-card-preview]')!
        return { scale: Number(preview.dataset.previewScale), widthFit: Math.min(1, preview.clientWidth / 360) }
      })
      expect(scale).toBeCloseTo(widthFit, 3)
    } finally {
      await page.close()
    }
  })
})
