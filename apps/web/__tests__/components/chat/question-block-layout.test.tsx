import { afterAll, afterEach, beforeAll, expect, it } from 'vitest'
import { appStyleSource } from '@/__tests__/support/app-style-source'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import type { Page } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { questionBlockFixture } from '@orbit/shared/test-support/chat-fixtures'
import { QuestionBlock } from '@/components/chat/question-block'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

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

interface OptionBounds { left: number; right: number; top: number; bottom: number; width: number; height: number }

function expectScaleGeometry(rows: OptionBounds[]) {
  expect(rows).toHaveLength(5)
  expect(new Set(rows.map(row => row.top)).size, 'all five scale targets share one row').toBe(1)
  for (const [index, row] of rows.entries()) {
    expect(row.width).toBeGreaterThanOrEqual(44)
    expect(row.height).toBeGreaterThanOrEqual(44)
    expect(row.bottom).toBeCloseTo(rows[0]!.bottom, 1)
    if (index > 0) expect(row.left, 'neighbouring scale targets do not overlap').toBeGreaterThanOrEqual(rows[index - 1]!.right)
  }
}

function expectRowClearance(rows: OptionBounds[]) {
  for (const [index, row] of rows.entries()) {
    expect(row.height).toBeGreaterThanOrEqual(44)
    for (const neighbour of rows.slice(index + 1)) {
      const horizontal = Math.max(0, neighbour.left - row.right, row.left - neighbour.right)
      const vertical = Math.max(0, neighbour.top - row.bottom, row.top - neighbour.bottom)
      expect(Math.hypot(horizontal, vertical)).toBeGreaterThanOrEqual(0)
      expect(neighbour.top >= row.bottom - 1 || neighbour.left >= row.right - 1 || row.top >= neighbour.bottom - 1 || row.left >= neighbour.right - 1, 'targets do not overlap').toBe(true)
    }
  }
}

function expectGroups(groups: { isScale: boolean; rows: OptionBounds[] }[], hasScale: boolean) {
  for (const { isScale, rows } of groups) {
    if (isScale) expectScaleGeometry(rows)
    else expectRowClearance(rows)
  }
  if (hasScale) expect(groups.filter(group => group.isScale)).toHaveLength(1)
}

function expectTexts(texts: { label: string | null; left: number; right: number; height: number; contentHeight: number; clamp: string }[], width: number) {
  for (const text of texts) {
    expect(text.left, text.label ?? '').toBeGreaterThanOrEqual(0)
    expect(text.right, text.label ?? '').toBeLessThanOrEqual(width + 1)
    expect(text.contentHeight, text.label ?? '').toBeLessThanOrEqual(text.height + 1)
    expect(text.clamp).toBe('none')
  }
}

async function expectScaleInteraction(page: Page) {
  const target = page.getByRole('radio', { name: '3', exact: true })
  await target.hover()
  expect(await target.evaluate(element => getComputedStyle(element).color), 'hover reads as the foreground').toBe(await target.evaluate(element => { const probe = document.createElement('i'); probe.style.color = 'var(--fg-1)'; element.parentElement!.append(probe); const color = getComputedStyle(probe).color; probe.remove(); return color }))
  await page.mouse.move(0, 0)
  await page.keyboard.press('Tab')
  await target.focus()
  const focus = await target.evaluate(element => { const style = getComputedStyle(element); return { outline: style.outlineStyle, width: style.outlineWidth } })
  expect(focus).toEqual({ outline: 'solid', width: '2px' })
  const selected = await page.getByRole('radio', { name: '2', exact: true }).evaluate(element => ({ checked: element.getAttribute('aria-checked'), mark: getComputedStyle(element, '::before').content }))
  expect(selected.checked).toBe('true')
  expect(selected.mark, 'the chosen number has its dot').not.toBe('none')
}

it.each([320, 360, 384, 412, 600, 1024, 1352].flatMap(width => ['en', 'pt-BR'].flatMap(locale => [1, 2].flatMap(scale => (['dark', 'light'] as const).map(mode => ({ width, locale, scale, mode }))))))(
  'fits question controls at $width and text scale $scale in $locale and $mode', async ({ width, locale, scale, mode }) => {
    const label = locale === 'en' ? 'A longer answer about making time for a routine after work and other responsibilities' : 'Uma resposta mais longa sobre encontrar tempo para uma rotina depois do trabalho e de outros compromissos'
    const block = { ...questionBlockFixture, questions: questionBlockFixture.questions.map(question => question.type === 'singleChoice' || question.type === 'multipleChoice' ? { ...question, options: question.options.map(option => ({ ...option, label: `${option.label}: ${label}` })) } : question) }
    const messages = locale === 'en' ? en : pt
    const { container } = render(<NextIntlClientProvider locale={locale} messages={messages}><div style={{ padding: 16 }}><QuestionBlock block={block} /></div></NextIntlClientProvider>)
    const steps: string[] = []
    const scaleStep = block.questions.findIndex(question => question.type === 'scale')
    for (const [index] of block.questions.entries()) {
      if (index === scaleStep) fireEvent.click([...container.querySelectorAll('[role="radio"]')].find(radio => radio.textContent === '2')!)
      steps.push(container.innerHTML)
      if (index < block.questions.length - 1) fireEvent.click([...container.querySelectorAll('button')].find(button => button.textContent === messages.chat.question.next)!)
    }
    expect(steps).toHaveLength(block.questions.length)
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      const variables = Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value}`).join(';')
      for (const [index, html] of steps.entries()) {
        await page.setContent(`<style>${stylesheet} *, *::before, *::after { transition: none !important }</style><div class="${mode}" style="${variables}">${html}</div>`)
        await loadAppFonts(page)
        await page.evaluate(scale => {
          const texts = [...document.querySelectorAll<HTMLElement>('[data-answer-block] *')].filter(element => [...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()))
          for (const element of texts) {
            const computed = getComputedStyle(element)
            element.style.fontSize = `${parseFloat(computed.fontSize) * scale}px`
            element.style.lineHeight = `${parseFloat(computed.lineHeight) * scale}px`
          }
        }, scale)
        const measured = await page.evaluate(() => {
          const texts = [...document.querySelectorAll<HTMLElement>('[data-answer-block] *')].filter(element => [...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()))
          const box = (element: Element) => { const { left, right, top, bottom, width, height } = element.getBoundingClientRect(); return { left, right, top, bottom, width, height } }
          return { width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth,
            groups: [...document.querySelectorAll('[role="radiogroup"], fieldset[aria-label]')].map(group => ({ isScale: group.querySelectorAll('[role="radio"]').length === 5 && group.closest('fieldset.k-line, .k-line') !== null || group.classList.contains('k-line'), rows: [...group.querySelectorAll('[role="radio"], [role="checkbox"]')].map(box) })).filter(group => group.rows.length > 0),
            texts: texts.map(element => { const bounds = element.getBoundingClientRect(); const range = document.createRange(); range.selectNodeContents(element); const content = range.getBoundingClientRect(); return { label: element.textContent, left: content.left, right: content.right, height: bounds.height, contentHeight: content.height, clamp: getComputedStyle(element).webkitLineClamp } }),
          }
        })
        expect(measured.scroll, `question ${index}`).toBeLessThanOrEqual(measured.width)
        expectGroups(measured.groups, index === scaleStep)
        expectTexts(measured.texts, width)
        if (index === scaleStep) await expectScaleInteraction(page)
      }
    } finally { await page.close() }
  },
)
