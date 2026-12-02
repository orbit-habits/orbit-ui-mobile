import { pressRadioKey } from '@/__tests__/support/radio-key'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { choiceBlockFixture, pickListBlockFixture } from '@orbit/shared/test-support/chat-fixtures'
import type { BlockAnswerInteraction } from '@orbit/shared/chat'
import { pickListBlockSchema } from '@orbit/shared/types/chat'
import { ChoiceBlock } from '@/components/chat/choice-block'
import { PickListBlock } from '@/components/chat/pick-list-block'
import { canReloadDesktopWeb } from '@/lib/desktop-web-release'

const words = pt.chat.choice
function interaction(overrides: Partial<BlockAnswerInteraction> = {}): BlockAnswerInteraction {
  return { isOnline: true, isSending: false, atMessageLimit: false, allowance: 5, send: vi.fn(async () => ({ ok: true as const })), ...overrides }
}
function choice(context = interaction(), multiSelect = false, expired = false) {
  return <NextIntlClientProvider locale="pt-BR" messages={pt}><ChoiceBlock block={{ ...choiceBlockFixture, multiSelect }} interaction={context} expired={expired} /></NextIntlClientProvider>
}
afterEach(cleanup)

it.each(['choice', 'pickList'])('blocks release reloads for unsent %s answers after focus leaves, then clears on discard', kind => {
  const { unmount } = render(<NextIntlClientProvider locale="pt-BR" messages={pt}>
    {kind === 'choice' ? <ChoiceBlock block={choiceBlockFixture} interaction={interaction()} />
      : <PickListBlock block={pickListBlockFixture} interaction={interaction()} />}
    <button>Outside</button>
  </NextIntlClientProvider>)
  expect(canReloadDesktopWeb()).toBe(true)
  fireEvent.click(screen.getAllByRole(kind === 'choice' ? 'radio' : 'checkbox')[0]!)
  if (kind === 'choice') fireEvent.change(screen.getByLabelText(words.freeText), { target: { value: 'After work' } })
  screen.getByRole('button', { name: 'Outside' }).focus()
  expect(canReloadDesktopWeb()).toBe(false)
  unmount()
  expect(canReloadDesktopWeb()).toBe(true)
})

it('keeps a failed answer blocked until it settles', async () => {
  const context = interaction({ send: vi.fn().mockResolvedValueOnce({ ok: false, status: 500 }).mockResolvedValueOnce({ ok: true }) })
  render(choice(context))
  fireEvent.click(screen.getAllByRole('radio')[0]!)
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: words.submit })) })
  expect(canReloadDesktopWeb()).toBe(false)
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: words.submit })) })
  expect(canReloadDesktopWeb()).toBe(true)
})

it('releases an expired unsent answer and an unchecked pick-list selection', () => {
  const context = interaction()
  const { rerender, unmount } = render(choice(context))
  fireEvent.click(screen.getAllByRole('radio')[0]!)
  expect(canReloadDesktopWeb()).toBe(false)
  rerender(choice(context, false, true))
  expect(canReloadDesktopWeb()).toBe(true)
  unmount()
  render(<NextIntlClientProvider locale="pt-BR" messages={pt}><PickListBlock block={pickListBlockFixture} interaction={context} /></NextIntlClientProvider>)
  const checkbox = screen.getAllByRole('checkbox')[0]!
  fireEvent.click(checkbox)
  expect(canReloadDesktopWeb()).toBe(false)
  fireEvent.click(checkbox)
  expect(canReloadDesktopWeb()).toBe(true)
})

describe('choice and pick list answers', () => {
  it('roves and selects with arrows, then sends once on Enter and focuses the localized answer', async () => {
    const context = interaction()
    render(choice(context))
    const radios = screen.getAllByRole('radio')
    expect(radios.map(row => row.tabIndex)).toEqual([0, -1, -1])
    radios[0]!.focus()
    await pressRadioKey(radios[0]!, 'ArrowUp')
    expect(radios[2]).toHaveFocus()
    expect(radios[2]).toHaveAttribute('aria-checked', 'true')
    expect(radios.map(row => row.tabIndex)).toEqual([-1, -1, 0])
    expect(context.send).not.toHaveBeenCalled()
    await act(async () => { await pressRadioKey(radios[2]!, 'Enter') })
    expect(context.send).toHaveBeenCalledExactlyOnceWith({ kind: 'choice', answer: { blockId: choiceBlockFixture.blockId, selectedIds: ['evening'] }, labels: [choiceBlockFixture.options[2]!.label] })
    expect(screen.getByText(`Você escolheu ${choiceBlockFixture.options[2]!.label}`).parentElement).toHaveFocus()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
  })
  it('keeps each checkbox in the tab order and requires a selection', async () => {
    const context = interaction()
    render(choice(context, true))
    expect(screen.getByRole('button', { name: words.submit })).toBeDisabled()
    const checkboxes = screen.getAllByRole('checkbox')
    expect(checkboxes.map(row => row.tabIndex)).toEqual([0, 0, 0])
    fireEvent.click(checkboxes[0]!)
    fireEvent.click(checkboxes[2]!)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: words.submit })) })
    expect(context.send).toHaveBeenCalledWith(expect.objectContaining({ answer: { blockId: choiceBlockFixture.blockId, selectedIds: ['morning', 'evening'] } }))
    expect(screen.getByText(`Você escolheu ${choiceBlockFixture.options[0]!.label} e ${choiceBlockFixture.options[2]!.label}`)).toBeInTheDocument()
  })
  it('disables every control while acting and ignores a double press', async () => {
    let finish!: (value: { ok: true }) => void
    const send = vi.fn(() => new Promise<{ ok: true }>(resolve => { finish = resolve }))
    render(choice(interaction({ send })))
    fireEvent.click(screen.getAllByRole('radio')[0]!)
    const submit = screen.getByRole('button', { name: words.submit })
    fireEvent.click(submit)
    fireEvent.click(submit)
    expect(send).toHaveBeenCalledTimes(1)
    expect(screen.getByLabelText(words.freeText)).toBeDisabled()
    expect(screen.getAllByRole('radio').every(row => row.getAttribute('aria-disabled') === 'true')).toBe(true)
    expect(submit).toBeDisabled()
    await act(async () => { finish({ ok: true }) })
  })
  it.each([404, 409, 410, 400, 500])('handles server status %s locally', async status => {
    render(choice(interaction({ send: vi.fn(async () => ({ ok: false, status })) })))
    fireEvent.click(screen.getAllByRole('radio')[0]!)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: words.submit })) })
    if (status === 400 || status === 500) {
      expect(screen.getByRole('alert')).toHaveTextContent(status === 400 ? words.invalid : words.error)
      expect(screen.getAllByRole('radio')[0]).toHaveAttribute('aria-checked', 'true')
      expect(screen.getByRole('button', { name: words.submit })).toBeEnabled()
    } else expect(screen.getByText(status === 409 ? words.alreadyAnswered : words.closed)).toBeInTheDocument()
  })
  it('closes when a later message appears and leaves focus in the composer', () => {
    const context = interaction()
    const view = (expired: boolean) => <><textarea aria-label="Composer" />{choice(context, false, expired)}</>
    const { container, rerender } = render(view(false))
    screen.getByLabelText('Composer').focus()
    rerender(view(true))
    expect(screen.getByText(words.closed)).toBeInTheDocument()
    expect(screen.getByLabelText('Composer')).toHaveFocus()
    expect(container.querySelector('[aria-live="polite"]')).toBeNull()
  })
  it('keeps offline selection and gates choice at the message limit', () => {
    const context = interaction()
    const { rerender } = render(choice(context))
    fireEvent.click(screen.getAllByRole('radio')[1]!)
    rerender(choice({ ...context, isOnline: false }))
    expect(screen.getByText(words.offline)).toBeInTheDocument()
    expect(screen.getAllByRole('radio')[1]).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('button', { name: words.submit })).toBeDisabled()
    rerender(choice({ ...context, atMessageLimit: true }))
    expect(screen.getByText('Você usou suas 5 mensagens de hoje.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: words.submit })).toBeDisabled()
  })
  it('reviews precisely two proposed items even at the message limit', async () => {
    const context = interaction({ atMessageLimit: true })
    const { container } = render(<NextIntlClientProvider locale="pt-BR" messages={pt}><PickListBlock block={pickListBlockFixture} interaction={context} /></NextIntlClientProvider>)
    expect(container.querySelectorAll('[data-proposed]')).toHaveLength(4)
    const rows = screen.getAllByRole('checkbox')
    fireEvent.click(rows[0]!)
    fireEvent.click(rows[2]!)
    expect(container.querySelectorAll('[data-proposed]')).toHaveLength(2)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: words.review })) })
    expect(context.send).toHaveBeenCalledExactlyOnceWith({ kind: 'pickList', answer: { blockId: pickListBlockFixture.blockId, selectedIds: ['1', '3'] }, labels: [pickListBlockFixture.items[0]!.label, pickListBlockFixture.items[2]!.label] })
  })
  it('offers a labeled free answer capped at 500 characters', async () => {
    const context = interaction()
    render(choice(context))
    const input = screen.getByLabelText(words.freeText)
    expect(input).toHaveAttribute('maxlength', '500')
    fireEvent.change(input, { target: { value: 'Outro horário' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: words.submit })) })
    expect(context.send).toHaveBeenCalledWith(expect.objectContaining({ answer: { blockId: choiceBlockFixture.blockId, selectedIds: [], freeText: 'Outro horário' } }))
  })
})

it.each(['single', 'multi', 'pickList'])('announces one acting reason outside the %s controls', async kind => {
  let finish!: (value: { ok: true }) => void
  const context = interaction({ send: vi.fn(() => new Promise<{ ok: true }>(resolve => { finish = resolve })) })
  const { container } = render(kind === 'pickList'
    ? <NextIntlClientProvider locale="pt-BR" messages={pt}><PickListBlock block={pickListBlockFixture} interaction={context} /></NextIntlClientProvider>
    : choice(context, kind === 'multi'))
  fireEvent.click(screen.getAllByRole(kind === 'single' ? 'radio' : 'checkbox')[0]!)
  fireEvent.click(screen.getByRole('button', { name: kind === 'pickList' ? words.review : words.submit }))
  expect(container.querySelectorAll('[aria-live="polite"]')).toHaveLength(1)
  const status = container.querySelector('[aria-live="polite"]')!
  expect(status.querySelector('[role="radio"], [role="checkbox"], button, input')).toBeNull()
  expect(screen.getAllByText(kind === 'pickList' ? 'Preparando a prévia' : words.acting)).toHaveLength(1)
  expect(status).toHaveTextContent(kind === 'pickList' ? 'Preparando a prévia' : words.acting)
  await act(async () => { finish({ ok: true }) })
  expect(container.querySelectorAll('[aria-live="polite"]')).toHaveLength(0)
})

it('keeps radio positions out of visible copy', () => {
  render(choice())
  expect(screen.queryByText('1 de 3')).not.toBeInTheDocument()
})

it.each(['offline', 'limit'])('shows the current %s reason after a failed answer', async reason => {
  const context = interaction({ send: vi.fn(async () => ({ ok: false, status: 500 })) })
  const { rerender } = render(choice(context))
  fireEvent.click(screen.getAllByRole('radio')[0]!)
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: words.submit })) })
  expect(screen.getByRole('alert')).toHaveTextContent(words.error)
  if (reason === 'limit') fireEvent.click(screen.getAllByRole('radio')[1]!)
  rerender(choice({ ...context, isOnline: reason !== 'offline', atMessageLimit: reason === 'limit' }))
  expect(screen.getByRole('status')).toHaveTextContent(reason === 'offline' ? words.offline : 'Você usou suas 5 mensagens de hoje.')
})

it('opens the full pick-list habit name before selecting it', () => {
  const block = pickListBlockSchema.parse({ ...pickListBlockFixture, items: pickListBlockFixture.items.map(item => ({ ...item, id: `item ${item.id}` })) })
  const { container } = render(<NextIntlClientProvider locale="pt-BR" messages={pt}><PickListBlock block={block} interaction={interaction()} /></NextIntlClientProvider>)
  const label = pickListBlockFixture.items[0]!.label
  const disclosure = screen.getByRole('button', { name: label })
  const targetIds = disclosure.getAttribute('aria-controls')!.split(/\s+/)
  expect(targetIds).toHaveLength(1)
  expect(document.getElementById(targetIds[0]!)).toHaveTextContent(label)
  expect(disclosure).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(disclosure)
  expect(disclosure).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('checkbox', { name: label })).toHaveAttribute('aria-checked', 'false')
  expect(container.querySelector('[data-personal-text-expanded]')).not.toBeNull()
})


it('enables only the unchanged answer after a lost reply and a limit refresh', async () => {
  const send = vi.fn().mockResolvedValueOnce({ ok: false, status: null }).mockResolvedValueOnce({ ok: true })
  const context = interaction({ send })
  const { rerender } = render(choice(context))
  fireEvent.click(screen.getAllByRole('radio')[2]!)
  fireEvent.change(screen.getByLabelText(words.freeText), { target: { value: 'After work' } })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: words.submit })) })
  rerender(choice({ ...context, atMessageLimit: true }))
  expect(screen.getByRole('button', { name: words.submit })).toBeEnabled()
  expect(screen.getByRole('alert')).toHaveTextContent(words.error)
  fireEvent.change(screen.getByLabelText(words.freeText), { target: { value: 'Before work' } })
  expect(screen.getByRole('button', { name: words.submit })).toBeDisabled()
  fireEvent.change(screen.getByLabelText(words.freeText), { target: { value: 'After work' } })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: words.submit })) })
  expect(send).toHaveBeenCalledTimes(2)
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0])
  expect(screen.getByText(`Você escolheu ${choiceBlockFixture.options[2]!.label} e After work`)).toBeInTheDocument()
})
