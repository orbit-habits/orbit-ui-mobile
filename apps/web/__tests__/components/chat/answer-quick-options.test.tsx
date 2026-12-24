import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { choiceBlockFixture, pickListBlockFixture } from '@orbit/shared/test-support/chat-fixtures'
import { enableTestFlags, resetTestFlags } from '@orbit/shared/test-support/flag-state'
import type { BlockAnswerInteraction } from '@orbit/shared/chat'
import { ChoiceBlock } from '@/components/chat/choice-block'
import { PickListBlock } from '@/components/chat/pick-list-block'

afterEach(() => { cleanup(); resetTestFlags() })

type Locale = 'en' | 'pt-BR'
const plainChoice = { ...choiceBlockFixture, options: choiceBlockFixture.options.map(option => ({ ...option, description: null })) }
const SHORT_LABELS = ['Caminhar cedo', 'Beber água', 'Ler na pausa']
const longPickList = { ...pickListBlockFixture, items: pickListBlockFixture.items.slice(0, 3).map(item => ({ ...item, detail: null })) }
const plainPickList = { ...longPickList, items: longPickList.items.map((item, index) => ({ ...item, label: SHORT_LABELS[index]! })) }
const interaction = (): BlockAnswerInteraction => ({ isOnline: true, isSending: false, atMessageLimit: false, allowance: 5, send: vi.fn(async () => ({ ok: true as const })) })
const options = (role: 'radio' | 'checkbox') => screen.getAllByRole(role)
const submitLabel = (locale: Locale, kind: 'choice' | 'multi' | 'pick') => (locale === 'en' ? en : pt).chat.choice[kind === 'pick' ? 'review' : 'submit']

function mount(kind: 'choice' | 'multi' | 'pick', locale: Locale, send = interaction()) {
  render(<NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : pt}>
    {kind === 'pick' ? <PickListBlock block={plainPickList} interaction={send} /> : <ChoiceBlock block={{ ...plainChoice, multiSelect: kind === 'multi' }} interaction={send} />}
  </NextIntlClientProvider>)
  return send
}

async function answer(kind: 'choice' | 'multi' | 'pick', locale: Locale, flag: boolean) {
  resetTestFlags()
  if (flag) enableTestFlags('orbit_guided_flows')
  const send = mount(kind, locale)
  const role = kind === 'choice' ? 'radio' : 'checkbox'
  const labels = kind === 'pick' ? plainPickList.items.map(item => item.label) : plainChoice.options.map(option => option.label)
  const press = (label: string) => fireEvent.click(screen.getByRole(role, { name: new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }))
  press(labels[1]!)
  if (kind !== 'choice') press(labels[0]!)
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: submitLabel(locale, kind) })) })
  cleanup()
  return (send.send as ReturnType<typeof vi.fn>).mock.calls
}

describe.each(['pt-BR', 'en'] as const)('the answer words of the conversation blocks in %s', (locale) => {
  it.each(['choice', 'multi', 'pick'] as const)('answers a %s block with words and sends the same payload whatever the guided flag says', async (kind) => {
    resetTestFlags()
    mount(kind, locale)
    expect(options(kind === 'choice' ? 'radio' : 'checkbox')).toHaveLength(kind === 'pick' ? 3 : plainChoice.options.length)
    cleanup()
    const withFlag = await answer(kind, locale, true)
    const without = await answer(kind, locale, false)
    expect(withFlag).toHaveLength(1)
    expect(withFlag).toEqual(without)
  })
})

describe('the words the conversation blocks show', () => {
  it('shows the options of a choice and of a pick list as one radio group and one check group', () => {
    render(<NextIntlClientProvider locale="pt-BR" messages={pt}><ChoiceBlock block={choiceBlockFixture} interaction={interaction()} /></NextIntlClientProvider>)
    expect(screen.getByRole('radiogroup')).toBeInTheDocument()
    expect(options('radio')).toHaveLength(choiceBlockFixture.options.length)
    cleanup()
    render(<NextIntlClientProvider locale="pt-BR" messages={pt}><PickListBlock block={longPickList} interaction={interaction()} /></NextIntlClientProvider>)
    expect(options('checkbox')).toHaveLength(longPickList.items.length)
    const group = options('checkbox')[0]!.closest('fieldset')!
    expect(screen.getAllByRole('group')).toContain(group)
    expect(group).toHaveAccessibleName()
    for (const option of options('checkbox')) expect(group).toContainElement(option)
  })

  it('marks one pressed option of a single choice and toggles several of a multiple choice', () => {
    mount('choice', 'pt-BR')
    fireEvent.click(options('radio')[0]!)
    fireEvent.click(options('radio')[1]!)
    expect(options('radio').map(option => option.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false'])
    cleanup()
    mount('multi', 'pt-BR')
    fireEvent.click(options('checkbox')[0]!)
    fireEvent.click(options('checkbox')[1]!)
    expect(options('checkbox').map(option => option.getAttribute('aria-checked'))).toEqual(['true', 'true', 'false'])
  })
})
