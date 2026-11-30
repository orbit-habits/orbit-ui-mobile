import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import React, { useState } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createTranslator } from 'next-intl'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import type { ChecklistItem } from '@orbit/shared/types/habit'
import { HabitChecklist } from '@/components/habits/habit-checklist'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('next-intl', async (importActual) => ({
  ...(await importActual<typeof import('next-intl')>()),
  useTranslations: () => createTranslator({ locale: 'pt-BR', messages: ptBR }),
}))

const NAME = 'Hábito número 12'
const form = ptBR.habits.form

describe('HabitChecklist edit row at 320 px', () => {
  let launch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (started) => { launch = started; browser = await started })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterAll(async () => { await closeChrome(launch) }, 30_000)

  it.each([{ flow: false, inset: 40 }, { flow: true, inset: 16 }])('shows 12 characters of the item name with flow=$flow', async ({ flow, inset }) => {
    const page = await browser.newPage({ viewport: { width: 320, height: 915 }, reducedMotion: 'reduce' })
    try {
      const mounted = render(<HabitChecklist editable flow={flow} items={[{ text: NAME, isChecked: false }]} onItemsChange={vi.fn()} />)
      const markup = mounted.container.innerHTML
      mounted.unmount()
      const variables = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}: ${value};`).join(' ')
      await page.setContent(`<!doctype html><style>${stylesheet} :root { ${variables} } body { margin: 0; padding: 0 ${inset}px; }</style><main>${markup}</main>`)
      await loadAppFonts(page)
      const field = await page.getByRole('textbox', { name: form.checklistItemLabel.replace('{n}', '1'), exact: true }).evaluate((element, name) => {
        const style = getComputedStyle(element)
        const context = document.createElement('canvas').getContext('2d')!
        context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
        const width = element.getBoundingClientRect().width
        return { width, inner: width - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight), twelve: context.measureText(name.slice(0, 12)).width }
      }, NAME)
      expect(field.width).toBeGreaterThanOrEqual(110)
      expect(field.inner).toBeGreaterThanOrEqual(field.twelve)
      expect(await page.getByRole('button', { name: ptBR.habits.actions.more, exact: true }).isVisible()).toBe(true)
      expect(await page.getByRole('button', { name: form.duplicateChecklistItem, exact: true }).isVisible()).toBe(false)
    } finally { await page.close() }
  })

  it('keeps move up, move down, duplicate and remove reachable by pointer and keyboard in the row menu', async () => {
    const user = userEvent.setup()
    let current: ChecklistItem[] = [{ text: 'Primeiro passo', isChecked: false }, { text: NAME, isChecked: false }]
    function Harness() {
      const [items, setItems] = useState(current)
      current = items
      return <HabitChecklist editable items={items} onItemsChange={setItems} />
    }
    render(<Harness />)
    const triggers = () => screen.getAllByRole('button', { name: ptBR.habits.actions.more })
    const texts = () => current.map((item) => item.text)
    await user.click(triggers()[1]!)
    await act(async () => { await vi.dynamicImportSettled() })
    expect(await screen.findByRole('menuitem', { name: form.moveChecklistItemDown })).toBeDisabled()
    await user.click(screen.getByRole('menuitem', { name: form.moveChecklistItemUp }))
    await waitFor(() => expect(texts()).toEqual([NAME, 'Primeiro passo']))
    triggers()[0]!.focus()
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('menuitem', { name: form.moveChecklistItemUp })).toBeDisabled()
    screen.getByRole('menuitem', { name: form.moveChecklistItemDown }).focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(texts()).toEqual(['Primeiro passo', NAME]))
    await user.click(triggers()[1]!)
    await user.click(await screen.findByRole('menuitem', { name: form.duplicateChecklistItem }))
    await waitFor(() => expect(texts()).toEqual(['Primeiro passo', NAME, NAME]))
    await user.click(triggers()[2]!)
    await user.click(await screen.findByRole('menuitem', { name: form.removeChecklistItem }))
    await waitFor(() => expect(texts()).toEqual(['Primeiro passo', NAME]))
  })
})
