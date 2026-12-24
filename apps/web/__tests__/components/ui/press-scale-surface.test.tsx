import type { ReactElement } from 'react'
import { NextIntlClientProvider } from 'next-intl'
import { cleanup, render, screen } from '@testing-library/react'
import { Command } from 'cmdk'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import { CommandRow } from '@/components/command/command-row'
import { SelectTop } from '@/components/today/today-top'
import { StayFreeLink } from '@/components/upgrade/stay-free-link'
import { MOTION_SAFE } from '@/__tests__/support/compiled-class-rules'
import { compilePressDimRules, compilePressScaleRules, scaledWhilePressed, type PressScaleRule } from '@/__tests__/support/press-scale-rules'

function withMessages(node: ReactElement) {
  return <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">{node}</NextIntlClientProvider>
}

const selectTop = () => withMessages(<SelectTop count={1} allSelected={false} onClose={vi.fn()} onSelectAll={vi.fn()} onDeselectAll={vi.fn()} />)

const controls: [string, () => ReactElement, () => Element][] = [
  ['the pricing stay-free link', () => <StayFreeLink href="/upgrade" disabled={false} onStayFree={vi.fn()} t={((key: string) => key) as never} />, () => screen.getByRole('link', { name: 'upgrade.convert.stayFree' })],
  ['the select-all in the top of a selection', selectTop, () => screen.getByRole('button', { name: en.common.selectAll })],
  ['the command row', () => <Command><Command.List><CommandRow leading={<span />} label="Morning run" value="morning-run" onSelect={vi.fn()} /></Command.List></Command>,
    () => document.querySelector('[cmdk-item]')!],
]

describe('press targets that keep their full size', () => {
  let rules: PressScaleRule[]
  beforeAll(async () => { rules = await compilePressScaleRules() })
  afterEach(cleanup)

  it.each(controls)('scales the surface inside %s and never the target, so a press at its edge keeps its click', (_name, control, find) => {
    render(control())
    const target = find()
    const layers = [...target.querySelectorAll(':scope > [data-press-fill], :scope > [data-slot="press-surface"]')]
    const scaled = scaledWhilePressed(rules, target)
    expect(scaled.map(({ element }) => element), 'the press scales the surface and its fill inside the target, never the target').toEqual(layers)
    expect(scaled.map(({ media }) => media), 'reduced motion removes the press scale').toEqual(layers.map(() => [MOTION_SAFE]))
  })

  it('dims the select-all while it is pressed, and keeps its size: the text has no surface to scale', async () => {
    const dims = await compilePressDimRules()
    render(selectTop())
    const target = screen.getByRole('button', { name: en.common.selectAll })
    expect(scaledWhilePressed(dims, target).map(({ element }) => element), 'the press dims the select-all itself').toContain(target)
    expect(scaledWhilePressed(rules, target), 'the press does not scale the select-all').toEqual([])
  })
})
