import { __focusHost, __getFocusedNativeTag, __getNativeHost, __setWindowDimensions } from '@/test-mocks/react-native'
import { __getEventHost, __nextTask } from '@/__tests__/support/focus-event'
import { measureProfileRow } from '@/__tests__/support/profile-row-geometry'
import { trackTouch } from '@/__tests__/support/track-touch'
import { afterEach, expect, it, vi } from 'vitest'
import { AccessibilityInfo, StyleSheet, Text, TextInput, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import type { ComponentProps } from 'react'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import { choiceBlockFixture, pickListBlockFixture, questionBlockFixture as block, questionAnswersFixture } from '@orbit/shared/test-support/chat-fixtures'
import type { BlockAnswerInteraction, QuestionBlockProps } from '@orbit/shared/chat'
import { questionBlockSchema } from '@orbit/shared/types/question-block'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { QuestionBlock } from '@/components/chat/question-block'
import { ChoiceBlock } from '@/components/chat/choice-block'
import { PickListBlock } from '@/components/chat/pick-list-block'
import { Input } from '@/components/ui/input'
import { IconButton } from '@/components/ui/icon-button'
import { Button } from '@/components/ui/pill-button'
import { i18n } from '@/lib/i18n'
import { createTokensV2, getRuntimeTheme } from '@/lib/theme'

vi.unmock('react-i18next')
const renderer = require('react-test-renderer') as typeof import('react-test-renderer')
type NativeNode = ReactTestInstance & { props: {
  accessibilityLabel?: string
  accessibilityState: { checked: boolean; disabled?: boolean }
  accessibilityValue: { now: number; text: string }
  onPress: () => void
  onLayout: (event: { nativeEvent: { layout: { width: number } } }) => void
  onAccessibilityAction: (event: { nativeEvent: { actionName: string } }) => void
  onKeyDown: (event: { nativeEvent: { key: string } }) => void
} }
let tree: ReactTestRenderer & { toJSON: () => unknown; unmount: () => void }
const sliderTouch = () => trackTouch(tree.root, roles('slider')[0]!.props.accessibilityLabel!)
const interaction = (overrides: Partial<BlockAnswerInteraction> = {}): BlockAnswerInteraction => ({ isOnline: true, isSending: false, atMessageLimit: false, allowance: 5, send: vi.fn(() => Promise.resolve({ ok: true as const })), ...overrides })
async function mount(props: Partial<QuestionBlockProps> = {}) { await renderer.act(() => { tree = renderer.create(<QuestionBlock block={block} interaction={interaction()} {...props} />) }) }
function roles(role: string) { return tree.root.findAll(node => typeof node.type === 'string' && (node.props.accessibilityRole === role || node.props.role === role)) as NativeNode[] }
const text = () => JSON.stringify(tree.toJSON())
const inputs = () => tree.root.findAll(node => node.type === Input) as (ReactTestInstance & { props: ComponentProps<typeof Input> })[]
const button = () => (tree.root.findAll(node => node.type === Button && node.props.variant !== 'ghost')[0]! as ReactTestInstance & { props: ComponentProps<typeof Button> })
async function press(node: ReactTestInstance) { await renderer.act(() => ((node.props.onPress ?? node.props.onClick) as () => void)()) }
const heading = () => tree.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityRole === 'header')[0]?.props.children as string | undefined
const prompts = block.questions.map(question => question.prompt)
async function show(id: string) {
  const target = block.questions.findIndex(question => question.id === id)
  for (let step = 0; step < prompts.length; step += 1) {
    const at = prompts.indexOf(String(heading()))
    if (at === target) return
    const control = at < target
      ? tree.root.findAll(node => node.type === Button && node.props.children === i18n.t('chat.question.next'))[0]
      : tree.root.findAll(node => node.type === IconButton && node.props.label === i18n.t('chat.question.previous'))[0]
    await press(control!)
  }
  throw new Error('the question ' + id + ' is not in reach')
}
async function submit() {
  for (let step = 0; step < prompts.length; step += 1) {
    const next = tree.root.findAll(node => node.type === Button && node.props.children === i18n.t('chat.question.next'))[0]
    if (!next) break
    await press(next)
  }
  await renderer.act(async () => { button().props.onPress?.({} as never); await Promise.resolve() }) }
async function typeWords(value: string) {
  if (!inputs()[0]) await press(tree.root.findAll(node => node.type === Button && node.props.children === i18n.t('chat.choice.freeText'))[0]!)
  await renderer.act(() => inputs()[0]!.props.onChange(value))
}
async function complete() {
  await show('time')
  await press(roles('radio').find(node => node.props.accessibilityLabel?.startsWith('Morning'))!)
  await show('activities')
  await press(roles('checkbox').find(node => node.props.accessibilityLabel === 'Walking')!)
  await press(roles('checkbox').find(node => node.props.accessibilityLabel === 'Reading')!)
  await typeWords('Swimming')
  await show('energy')
  await press(roles('radio').find(node => node.props.accessibilityLabel === '3')!)
  await show('duration')
  await renderer.act(() => roles('slider')[0]!.props.onLayout({ nativeEvent: { layout: { width: 248 } } }))
  await renderer.act(() => sliderTouch().press.onDeactivate!({ x: 124, canceled: false }))
  await show('reminder')
  await press(roles('radio').find(node => node.props.accessibilityLabel?.startsWith(en.common.no))!)
}
afterEach(async () => { await renderer.act(() => tree.unmount()); await i18n.changeLanguage('en'); __setWindowDimensions({ width: 412, height: 915, scale: 1, fontScale: 1 }); vi.restoreAllMocks() })

it.each(['en', 'pt-BR'])('shows one question at a time with its own controls and its position in %s', async locale => {
  await i18n.changeLanguage(locale)
  await mount()
  const next = locale === 'en' ? en.chat.question.next : pt.chat.question.next
  expect(heading()).toBe('When?')
  expect(roles('radio').length).toBeGreaterThanOrEqual(2)
  expect(roles('radio').every(node => !node.props.accessibilityState.checked)).toBe(true)
  expect(text()).toContain(locale === 'en' ? en.chat.placement.recommended : pt.chat.placement.recommended)
  expect(tree.root.findAll(node => node.type === Button && node.props.children === next)).toHaveLength(1)
  await show('activities')
  expect(roles('checkbox')).toHaveLength(2)
  await show('energy')
  expect(roles('radio')).toHaveLength(5)
  expect(text()).toContain('Low')
  expect(text()).toContain('High')
  await show('duration')
  expect(roles('slider')).toHaveLength(1)
  await show('reminder')
  expect(roles('radio')).toHaveLength(2)
  expect(tree.root.findAll(node => node.type === Button && node.props.children === next)).toHaveLength(0)
  expect(button().props.children).toBe(locale === 'en' ? en.chat.choice.submit : pt.chat.choice.submit)
})
it('shows the required hint, returns to the first missing question and makes no request', async () => {
  const focus = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent')
  const context = interaction()
  await mount({ interaction: context })
  await submit()
  expect(heading()).toBe('When?')
  expect(tree.root.findAll(node => node.type === Text).filter(node => node.props.children === en.chat.question.required)).toHaveLength(1)
  expect(context.send).not.toHaveBeenCalled()
  await __nextTask()
  expect(focus).toHaveBeenCalled()
  const first = focus.mock.calls.length
  await submit()
  await __nextTask()
  expect(focus.mock.calls.length).toBeGreaterThan(first)
})
it('submits every typed value once, including false and zero, and locks with chosen answers', async () => {
  const context = interaction()
  await mount({ interaction: context })
  await complete()
  await show('reminder')
  expect(button().props.disabled).toBeFalsy()
  await submit()
  expect(context.send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'question', answer: { blockId: block.blockId, selectedIds: [], answers: questionAnswersFixture } }))
  expect(roles('slider')).toHaveLength(0)
  expect(text()).toContain('You chose Morning, Walking, Reading, Swimming, 3, 0 hours, and No')
  expect(text()).toContain(block.title)
})
it('uses primitive accessibility adjustments, native keyboard input and touch dragging on decimal steps', async () => {
  await mount()
  await show('duration')
  await renderer.act(() => roles('slider')[0]!.props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }))
  expect(roles('slider')[0]!.props.accessibilityValue).toMatchObject({ now: -0.2, text: '-0.2 hours' })
  await renderer.act(() => roles('slider')[0]!.props.onKeyDown({ nativeEvent: { key: 'ArrowLeft' } }))
  expect(roles('slider')[0]!.props.accessibilityValue.now).toBeCloseTo(-0.3)
  await renderer.act(() => roles('slider')[0]!.props.onLayout({ nativeEvent: { layout: { width: 248 } } }))
  await renderer.act(() => sliderTouch().drag.onUpdate!({ x: 224 }))
  expect(roles('slider')[0]!.props.accessibilityValue.now).toBeCloseTo(0.3)
})
it.each(['keyboard', 'accessibility'])('steps an offset decimal slider in both directions using %s', async mode => {
  const supplied = questionBlockSchema.parse({ ...block, questions: [{ ...block.questions[3], min: 0.05, max: 0.25, step: 0.1 }] })
  await mount({ block: supplied })
  const expectValue = (value: number) => {
    expect(roles('slider')[0]!.props).toMatchObject({
      accessibilityValue: { min: 0.05, max: 0.25, now: value, text: `${value} hours` },
      'aria-valuenow': value, 'aria-valuemin': 0.05, 'aria-valuemax': 0.25,
    })
  }
  expectValue(0.05)
  for (const [increment, value] of [[true, 0.15], [true, 0.25], [true, 0.25], [false, 0.15], [false, 0.05], [false, 0.05]] as const) {
    await renderer.act(() => {
      const slider = roles('slider')[0]!
      if (mode === 'keyboard') slider.props.onKeyDown({ nativeEvent: { key: increment ? 'ArrowRight' : 'ArrowLeft' } })
      else slider.props.onAccessibilityAction({ nativeEvent: { actionName: increment ? 'increment' : 'decrement' } })
    })
    expectValue(value)
  }
})
it('formats Android slider limits, selection, announcements and submitted summary in pt-BR', async () => {
  await i18n.changeLanguage('pt-BR')
  const context = interaction()
  const supplied = questionBlockSchema.parse({ ...block, questions: [{ ...block.questions[3], min: 0.05, max: 0.25, step: 0.1 }] })
  await mount({ block: supplied, interaction: context })
  const labels = () => tree.root.findAll(node => node.type === Text).map(node => node.props.children)
  expect(labels()).toContain('0,05 hours / 0,25 hours')
  expect(roles('slider')[0]!.props.accessibilityValue.text).toBe('0,05 hours')
  await renderer.act(() => roles('slider')[0]!.props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }))
  expect(labels()).toContain('0,15 hours')
  expect(roles('slider')[0]!.props.accessibilityValue).toMatchObject({ now: 0.15, text: '0,15 hours' })
  await submit()
  expect(context.send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ labels: ['0,15 hours'], answer: { blockId: block.blockId, selectedIds: [], answers: [{ questionId: 'duration', number: 0.15 }] } }))
  expect(roles('slider')).toHaveLength(0)
  expect(text()).toContain('0,15 hours')
  expect(text()).toContain('How long?')
  expect(text()).not.toContain('How long?:')
})
it('marks the chosen scale answer with a dot and keeps every scale target at 44 or more', async () => {
  await mount()
  await show('energy')
  const scale = () => roles('radio').find(node => node.props.accessibilityLabel === '3')!
  expect(scale().props.accessibilityState.checked).toBe(false)
  await press(scale())
  expect(scale().props.accessibilityState.checked).toBe(true)
  expect(roles('radio').filter(node => node.props.accessibilityState.checked)).toHaveLength(1)
  const layout = measureProfileRow(tree.toJSON() as Parameters<typeof measureProfileRow>[0], 380, 1)
  const targets = layout.controls.filter(control => /^[1-5]$/.test(control.accessibilityLabel ?? ''))
  expect(targets).toHaveLength(5)
  for (const target of targets) {
    expect(target.width).toBeGreaterThanOrEqual(44)
    expect(target.height).toBeGreaterThanOrEqual(44)
  }
})
it.each([false, true])('draws one focus ring on a focused scale answer in the foreground colour, never the primary, selected %s', async selected => {
  const { scheme, themeMode } = getRuntimeTheme()
  const tokens = createTokensV2(scheme, themeMode)
  await mount()
  await show('energy')
  const scale = () => roles('radio').find(node => node.props.accessibilityLabel === '3')!
  if (selected) await press(scale())
  expect(scale().props.accessibilityState.checked).toBe(selected)
  await renderer.act(() => (scale().props.onFocus as (event: { target: number; currentTarget: number }) => void)({ target: 1, currentTarget: 1 }))
  const rings = scale().findAll(() => true).filter(node => typeof node.type === 'string' && (StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>) as ViewStyle | undefined)?.outlineWidth === 2)
  expect(rings, 'the focused option draws one focus ring').toHaveLength(1)
  const ring = StyleSheet.flatten(rings[0]!.props.style as StyleProp<ViewStyle>)
  expect(ring).toMatchObject({ outlineStyle: 'solid', outlineWidth: 2 })
  expect(ring.outlineColor).toBeTypeOf('string')
  expect(ring.outlineColor).not.toBe(tokens.primary)
})
it('keeps custom text, replaces single and yes/no answers and combines multiple choice and text', async () => {
  await mount()
  await complete()
  await show('time')
  await typeWords('After work ')
  expect(inputs()[0]!.props.value).toBe('After work ')
  expect(roles('radio').filter(node => node.props.accessibilityLabel?.startsWith('Morning'))[0]!.props.accessibilityState.checked).toBe(false)
  await show('reminder')
  await typeWords('Ask me later')
  expect(roles('radio').filter(node => node.props.accessibilityLabel?.startsWith(en.common.no))[0]!.props.accessibilityState.checked).toBe(false)
})
it('disables all controls during submission and retains answers after a recoverable error', async () => {
  let finish!: (value: { ok: false; status: number }) => void
  const context = interaction({ send: vi.fn<BlockAnswerInteraction['send']>(() => new Promise(resolve => { finish = resolve })) })
  await mount({ interaction: context })
  await complete()
  await submit()
  await submit()
  expect(context.send).toHaveBeenCalledTimes(1)
  expect(inputs().every(input => input.props.disabled)).toBe(true)
  await show('duration')
  expect(roles('slider')[0]!.props.accessibilityState.disabled).toBe(true)
  await renderer.act(() => finish({ ok: false, status: 500 }))
  expect(text()).toContain(en.chat.choice.error)
  await show('reminder')
  expect(button().props.disabled).toBeFalsy()
})
it.each(['offline', 'limit', 'expired', 'saved'] as const)('keeps the Android %s guard', async mode => {
  const context = interaction({ isOnline: mode !== 'offline', atMessageLimit: mode === 'limit' })
  await mount({ interaction: context, expired: mode === 'expired', savedAnswer: mode === 'saved' ? { text: 'Saved answers', answered: true } : undefined })
  if (mode === 'expired' || mode === 'saved') expect(tree.root.findAll(node => node.type === Button)).toHaveLength(0)
  else { await show('reminder'); expect(button().props.disabled).toBe(true) }
  expect(context.send).not.toHaveBeenCalled()
})
it.each([
  { label: 'closedAtUtc', supplied: { ...block, closedAtUtc: '2026-11-27T10:00:00Z' } },
  { label: 'past expiresAtUtc', supplied: { ...block, expiresAtUtc: '2020-01-01T00:00:00Z' } },
])('mounts an Android block with $label closed without moving focus', async ({ supplied }) => {
  const focus = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent')
  let composer: { focus: () => void } | null = null
  await renderer.act(() => {
    tree = renderer.create(<><TextInput ref={node => { composer = node }} accessibilityLabel="Composer" />{null}</>)
  })
  await renderer.act(() => { composer!.focus() })
  const composerTag = __getFocusedNativeTag()
  expect(composerTag).not.toBeNull()
  await renderer.act(() => {
    tree.update(<><TextInput ref={node => { composer = node }} accessibilityLabel="Composer" /><QuestionBlock block={supplied} interaction={interaction()} /></>)
  })
  expect(text()).toContain(en.chat.choice.closed)
  expect(tree.root.findAll(node => node.type === Button)).toHaveLength(0)
  await __nextTask()
  expect(focus).not.toHaveBeenCalled()
  expect(__getFocusedNativeTag()).toBe(composerTag)
})
const closedLineEvents = (focus: { mock: { calls: unknown[][] } }) => focus.mock.calls.filter(call => __getEventHost(call[0])?.props.accessibilityLabel !== undefined)
it('moves no Android focus when a typed reply expires an open block', async () => {
  const focus = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent')
  let composer: { focus: () => void } | null = null
  const view = (expired: boolean) => <><TextInput ref={node => { composer = node }} accessibilityLabel="Composer" /><QuestionBlock block={block} interaction={interaction()} expired={expired} /></>
  await renderer.act(() => { tree = renderer.create(view(false)) })
  await renderer.act(() => { composer!.focus() })
  const composerTag = __getFocusedNativeTag()
  expect(composerTag).not.toBeNull()
  await renderer.act(() => { tree.update(view(true)) })
  expect(text()).toContain(en.chat.choice.closed)
  await __nextTask()
  expect(focus).not.toHaveBeenCalled()
  expect(__getFocusedNativeTag()).toBe(composerTag)
})
it('focuses the Android closed line after the card submits', async () => {
  const focus = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent')
  await mount()
  await complete()
  await submit()
  expect(text()).toContain('You chose')
  await __nextTask()
  expect(closedLineEvents(focus)).toHaveLength(1)
  expect(__getEventHost(closedLineEvents(focus)[0]![0])?.props.accessibilityLabel).toContain('You chose')
})
const fields = () => tree.root.findAll(node => (node.type as unknown) === 'TextInput').map(node => (node.props as { __nativeTag: number }).__nativeTag)
const settleCards = [
  { name: 'question block', ownField: true, pick: () => complete(), card: (context: BlockAnswerInteraction) => <QuestionBlock block={block} interaction={context} />, send: en.chat.choice.submit },
  { name: 'choice block', ownField: true, pick: () => press(roles('radio')[0]!), card: (context: BlockAnswerInteraction) => <ChoiceBlock block={{ ...choiceBlockFixture, allowFreeText: true }} interaction={context} />, send: en.chat.choice.submit },
  { name: 'pick list block', ownField: false, pick: () => press(roles('checkbox')[0]!), card: (context: BlockAnswerInteraction) => <PickListBlock block={pickListBlockFixture} interaction={context} />, send: en.chat.choice.review },
]
const focusCases = settleCards.flatMap(card => [
  { ...card, held: 'a field outside the card', field: 'outside', takesFocus: false },
  { ...card, held: 'no field', field: 'none', takesFocus: true },
  ...(card.ownField ? [{ ...card, held: 'its own field', field: 'own', takesFocus: true }] : []),
])
it.each(focusCases)('settles the $name with $held focused and moves Android focus to the closed line: $takesFocus', async ({ pick, card, send, field, takesFocus }) => {
  const focus = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent')
  let finish!: (value: { ok: true }) => void
  const context = interaction({ send: vi.fn<BlockAnswerInteraction['send']>(() => new Promise(resolve => { finish = resolve })) })
  await renderer.act(() => { tree = renderer.create(<>{card(context)}<TextInput accessibilityLabel="Outside" /></>) })
  await pick()
  if (field === 'own') {
    const own = tree.root.findAll(node => node.type === Button && node.props.children === i18n.t('chat.choice.freeText'))[0]
    if (own) await press(own)
    await renderer.act(() => __focusHost(fields()[0]!))
  }
  await renderer.act(async () => { const control = tree.root.findAll(node => (node.type === IconButton && node.props.label === send) || (node.type === Button && node.props.children === send))[0]!.props as { onClick?: () => void; onPress?: () => void }; (control.onPress ?? control.onClick)?.(); await Promise.resolve() })
  expect(context.send).toHaveBeenCalledTimes(1)
  if (field === 'outside') await renderer.act(() => __focusHost(fields().at(-1)!))
  const heldTag = __getFocusedNativeTag()
  expect(heldTag === null).toBe(field === 'none')
  await renderer.act(async () => { finish({ ok: true }); await Promise.resolve() })
  expect(text()).toContain('You chose')
  await __nextTask()
  if (takesFocus) {
    expect(closedLineEvents(focus)).toHaveLength(1)
    expect(__getEventHost(closedLineEvents(focus)[0]![0])?.props.accessibilityLabel).toContain('You chose')
  } else {
    expect(closedLineEvents(focus)).toHaveLength(0)
    expect(__getFocusedNativeTag()).toBe(heldTag)
  }
})
it('leaves supplied question text unclamped for large Android text', async () => {
  await mount()
  for (const node of tree.root.findAll(node => node.type === Text)) {
    const style = StyleSheet.flatten(node.props.style) as TextStyle
    if (!block.questions.some(question => question.prompt === node.props.children || (question.type === 'scale' && [question.lowLabel, question.highLabel].some(label => label === node.props.children)))) continue
    expect(node.props.numberOfLines).toBeUndefined()
    expect(style.overflow).not.toBe('hidden')
  }
})

it.each([320, 360, 384, 412, 600, 1024, 1352].flatMap(width => ['en', 'pt-BR'].flatMap(locale => [1, 2].map(scale => ({ width, locale, scale })))))('fits Android question rows at $width and scale $scale in $locale', async ({ width, locale, scale }) => {
  __setWindowDimensions({ width, height: 915, scale: 1, fontScale: scale })
  await i18n.changeLanguage(locale)
  const label = locale === 'en' ? 'Making time for a routine after work and other responsibilities' : 'Encontrar tempo para uma rotina depois do trabalho e de outros compromissos'
  const supplied = { ...block, questions: block.questions.map(question => question.type === 'singleChoice' || question.type === 'multipleChoice' ? { ...question, options: question.options.map(option => ({ ...option, label: `${option.label}: ${label}` })) } : question) }
  await mount({ block: supplied })
  const clipping = async (id: string) => {
    await show(id)
    const layout = measureProfileRow(tree.toJSON() as Parameters<typeof measureProfileRow>[0], width, scale)
    const question = supplied.questions.find(item => item.id === id)!
    const labels = question.type === 'singleChoice' || question.type === 'multipleChoice' ? question.options.map(option => option.label) : []
    for (const label of labels) {
      const found = layout.texts.find(item => item.label === label)
      expect(found, label).toBeDefined()
      expect(found!.clipped, label).toBe(false)
      expect(found!.left, label).toBeGreaterThanOrEqual(0)
      expect(found!.right, label).toBeLessThanOrEqual(width + 1)
    }
    return layout
  }
  await clipping('time')
  await clipping('activities')
  const layout = await clipping('energy')
  const targets = layout.controls.filter(control => /^[1-5]$/.test(control.accessibilityLabel ?? ''))
  expect(targets).toHaveLength(5)
  expect(new Set(targets.map(target => target.top)).size, 'all five scale answers share one row').toBe(1)
  for (const target of targets) {
    expect(target.width).toBeGreaterThanOrEqual(44)
    expect(target.height).toBeGreaterThanOrEqual(44)
    expect(target.left).toBeGreaterThanOrEqual(0)
  }
  await show('reminder')
  const last = measureProfileRow(tree.toJSON() as Parameters<typeof measureProfileRow>[0], width, scale)
  const send = last.texts.find(item => item.label === (locale === 'en' ? en.chat.choice.submit : pt.chat.choice.submit))
  expect(send, 'the send control stands on the last question').toBeDefined()
  expect(send!.clipped).toBe(false)
  expect(send!.right).toBeLessThanOrEqual(width + 1)
  expect(send!.left).toBeGreaterThanOrEqual(0)
})

it('sends the Android focus event for the closed line in a later task when the saved answer draws it before its own send resolves', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const focus = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent')
  let finish!: (value: { ok: true }) => void
  const context = interaction({ send: vi.fn<BlockAnswerInteraction['send']>(() => new Promise(resolve => { finish = resolve })) })
  await mount({ interaction: context })
  await complete()
  await submit()
  await renderer.act(() => tree.update(<QuestionBlock block={block} interaction={context} savedAnswer={{ text: 'Saved answers', answered: true }} />))
  await renderer.act(async () => { finish({ ok: true }); await Promise.resolve() })
  expect(closedLineEvents(focus)).toHaveLength(0)
  vi.runOnlyPendingTimers()
  vi.useRealTimers()
  expect(closedLineEvents(focus)).toHaveLength(1)
  expect(closedLineEvents(focus)[0]![1]).toBe('focus')
  expect(__getEventHost(closedLineEvents(focus)[0]![0])?.props.accessibilityLabel).toBe('Saved answers')
})
