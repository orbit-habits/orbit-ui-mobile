import { pressRadioKey } from '@/__tests__/support/radio-key'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { contrastOnSurface } from '@orbit/shared/__tests__/contrast'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { useState } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { RadioGroup } from '@/components/ui/radio-group'
import { RadioRow } from '@/components/ui/select-check'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { createSmokeHabit } from '@/e2e/support/smoke-adapters'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'

function RadioRows({ onChange }: Readonly<{ onChange: (value: string) => void }>) {
  const [value, setValue] = useState('first')
  const select = (nextValue: string) => {
    setValue(nextValue)
    onChange(nextValue)
  }

  return (
    <RadioGroup aria-label="Cadence">
      <RadioRow label="First" selected={value === 'first'} onSelect={() => select('first')} />
      <RadioRow label="Second" selected={value === 'second'} onSelect={() => select('second')} />
      <RadioRow label="Third" selected={value === 'third'} onSelect={() => select('third')} />
      <RadioRow label="Last" selected={value === 'last'} onSelect={() => select('last')} />
    </RadioGroup>
  )
}

function CommitRows({
  onChange,
  onCommit,
}: Readonly<{ onChange: (value: string) => void; onCommit: () => void }>) {
  const [value, setValue] = useState('first')
  const select = (nextValue: string) => {
    setValue(nextValue)
    onChange(nextValue)
  }

  return (
    <RadioGroup aria-label="Cadence" onCommit={onCommit}>
      <RadioRow label="First" selected={value === 'first'} onSelect={() => select('first')} />
      <RadioRow label="Second" selected={value === 'second'} onSelect={() => select('second')} />
    </RadioGroup>
  )
}

describe('select-check RadioRow group', () => {
  it('focuses the enabled radio once per validation request', () => {
    const onChange = vi.fn()
    const rows = (selected: boolean) => <>
      <RadioGroup aria-label="Type" focusRequest={1}>
        <RadioRow label="Task" disabled reason="Locked" />
        <RadioRow label="Habit" selected={selected} onSelect={onChange} />
      </RadioGroup>
      <button>Outside</button>
    </>
    const view = render(rows(true))
    expect(screen.getByRole('radio', { name: 'Habit' })).toHaveFocus()
    screen.getByRole('button', { name: 'Outside' }).focus()
    view.rerender(rows(false))
    expect(screen.getByRole('button', { name: 'Outside' })).toHaveFocus()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('scrolls expanded personal text without changing or committing the selection', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const onCommit = vi.fn()
    const label = `${'longaddress'.repeat(12)}@example.com`
    render(<RadioGroup aria-label="Subjects" onCommit={onCommit}>
      <RadioRow label={label} textMode="personal" selected onSelect={() => onChange('first')} />
      <RadioRow label="Second" onSelect={() => onChange('second')} />
    </RadioGroup>)
    const selected = screen.getByRole('radio', { name: label })
    const text = selected.parentElement!.querySelector<HTMLElement>('[data-personal-text]')!

    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']) fireEvent.keyDown(text, { key })
    await new Promise<void>((resolveFocus) => setTimeout(resolveFocus, 0))

    expect(onChange).not.toHaveBeenCalled()
    expect(onCommit).not.toHaveBeenCalled()
    expect(selected).toHaveAttribute('aria-checked', 'true')
    const navigation = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })
    fireEvent(text, navigation)
    expect(navigation.defaultPrevented).toBe(false)

    selected.focus()
    expect(selected).toHaveFocus()
    await user.keyboard('{ArrowRight}')
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Second' })).toHaveFocus())
    await waitFor(() => expect(onChange).toHaveBeenCalled())
    expect(onChange).toHaveBeenCalledExactlyOnceWith('second')
  })

  it.each([false, true])('lets disclosure dismissal and tab keys reach the owner when disabled=%s', (disabled) => {
    const label = `${'longaddress'.repeat(12)}@example.com`
    const onKeyDown = vi.fn()
    render(disabled
      ? <RadioRow label={label} textMode="personal" selected disabled reason="Sending" />
      : <RadioGroup aria-label="Subjects"><RadioRow label={label} textMode="personal" selected onSelect={vi.fn()} /></RadioGroup>)
    if (disabled) fireEvent.click(screen.getByRole('button', { name: label }))
    const text = screen.getByRole('radio').parentElement!.querySelector<HTMLElement>('[data-personal-text]')!
    document.addEventListener('keydown', onKeyDown)
    try {
      fireEvent.keyDown(text, { key: 'Escape' })
      fireEvent.keyDown(text, { key: 'Tab' })
      expect(onKeyDown.mock.calls.map(([event]) => event.key)).toEqual(['Escape', 'Tab'])
    } finally {
      document.removeEventListener('keydown', onKeyDown)
    }
  })

  it.each([false, true])('announces personal text and supporting metadata when disabled=%s', (disabled) => {
    const label = 'A title written by a person'
    render(disabled
      ? <RadioRow label={label} textMode="personal" description="Details" meta="3" tag="Current" disabled reason="Sending" />
      : <RadioRow label={label} textMode="personal" description="Details" meta="3" tag="Current" onSelect={vi.fn()} />)

    expect(screen.getByRole('radio')).toHaveAccessibleName(disabled
      ? `${label}, Details, 3, Current, Sending`
      : `${label}, Details, 3, Current`)
  })

  it.each([false, true])('keeps group-disabled reasons at the group when personal=%s', (personal) => {
    const label = 'A title written by a person'
    const { container } = render(<RadioRow label={label} textMode={personal ? 'personal' : undefined}
      meta="3" tag="Current" disabled reasonScope="group" />)
    expect(screen.getByRole('radio')).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('radio').tabIndex).toBe(-1)
    expect(screen.queryAllByRole('button')).toHaveLength(personal ? 1 : 0)
    expect(container.querySelectorAll('[data-slot="list-row-title"]')).toHaveLength(1)
    expect(screen.getByText('3')).toBeInTheDocument()
    expect(screen.getByText('Current')).toBeInTheDocument()
  })

  it('uses the selected row tint and the empty track ring', () => {
    render(<RadioRows onChange={vi.fn()} />)
    const selected = screen.getByRole('radio', { name: 'First' })
    const unselected = screen.getByRole('radio', { name: 'Second' })

    expect(selected).toHaveClass('bg-[rgba(var(--primary-rgb),0.10)]')
    expect(selected).toHaveClass('enabled:hover:bg-[var(--bg-hover)]')
    expect(selected).toHaveAttribute('aria-checked', 'true')
    expect(unselected.querySelector('[aria-hidden="true"]')).toHaveStyle({ boxShadow: 'inset 0 0 0 2px var(--radio-row-track,var(--track-empty))' })
  })

  it('keeps one tab stop, wraps, and follows selection with focus', async () => {
    const onChange = vi.fn()
    render(<RadioRows onChange={onChange} />)
    const first = screen.getByRole('radio', { name: 'First' })
    const second = screen.getByRole('radio', { name: 'Second' })
    const third = screen.getByRole('radio', { name: 'Third' })
    const last = screen.getByRole('radio', { name: 'Last' })

    expect([first, second, third, last].map((option) => option.tabIndex)).toEqual([0, -1, -1, -1])
    first.focus()
    await pressRadioKey(first, 'ArrowDown')
    expect(onChange).toHaveBeenLastCalledWith('second')
    expect(second).toHaveFocus()

    await pressRadioKey(second, 'End')
    expect(onChange).toHaveBeenLastCalledWith('last')
    expect(last).toHaveFocus()
    await pressRadioKey(last, 'ArrowRight')
    expect(onChange).toHaveBeenLastCalledWith('first')
    expect(first).toHaveFocus()
    await pressRadioKey(first, 'ArrowUp')
    expect(onChange).toHaveBeenLastCalledWith('last')
    expect(last).toHaveFocus()

    onChange.mockClear()
    await pressRadioKey(last, 'End')
    expect(onChange).not.toHaveBeenCalled()
    expect(last).toHaveFocus()
  })

  it('keeps pointer selection unchanged', () => {
    const onChange = vi.fn()
    render(<RadioRows onChange={onChange} />)
    fireEvent.click(screen.getByRole('radio', { name: 'Third' }))
    expect(onChange).toHaveBeenCalledExactlyOnceWith('third')
  })

  it('changes the value on an arrow key without committing the group', async () => {
    const onChange = vi.fn()
    const onCommit = vi.fn()
    render(<CommitRows onChange={onChange} onCommit={onCommit} />)
    const first = screen.getByRole('radio', { name: 'First' })

    first.focus()
    await pressRadioKey(first, 'ArrowDown')

    expect(onChange).toHaveBeenCalledExactlyOnceWith('second')
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('commits without selecting again when a press lands on the focused row', async () => {
    const onChange = vi.fn()
    const onCommit = vi.fn()
    render(<CommitRows onChange={onChange} onCommit={onCommit} />)
    const first = screen.getByRole('radio', { name: 'First' })

    first.focus()
    await pressRadioKey(first, 'ArrowDown')
    fireEvent.click(screen.getByRole('radio', { name: 'Second' }))

    expect(onChange).toHaveBeenCalledExactlyOnceWith('second')
    expect(onCommit).toHaveBeenCalledOnce()
  })

  it('commits the group on Enter, Space and a pointer press alike', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const onCommit = vi.fn()
    render(<CommitRows onChange={onChange} onCommit={onCommit} />)
    const first = screen.getByRole('radio', { name: 'First' })

    first.focus()
    await user.keyboard('{Enter}')
    expect(onCommit).toHaveBeenCalledOnce()

    await user.keyboard(' ')
    expect(onCommit).toHaveBeenCalledTimes(2)

    fireEvent.click(screen.getByRole('radio', { name: 'Second' }))
    expect(onCommit).toHaveBeenCalledTimes(3)
    expect(onChange).toHaveBeenLastCalledWith('second')
  })
})

describe('RadioRow secondary text contrast', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each((['en', 'pt-BR'] as const).flatMap(locale => (['task', 'habit'] as const).map(itemType => ({ locale, itemType }))))('drives exact smoke type selectors with styled descriptions in $locale for $itemType', async ({ locale, itemType }) => {
    const messages = locale === 'en' ? en : ptBR
    const words = messages.habits.form
    const { container } = render(<>
      <div data-habit-list>List</div><button id="create">{messages.nav.createHabit}</button>
      <form><RadioGroup aria-label={words.itemType}>
        <RadioRow label={words.typeTask} description={words.typeTaskHint} wrapLabel selected onSelect={vi.fn()} />
        <RadioRow label={words.typeHabit} description={words.typeHabitHint} wrapLabel onSelect={vi.fn()} />
      </RadioGroup><label htmlFor="title">{words.taskDescribe}</label><textarea id="title" /><button type="submit">{messages.habits.createTask}</button></form>
    </>)
    const page = await browser.newPage({ viewport: { width: 412, height: 900 } })
    try {
      await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      await page.evaluate(({ title, submit, selected }) => {
        const form = document.querySelector('form')!
        document.querySelector('#create')!.addEventListener('click', (event) => { (event.currentTarget as HTMLElement).hidden = true })
        document.querySelectorAll('[role="radio"]').forEach((radio, index) => radio.addEventListener('click', () => {
          form.dataset.selected = index === 0 ? 'task' : 'habit'
          document.querySelector('label')!.textContent = title
          document.querySelector('[type="submit"]')!.textContent = submit
        }))
        form.addEventListener('submit', (event) => { event.preventDefault(); form.dataset.submitted = selected; form.hidden = true })
      }, { title: itemType === 'task' ? words.taskDescribe : words.describe, submit: itemType === 'task' ? messages.habits.createTask : messages.habits.createHabit, selected: itemType })
      const typeLabel = itemType === 'task' ? words.typeTask : words.typeHabit
      const typeHint = itemType === 'task' ? words.typeTaskHint : words.typeHabitHint
      expect(await page.getByRole('radio', { name: `${typeLabel} ${typeHint}`, exact: true }).count()).toBe(1)
      await createSmokeHabit(page, 'Read', itemType)
      expect(await page.locator('form').getAttribute('data-selected')).toBe(itemType)
      expect(await page.locator('form').getAttribute('data-submitted')).toBe(itemType)
    } finally { await page.close() }
  })

  it.each([320, 412, 1352].flatMap(width => [1, 2].flatMap(scale => (['dark', 'light'] as const).map(mode => ({ width, scale, mode })))))('balances real form choices at $width, scale $scale, $mode', async ({ width, scale, mode }) => {
    const { container } = render(<div>{['Task', 'Tarefa', 'Habit', 'Hábito', 'A recurring habit with a long readable choice that grows naturally across multiple lines'].map(label => <RadioRow key={label} label={label} wrapLabel selected onSelect={vi.fn()} />)}<RadioRow label="Disabled" wrapLabel disabled reasonScope="group" selected /></div>)
    const page = await browser.newPage({ viewport: { width, height: 1500 }, reducedMotion: 'reduce' })
    try {
      const variables = Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<style>${stylesheet}:root{${variables};--fs-base:${16 * scale}px}</style><main style="padding:16px;max-width:740px">${container.innerHTML}</main>`)
      await loadAppFonts(page)
      const rows = page.locator('[role="radio"]')
      for (const row of await rows.all()) {
        for (const interact of [async () => {}, () => row.hover(), () => row.focus(), () => page.mouse.down()]) {
          await interact()
          const measured = await row.evaluate(element => {
            const bounds = element.getBoundingClientRect()
            const title = element.querySelector('[data-slot="list-row-title"]')!
            const text = title.getBoundingClientRect()
            const glyph = element.querySelector('[data-slot="list-row-trailing"]')!.getBoundingClientRect()
            const line = parseFloat(getComputedStyle(title).lineHeight)
            return { height: bounds.height, wrapped: text.height > line + 1, top: text.top - bounds.top, bottom: bounds.bottom - text.bottom,
              centers: Math.abs((glyph.top + glyph.bottom) / 2 - (text.top + Math.min(text.height, line) / 2)), inline: Math.min(text.left - bounds.left, bounds.right - glyph.right) }
          })
          expect(measured.height).toBeGreaterThanOrEqual(52)
          if (!(await row.textContent())!.startsWith('A recurring')) expect(measured.wrapped).toBe(false)
          if (!measured.wrapped) expect(Math.abs(measured.top - measured.bottom)).toBeLessThanOrEqual(1)
          expect(measured.centers).toBeLessThanOrEqual(1)
          expect(measured.inline).toBeGreaterThanOrEqual(8)
          expect(Math.min(measured.top, measured.bottom)).toBeGreaterThanOrEqual(4)
          await page.mouse.up()
        }
      }
    } finally { await page.close(); container.remove() }
  })

  it('keeps the expanded personal text natively focusable and scrollable', async () => {
    const label = `${'longaddress'.repeat(12)}@example.com`
    const { container } = render(<RadioGroup aria-label="Subjects">
      <RadioRow label={label} textMode="personal" selected onSelect={vi.fn()} />
    </RadioGroup>)
    const page = await browser.newPage({ viewport: { width: 320, height: 915 } })
    try {
      await page.setContent(`<!doctype html><style>${stylesheet}</style>${container.innerHTML}`)
      const text = page.locator('[data-personal-text]')
      await text.focus()
      expect(await text.evaluate((element) => document.activeElement === element)).toBe(true)
      await page.keyboard.press('ArrowRight')
      await expect.poll(() => text.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0)
    } finally { await page.close() }
  })

  const pressStates = (['no-preference', 'reduce'] as const).flatMap((reducedMotion) =>
    [false, true].flatMap((selected) => [false, true].map((disabled) => ({ reducedMotion, selected, disabled }))),
  )
  it.each(pressStates)('keeps press feedback accessible with motion=$reducedMotion, selected=$selected, disabled=$disabled', async ({ reducedMotion, selected, disabled }) => {
    const theme = resolveWebThemeVariables('orange', 'dark')
    const variables = Object.entries(theme).map(([key, value]) => `${key}:${value}`).join(';')
    const { container } = render(<RadioGroup aria-label="Subjects">
      {disabled
        ? <RadioRow label="Subject" selected={selected} disabled reason="Sending" />
        : <RadioRow label="Subject" selected={selected} onSelect={vi.fn()} />}
    </RadioGroup>)
    const page = await browser.newPage({ hasTouch: true })
    try {
      await page.emulateMedia({ reducedMotion })
      await page.setContent(`<style>${stylesheet}</style><div style="${variables};background:var(--bg)">${container.innerHTML}</div>`)
      const row = page.locator('[role="radio"]')
      const restingScale = await row.evaluate((element) => getComputedStyle(element).scale)
      expect(restingScale).toBe('none')
      const center = await row.evaluate((element) => {
        const bounds = element.getBoundingClientRect()
        return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }
      })
      await page.mouse.move(center.x, center.y)
      await page.mouse.down()
      await expect.poll(() => row.evaluate((element) => getComputedStyle(element).scale))
        .toBe(disabled || reducedMotion === 'reduce' ? 'none' : '0.96')
      if (!disabled && reducedMotion === 'no-preference') {
        const scaleTransition = await row.evaluate((element) => {
          const style = getComputedStyle(element)
          const index = style.transitionProperty.split(',').map((property) => property.trim()).indexOf('scale')
          return style.transitionDuration.split(',')[index]?.trim()
        })
        expect(scaleTransition).toBe('0.15s')
      }
      if (!disabled) {
        await expect.poll(async () => contrastOnSurface(
          await row.evaluate((element) => getComputedStyle(element).backgroundColor), [theme['--bg']!],
        )).toBe(contrastOnSurface(theme['--bg-hover']!, [theme['--bg']!]))
        await page.emulateMedia({ reducedMotion: reducedMotion === 'reduce' ? 'no-preference' : 'reduce' })
        await expect.poll(() => row.evaluate((element) => getComputedStyle(element).scale))
          .toBe(reducedMotion === 'reduce' ? '0.96' : 'none')
        await page.emulateMedia({ reducedMotion })
      }
      await page.mouse.up()
      await expect.poll(() => row.evaluate((element) => getComputedStyle(element).scale)).toBe(restingScale)
      await expect.poll(async () => contrastOnSurface(
        await row.evaluate((element) => getComputedStyle(element).backgroundColor), [theme['--bg']!],
      )).toBe(contrastOnSurface(selected ? `rgba(${theme['--primary-rgb']}, 0.1)` : 'rgba(0, 0, 0, 0)', [theme['--bg']!]))
    } finally { await page.close() }
  })

  const states = (['dark', 'light'] as const).flatMap((mode) =>
    [false, true].flatMap((selected) => [false, true].map((disabled) => ({ mode, selected, disabled }))),
  )
  it.each(states)('keeps secondary text readable in $mode, selected=$selected, disabled=$disabled', async ({ mode, selected, disabled }) => {
    const theme = resolveWebThemeVariables('orange', mode)
    const expectedForeground = selected ? theme['--fg-2']! : theme['--fg-3']!
    const variables = Object.entries(theme).map(([key, value]) => `${key}:${value}`).join(';')
    const { container } = render(<RadioGroup aria-label="Subjects">
      {disabled
        ? <RadioRow label="Subject" description="Subject details" meta="3" tag="Current" selected={selected} disabled reason="Sending" />
        : <RadioRow label="Subject" description="Subject details" meta="3" tag="Current" selected={selected} onSelect={vi.fn()} />}
    </RadioGroup>)
    const page = await browser.newPage()
    try {
      await page.setContent(`<style>${stylesheet}</style><div style="${variables};background:var(--bg)">${container.innerHTML}</div>`)
      const measured = await page.locator('[role="radio"]').evaluateAll((rows) => rows.map((row) => {
        const description = [...row.querySelectorAll('span')].find((span) => span.children.length === 0 && span.textContent.endsWith('details'))!
        const meta = [...row.querySelectorAll('span')].find((span) => span.textContent === '3')!
        const tag = [...row.querySelectorAll('span')].find((span) => span.textContent === 'Current')!
        const reason = [...row.querySelectorAll('span')].find((span) => span.children.length === 0 && span.textContent === 'Sending')
        const style = getComputedStyle(row)
        return {
          color: getComputedStyle(description).color,
          fontSize: getComputedStyle(description).fontSize,
          metaColor: getComputedStyle(meta).color,
          metaFontSize: getComputedStyle(meta).fontSize,
          tagColor: getComputedStyle(tag).color,
          tagFontSize: getComputedStyle(tag).fontSize,
          reasonColor: reason ? getComputedStyle(reason).color : null,
          reasonFontSize: reason ? getComputedStyle(reason).fontSize : null,
          background: style.backgroundColor,
          opacity: style.opacity,
          selected: row.getAttribute('aria-checked') === 'true',
          disabled: row.getAttribute('aria-disabled') === 'true',
          text: row.textContent,
          focusable: row instanceof HTMLButtonElement,
        }
      }))
      expect(measured).toHaveLength(1)
      const row = measured[0]!
      expect(row.selected).toBe(selected)
      expect(row.disabled).toBe(disabled)
      expect(row.fontSize).toBe('14px')
      expect(row.metaFontSize).toBe('12px')
      expect(row.tagFontSize).toBe('12px')
      expect(row.text).toContain('Current')
      expect(row.text).toContain('3')
      expect(row.opacity).toBe(row.disabled ? '0.5' : '1')
      expect(row.focusable).toBe(!row.disabled)
      if (row.disabled) {
        expect(row.text).toContain('Sending')
        expect(row.reasonFontSize).toBe('12px')
        expect(contrastOnSurface(row.reasonColor!, [expectedForeground])).toBe(1)
      }
      else {
        for (const surface of [[], [theme['--bg-card']!], [theme['--bg-sheet']!]]) {
          for (const foreground of [row.color, row.metaColor, row.tagColor]) {
            expect(contrastOnSurface(foreground, [theme['--bg']!, ...surface, row.background]))
              .toBeGreaterThanOrEqual(4.5)
          }
        }
      }
      for (const foreground of [row.color, row.metaColor, row.tagColor]) {
        expect(contrastOnSurface(foreground, [expectedForeground])).toBe(1)
      }
      if (!row.disabled) {
        const radio = page.locator('[role="radio"]')
        const center = await radio.evaluate((element) => {
          const bounds = element.getBoundingClientRect()
          return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }
        })
        await page.mouse.move(center.x, center.y)
        await page.mouse.down()
        await expect.poll(async () => contrastOnSurface(
          await radio.evaluate((element) => getComputedStyle(element).backgroundColor), [theme['--bg']!],
        )).toBe(contrastOnSurface(theme['--bg-hover']!, [theme['--bg']!]))
        await expect.poll(async () => {
          const pressed = await radio.evaluate((element) => ({
            background: getComputedStyle(element).backgroundColor,
            trackShadow: getComputedStyle(element.querySelector('[aria-hidden="true"]')!).boxShadow,
            foregrounds: [...element.querySelectorAll('span')]
              .filter((span) => ['Subject details', '3', 'Current'].includes(span.textContent))
              .map((span) => getComputedStyle(span).color),
          }))
          expect(pressed.foregrounds).toHaveLength(3)
          if (!selected) {
            const trackColor = pressed.trackShadow.match(/rgba?\([^)]*\)/)![0]
            for (const surface of [[], [theme['--bg-card']!], [theme['--bg-sheet']!]]) {
              expect(contrastOnSurface(trackColor, [theme['--bg']!, ...surface, pressed.background]))
                .toBeGreaterThanOrEqual(3)
            }
          }
          return Math.min(...[[], [theme['--bg-card']!], [theme['--bg-sheet']!]].flatMap((surface) =>
            pressed.foregrounds.map((foreground) => contrastOnSurface(foreground, [theme['--bg']!, ...surface, pressed.background])),
          ))
        }).toBeGreaterThanOrEqual(4.5)
        await page.mouse.up()
        await page.mouse.move(0, 0)
        const releasing = await radio.evaluate((element) => ({
          background: getComputedStyle(element).backgroundColor,
          trackShadow: getComputedStyle(element.querySelector('[aria-hidden="true"]')!).boxShadow,
          foregrounds: [...element.querySelectorAll('span')]
            .filter((span) => ['Subject details', '3', 'Current'].includes(span.textContent))
            .map((span) => getComputedStyle(span).color),
        }))
        expect(releasing.foregrounds).toHaveLength(3)
        const releasingSurfaces = [[], [theme['--bg-card']!], [theme['--bg-sheet']!]]
        expect(Math.min(...releasingSurfaces.flatMap((surface) => releasing.foregrounds.map((foreground) =>
          contrastOnSurface(foreground, [theme['--bg']!, ...surface, releasing.background]),
        )))).toBeGreaterThanOrEqual(4.5)
        if (!selected) {
          const trackColor = releasing.trackShadow.match(/rgba?\([^)]*\)/)![0]
          expect(Math.min(...releasingSurfaces.map((surface) =>
            contrastOnSurface(trackColor, [theme['--bg']!, ...surface, releasing.background]),
          ))).toBeGreaterThanOrEqual(3)
        }
      }
      expect(contrastOnSurface(row.background, [theme['--bg']!])).toBe(contrastOnSurface(
        row.selected ? `rgba(${theme['--primary-rgb']}, 0.1)` : 'rgba(0, 0, 0, 0)', [theme['--bg']!],
      ))
    } finally { await page.close() }
  })
})


it('retains a busy row focus and blocks keyboard and pointer commits', async () => {
  const selected = vi.fn()
  const commit = vi.fn()
  const rows = (busy: boolean) => <RadioGroup aria-label="Parents" onCommit={commit}>
    <RadioRow label="First" onSelect={selected} {...(busy ? { busy: true as const, reason: 'Working' } : { busy: false as const })} />
    <RadioRow label="Second" onSelect={selected} {...(busy ? { busy: true as const, reason: 'Working' } : { busy: false as const })} />
  </RadioGroup>
  const view = render(rows(false))
  const row = screen.getByRole('radio', { name: 'First' })
  row.focus()
  view.rerender(rows(true))
  expect(row).toHaveFocus()
  expect(row).toHaveAttribute('aria-disabled', 'true')
  await userEvent.keyboard('{Enter}{Space}{ArrowDown}')
  fireEvent.click(row)
  expect(selected).not.toHaveBeenCalled()
  expect(commit).not.toHaveBeenCalled()
  view.rerender(rows(false))
  expect(row).toHaveFocus()
})

it('requests the checked option and respects a cancelled focus continuation', () => {
  const rows = (request: number, allowed: boolean) => <><RadioGroup aria-label="Parents" focusRequest={request} shouldFocus={() => allowed}>
    <RadioRow label="First" onSelect={vi.fn()} />
    <RadioRow label="Second" selected onSelect={vi.fn()} />
  </RadioGroup><button>Outside</button></>
  const view = render(rows(1, true))
  expect(screen.getByRole('radio', { name: 'Second' })).toHaveFocus()
  screen.getByRole('button', { name: 'Outside' }).focus()
  view.rerender(rows(2, false))
  expect(screen.getByRole('button', { name: 'Outside' })).toHaveFocus()
})
