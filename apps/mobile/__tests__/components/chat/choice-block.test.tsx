import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessibilityInfo, StyleSheet, type StyleProp, type TextInput, type TextStyle } from 'react-native'
import { createTokensV2 } from '@/lib/theme'
import { controlContrast } from '@orbit/shared/__tests__/contrast'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import { choiceBlockFixture, pickListBlockFixture } from '@orbit/shared/test-support/chat-fixtures'
import type { BlockAnswerInteraction } from '@orbit/shared/chat'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { ChoiceBlock } from '@/components/chat/choice-block'
import { PickListBlock } from '@/components/chat/pick-list-block'
import { ArrowUp, Check, Lock } from '@/components/ui/icons'
import { IconButton } from '@/components/ui/icon-button'
import { Button } from '@/components/ui/pill-button'
import { Input } from '@/components/ui/input'
import { registerComposerInput } from '@/lib/composer-focus'
import { __getEventHost, __nextTask } from '@/__tests__/support/focus-event'
import { i18n } from '@/lib/i18n'

vi.unmock('react-i18next')
const renderer = require('react-test-renderer') as typeof import('react-test-renderer')
const words = pt.chat.choice
let tree: ReactTestRenderer & { toJSON: () => unknown; unmount: () => void }
function interaction(overrides: Partial<BlockAnswerInteraction> = {}): BlockAnswerInteraction {
  return { isOnline: true, isSending: false, atMessageLimit: false, allowance: 5, send: vi.fn(() => Promise.resolve({ ok: true as const })), ...overrides }
}
function choice(context = interaction(), multiSelect = false, expired = false) {
  return <ChoiceBlock block={{ ...choiceBlockFixture, multiSelect }} interaction={context} expired={expired} />
}
function roles(role: string): ReactTestInstance[] {
  return tree.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityRole === role)
}
function rowTexts(control: ReactTestInstance): ReactTestInstance[] {
  return control.findAll(node => String(node.type) === 'Text' && (typeof node.props.children === 'string' && node.props.children !== '' && pickListBlockFixture.items.some(item => item.label.endsWith(node.props.children as string) || item.detail === node.props.children)))
}
async function mount(element: React.ReactElement) { await renderer.act(() => { tree = renderer.create(element) }) }
async function press(node: ReactTestInstance) { await renderer.act(async () => { ((node.props.onPress ?? node.props.onClick) as () => void)(); await Promise.resolve() }) }
const button = () => (tree.root.findAll(node => node.type === Button && node.props.variant !== 'ghost')[0] ?? tree.root.findAll(node => node.type === IconButton && (node.props.label === words.submit || node.props.label === words.review))[0])!.props as unknown as React.ComponentProps<typeof Button>
async function openWords() { if (!tree.root.findAll(node => node.type === Input)[0]) await press(tree.root.findAll(node => node.type === Button && node.props.children === words.freeText)[0]!) }
async function typeWords(value: string) { await openWords(); await renderer.act(() => input().onChange(value)) }
const input = () => tree.root.findAll(node => node.type === Input)[0]!.props as unknown as React.ComponentProps<typeof Input>
const state = (node: ReactTestInstance) => node.props.accessibilityState as { checked: boolean; disabled?: boolean }
async function submit() { await renderer.act(async () => { ((button().onPress ?? button().onClick) as (() => void) | undefined)?.(); await Promise.resolve() }) }
const content = () => JSON.stringify(tree.toJSON())
beforeEach(async () => { await i18n.changeLanguage('pt-BR') })
afterEach(async () => { await renderer.act(() => tree.unmount()); await i18n.changeLanguage('en') })

describe('Android choice and pick list answers', () => {
  it('exposes a radiogroup, checked state and position without sending on selection', async () => {
    const context = interaction()
    await mount(choice(context))
    expect(roles('radiogroup')).toHaveLength(1)
    const radios = roles('radio')
    expect(radios).toHaveLength(3)
    expect(radios[2]!.props).toMatchObject({ 'aria-posinset': 3, 'aria-setsize': 3 })
    await press(radios[2]!)
    expect(state(roles('radio')[2]!).checked).toBe(true)
    expect(context.send).not.toHaveBeenCalled()
    const focus = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent')
    await submit()
    expect(context.send).toHaveBeenCalledExactlyOnceWith({ kind: 'choice', answer: { blockId: choiceBlockFixture.blockId, selectedIds: ['evening'] }, labels: [choiceBlockFixture.options[2]!.label] })
    expect(content()).toContain(`Você escolheu ${choiceBlockFixture.options[2]!.label}`)
    expect(roles('radiogroup')).toHaveLength(0)
    await __nextTask()
    expect(focus).toHaveBeenCalled()
    focus.mockRestore()
  })
  it('keeps separate checkboxes and sends typed text with or without a checked box', async () => {
    const typedOnly = interaction()
    await mount(choice(typedOnly, true))
    expect(button().disabled).toBe(true)
    await typeWords('Outro horário')
    expect(button().disabled).toBe(false)
    await submit()
    expect(typedOnly.send).toHaveBeenCalledTimes(1)
    expect(typedOnly.send).toHaveBeenCalledWith(expect.objectContaining({ answer: { blockId: choiceBlockFixture.blockId, selectedIds: [], freeText: 'Outro horário' } }))
    const context = interaction()
    await mount(choice(context, true))
    await typeWords('Outro horário')
    await press(roles('checkbox')[0]!)
    await press(roles('checkbox')[2]!)
    await submit()
    expect(content()).toContain(`${choiceBlockFixture.options[0]!.label}, ${choiceBlockFixture.options[2]!.label} e Outro horário`)
    expect(context.send).toHaveBeenCalledWith(expect.objectContaining({ answer: { blockId: choiceBlockFixture.blockId, selectedIds: ['morning', 'evening'], freeText: 'Outro horário' } }))
  })
  it('disables all controls together and ignores double submission', async () => {
    let finish!: (value: { ok: true }) => void
    const send = vi.fn(() => new Promise<{ ok: true }>(resolve => { finish = resolve }))
    await mount(choice(interaction({ send })))
    await press(roles('radio')[0]!)
    await submit()
    expect(button().disabled).toBe(true)
    await openWords()
    expect(input().disabled).toBe(true)
    expect(roles('radio').every(row => state(row).disabled)).toBe(true)
    await submit()
    expect(send).toHaveBeenCalledTimes(1)
    await renderer.act(() => finish({ ok: true }))
  })
  it.each([404, 409, 410, 400, 500])('handles server status %s inside the block', async status => {
    await mount(choice(interaction({ send: vi.fn(() => Promise.resolve({ ok: false, status })) })))
    await press(roles('radio')[0]!)
    await submit()
    if (status === 400 || status === 500) {
      expect(content()).toContain(status === 400 ? words.invalid : words.error)
      expect(state(roles('radio')[0]!).checked).toBe(true)
      expect(button().disabled).toBe(false)
    } else expect(content()).toContain(status === 409 ? words.alreadyAnswered : words.closed)
  })
  it('closes when a later message exists and moves no focus', async () => {
    const focus = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent')
    const context = interaction()
    await mount(choice(context))
    await renderer.act(() => tree.update(choice(context, false, true)))
    await __nextTask()
    expect(focus).not.toHaveBeenCalled()
    focus.mockRestore()
    expect(content()).toContain(words.closed)
    expect(tree.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityLiveRegion === 'polite')).toHaveLength(0)
    expect(roles('radio')).toHaveLength(0)
  })
  it('keeps the offline selection and disables a choice at quota', async () => {
    const context = interaction()
    await mount(choice(context))
    await press(roles('radio')[1]!)
    await renderer.act(() => tree.update(choice({ ...context, isOnline: false })))
    expect(content()).toContain(words.offline)
    expect(state(roles('radio')[1]!).checked).toBe(true)
    expect(button().disabled).toBe(true)
    await renderer.act(() => tree.update(choice({ ...context, atMessageLimit: true })))
    expect(content()).toContain('Você usou suas 5 mensagens de hoje.')
    expect(button().disabled).toBe(true)
  })
  it('reviews exactly the selected proposed items at quota', async () => {
    const context = interaction({ atMessageLimit: true })
    await mount(<PickListBlock block={pickListBlockFixture} interaction={context} />)
    const picked = () => roles('checkbox').filter(row => state(row).checked)
    expect(roles('checkbox')).toHaveLength(4)
    await press(roles('checkbox')[0]!)
    await press(roles('checkbox')[2]!)
    expect(picked()).toHaveLength(2)
    expect(button().disabled).toBe(false)
    await submit()
    expect(context.send).toHaveBeenCalledExactlyOnceWith({ kind: 'pickList', answer: { blockId: pickListBlockFixture.blockId, selectedIds: ['1', '3'] }, labels: [pickListBlockFixture.items[0]!.label, pickListBlockFixture.items[2]!.label] })
  })
  it('labels and caps a free answer', async () => {
    const context = interaction()
    await mount(choice(context))
    await openWords()
    expect(input().maxLength).toBe(500)
    expect(input().label).toBe(words.freeText)
    await typeWords('Outro horário')
    await submit()
    expect(context.send).toHaveBeenCalledWith(expect.objectContaining({ answer: { blockId: choiceBlockFixture.blockId, selectedIds: [], freeText: 'Outro horário' } }))
  })
})

it('keeps the label and detail of a pressed pick row in the text colour, with no fill behind them', async () => {
  await mount(<PickListBlock block={pickListBlockFixture} interaction={interaction()} />)
  const row = () => roles('checkbox')[0]!
  await renderer.act(() => { (row().props.onPressIn as () => void)() })
  const tokens = createTokensV2()
  const texts = rowTexts(row())
  expect(texts).toHaveLength(2)
  for (const text of texts) {
    const style = StyleSheet.flatten(text.props.style) as { color: string; opacity?: number }
    expect(style.opacity ?? 1).not.toBe(0)
    expect(controlContrast(style.color, tokens.bg, [tokens.bg]).graphic).toBeGreaterThanOrEqual(3)
  }
  expect(StyleSheet.flatten(row().props.style as StyleProp<TextStyle>).backgroundColor).toBeUndefined()
})

it.each(['single', 'multi', 'pickList'])('announces one acting reason outside Android %s controls', async kind => {
  let finish!: (value: { ok: true }) => void
  const context = interaction({ send: vi.fn(() => new Promise<{ ok: true }>(resolve => { finish = resolve })) })
  await mount(kind === 'pickList' ? <PickListBlock block={pickListBlockFixture} interaction={context} /> : choice(context, kind === 'multi'))
  await press(roles(kind === 'single' ? 'radio' : 'checkbox')[0]!)
  await submit()
  const live = tree.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityLiveRegion === 'polite')
  expect(live).toHaveLength(1)
  expect(live[0]!.findAll(node => ['radio', 'checkbox', 'button'].includes(node.props.accessibilityRole as string))).toHaveLength(0)
  expect(live[0]!.props.children).toBe(kind === 'pickList' ? 'Preparando a prévia' : words.acting)
  expect(tree.root.findAll(node => node.props.importantForAccessibility === 'no-hide-descendants'
    && node.findAll(child => child === live[0]).length > 0)).toHaveLength(0)
  await renderer.act(() => finish({ ok: true }))
  expect(tree.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityLiveRegion === 'polite')).toHaveLength(0)
})

it('draws a picked row with a check in its circle and keeps its name in the same colour', async () => {
  await mount(<PickListBlock block={pickListBlockFixture} interaction={interaction()} />)
  const row = () => roles('checkbox')[0]!
  const color = () => (StyleSheet.flatten(rowTexts(row())[0]!.props.style) as TextStyle).color
  const before = color()
  expect(row().findAll(node => node.type === Check)).toHaveLength(0)
  await press(row())
  expect(row().findAll(node => node.type === Check)).toHaveLength(1)
  expect(color()).toBe(before)
})

it.each([false, true])('keeps the action glyph on the control foreground, disabled %s', async disabled => {
  const tokens = createTokensV2()
  await mount(<Button variant="secondary" disabled={disabled} leadingIcon={<ArrowUp color={tokens.fg1} />}>{words.submit}</Button>)
  const icon = tree.root.findAll(node => node.type === ArrowUp)[0]!
  const label = tree.root.findAll(node => String(node.type) === 'Text' && node.props.children === words.submit)[0]!
  const foreground = (StyleSheet.flatten(label.props.style) as TextStyle).color
  expect(icon.props.color).toBe(foreground)
})

it.each(['offline', 'limit'])('shows the current Android %s reason after failure', async reason => {
  const context = interaction({ send: vi.fn(() => Promise.resolve({ ok: false, status: 500 })) })
  await mount(choice(context))
  await press(roles('radio')[0]!)
  await submit()
  expect(content()).toContain(words.error)
  if (reason === 'limit') await press(roles('radio')[1]!)
  await renderer.act(() => tree.update(choice({ ...context, isOnline: reason !== 'offline', atMessageLimit: reason === 'limit' })))
  expect(content()).toContain(reason === 'offline' ? words.offline : 'Você usou suas 5 mensagens de hoje.')
  expect(roles('alert')).toHaveLength(0)
})

it('shows a full pick-list habit name without a cut before selecting it', async () => {
  await mount(<PickListBlock block={pickListBlockFixture} interaction={interaction()} />)
  const row = () => roles('checkbox')[0]!
  const name = rowTexts(row()).find(node => pickListBlockFixture.items[0]!.label.endsWith(String(node.props.children)))!
  expect(name.props.numberOfLines).toBeUndefined()
  expect(state(row()).checked).toBe(false)
  await press(row())
  expect(state(row()).checked).toBe(true)
})

it('enables only the unchanged answer after a lost reply and a limit refresh', async () => {
  const send = vi.fn().mockResolvedValueOnce({ ok: false, status: null }).mockResolvedValueOnce({ ok: true })
  const context = interaction({ send })
  await mount(choice(context))
  await press(roles('radio')[2]!)
  await typeWords('After work')
  await submit()
  await renderer.act(() => tree.update(choice({ ...context, atMessageLimit: true })))
  expect(button().disabled).toBe(false)
  expect(content()).toContain(words.error)
  await typeWords('Before work')
  expect(button().disabled).toBe(true)
  await typeWords('After work')
  await submit()
  expect(send).toHaveBeenCalledTimes(2)
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0])
  expect(content()).toContain(`Você escolheu ${choiceBlockFixture.options[2]!.label} e After work`)
})

const iconButtons = () => tree.root.findAll(node => node.type === IconButton) as (ReactTestInstance & { props: React.ComponentProps<typeof IconButton> })[]
const closeButton = (label = pt.chat.question.close) => iconButtons().find(node => node.props.label === label) ?? tree.root.findAll(node => node.type === Button && node.props.variant === 'ghost' && node.props.children === (label === en.chat.question.close ? en.chat.question.skip : pt.chat.question.skip))[0]

it.each(['en', 'pt-BR'] as const)('closes a choice card with the X in %s, shows Lock, announces the closed line and focuses the composer', async locale => {
  await i18n.changeLanguage(locale)
  const copy = locale === 'en' ? en : pt
  const announce = vi.spyOn(AccessibilityInfo, 'announceForAccessibility')
  const focusNode = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent')
  const composer = { current: { focus: vi.fn() } as unknown as TextInput }
  const unregister = registerComposerInput(composer)
  const close = vi.fn(() => Promise.resolve({ ok: true as const }))
  const context = interaction({ close })
  await mount(<ChoiceBlock block={choiceBlockFixture} interaction={context} />)
  const control = closeButton(copy.chat.question.close)
  expect(control).toBeDefined()
  await renderer.act(async () => { ((control!.props.onPress ?? control!.props.onClick) as (() => void) | undefined)?.(); await Promise.resolve() })
  expect(close).toHaveBeenCalledExactlyOnceWith(choiceBlockFixture.blockId)
  expect(context.send).not.toHaveBeenCalled()
  expect(content()).toContain(copy.chat.choice.closed)
  expect(tree.root.findAll(node => node.type === Lock)).toHaveLength(1)
  expect(closeButton(copy.chat.question.close)).toBeUndefined()
  expect(composer.current.focus).toHaveBeenCalledTimes(1)
  expect(announce).toHaveBeenCalledWith(copy.chat.choice.closed)
  await __nextTask()
  expect(focusNode).not.toHaveBeenCalled()
  unregister()
  announce.mockRestore()
  focusNode.mockRestore()
})

it('reopens the Android choice card with its selection and error when close fails', async () => {
  await mount(choice(interaction({ close: vi.fn(() => Promise.resolve({ ok: false as const, status: 500 })) })))
  await press(roles('radio')[1]!)
  const control = closeButton()
  expect(control).toBeDefined()
  await renderer.act(async () => { ((control!.props.onPress ?? control!.props.onClick) as (() => void) | undefined)?.(); await Promise.resolve() })
  expect(closeButton()).toBeDefined()
  expect(state(roles('radio')[1]!).checked).toBe(true)
  expect(content()).toContain(words.error)
})

it('shows no X without close or on a pick list, and disables it offline and while acting', async () => {
  await mount(choice())
  expect(closeButton()).toBeUndefined()
  await renderer.act(() => tree.update(<PickListBlock block={pickListBlockFixture} interaction={interaction({ close: vi.fn() })} />))
  expect(closeButton()).toBeUndefined()
  await renderer.act(() => tree.update(choice(interaction({ isOnline: false, close: vi.fn() }))))
  expect(closeButton()).toBeDefined()
  expect(closeButton()!.props.disabled).toBe(true)
  await renderer.act(() => tree.unmount())
  await mount(choice(interaction({ close: vi.fn(), send: vi.fn(() => new Promise<never>(() => undefined)) })))
  expect(closeButton()).toBeDefined()
  expect(closeButton()!.props.disabled).toBe(false)
  await press(roles('radio')[0]!)
  await submit()
  expect(closeButton()!.props.disabled).toBe(true)
})

it('renders closedAtUtc closed and closes an open card when a reply is typed in the composer', async () => {
  const focusNode = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent')
  const close = vi.fn(() => Promise.resolve({ ok: true as const }))
  await mount(<ChoiceBlock block={{ ...choiceBlockFixture, closedAtUtc: '2026-11-27T10:00:00Z' }} interaction={interaction({ close })} />)
  expect(content()).toContain(words.closed)
  expect(tree.root.findAll(node => node.type === Lock)).toHaveLength(1)
  expect(closeButton()).toBeUndefined()
  expect(roles('radio')).toHaveLength(0)
  await __nextTask()
  expect(focusNode).not.toHaveBeenCalled()
  await renderer.act(() => tree.unmount())

  const context = interaction({ close })
  await mount(choice(context, false, false))
  expect(closeButton()).toBeDefined()
  await renderer.act(() => tree.update(choice(context, false, true)))
  expect(closeButton()).toBeUndefined()
  expect(content()).toContain(words.closed)
  expect(tree.root.findAll(node => node.type === Lock)).toHaveLength(1)
  expect(close).not.toHaveBeenCalled()
  await __nextTask()
  expect(focusNode).not.toHaveBeenCalled()
  focusNode.mockRestore()
})

it('sends the Android focus event for the closed line in a later task when the saved answer draws it before its own send resolves', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const focus = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent')
  let finish!: (value: { ok: true }) => void
  const context = interaction({ send: vi.fn<BlockAnswerInteraction['send']>(() => new Promise(resolve => { finish = resolve })) })
  await mount(choice(context))
  await press(roles('radio')[0]!)
  await submit()
  await renderer.act(() => tree.update(<ChoiceBlock block={{ ...choiceBlockFixture, multiSelect: false }} interaction={context} savedAnswer={{ text: 'Resposta salva', answered: true }} />))
  await renderer.act(async () => { finish({ ok: true }); await Promise.resolve() })
  expect(focus).not.toHaveBeenCalled()
  vi.runOnlyPendingTimers()
  vi.useRealTimers()
  expect(focus).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'focus')
  expect(__getEventHost(focus.mock.calls[0]![0])?.props.accessibilityLabel).toBe('Resposta salva')
})
