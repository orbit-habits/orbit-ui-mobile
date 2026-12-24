import { afterEach, expect, it, vi } from 'vitest'
import { AccessibilityInfo, StyleSheet, type StyleProp, type TextStyle } from 'react-native'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import { questionBlockFixture as block } from '@orbit/shared/test-support/chat-fixtures'
import type { BlockAnswerInteraction } from '@orbit/shared/chat'
import { QuestionBlock } from '@/components/chat/question-block'
import { kitType } from '@/lib/theme'
import { controlName } from '@/__tests__/support/react-test-renderer'
import { __getEventHost, __nextTask } from '@/__tests__/support/focus-event'

vi.unmock('react-i18next')
const renderer = require('react-test-renderer') as typeof import('react-test-renderer')
let tree: (ReactTestRenderer & { unmount: () => void }) | undefined
afterEach(() => tree?.unmount())
const interaction = (): BlockAnswerInteraction => ({ isOnline: true, isSending: false, atMessageLimit: false, allowance: 5, send: vi.fn(() => Promise.resolve({ ok: true as const })) })
async function mount() { await renderer.act(() => { tree = renderer.create(<QuestionBlock block={block} interaction={interaction()} />) }) }
const optionCards = () => tree!.root.findAll(node => typeof node.type === 'string' && (node.props.accessibilityRole === 'radio' || node.props.accessibilityRole === 'checkbox')) as (ReactTestInstance & { props: { accessibilityLabel: string; accessibilityState: { checked: boolean }; onPress: () => void } })[]

const control = (label: string) => tree!.root.findAll(node => typeof node.type === 'string' && typeof node.props.onPress === 'function' && controlName(node) === label)[0] as (ReactTestInstance & { props: { onPress: () => void; disabled?: boolean } }) | undefined
const oneQuestion = { ...block, questions: block.questions.slice(0, 1) }
const prompts = () => tree!.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityRole === 'header').map(node => node.props.children as string)
const texts = () => tree!.root.findAll(node => typeof node.type === 'string' && typeof node.props.children === 'string').map(node => node.props.children as string)

it('renders the single-choice and yes or no questions as quick options, moves on after a press, and keeps the answer on the way back', async () => {
  await mount()
  const morning = optionCards().find(card => /Morning/.test(card.props.accessibilityLabel))!
  expect(morning).toBeDefined()
  await renderer.act(() => morning.props.onPress())
  expect(prompts()).toContain('Which activities?')
  expect(optionCards().some(card => /Morning/.test(card.props.accessibilityLabel))).toBe(false)
  await renderer.act(() => control('chat.question.previous')!.props.onPress())
  const selected = optionCards().filter(card => card.props.accessibilityState.checked)
  expect(selected).toHaveLength(1)
  expect(selected[0]!.props.accessibilityLabel).toMatch(/Morning/)
})

it('shows one question in view with its position and moves with the previous and next controls', async () => {
  await mount()
  const captions = () => texts().filter(text => text.includes('chat.choice.position'))
  expect(captions()).toHaveLength(1)
  expect(captions()[0]!.split(' · ').filter(part => part === 'chat.choice.position')).toHaveLength(2)
  expect(texts().some(text => text.includes('chat.question.progress'))).toBe(false)
  expect(control('chat.question.previous')).toBeUndefined()
  expect(prompts()).toEqual(['When?'])
  await renderer.act(() => control('chat.question.next')!.props.onPress())
  expect(prompts()).toEqual(['Which activities?'])
  expect(texts()).not.toContain('When?')
  expect(control('chat.question.previous')).toBeDefined()
})

it('keeps a block of one question whole, with the answer word and no previous or next control', async () => {
  await renderer.act(() => { tree = renderer.create(<QuestionBlock block={oneQuestion} interaction={interaction()} />) })
  expect(control('chat.question.next')).toBeUndefined()
  expect(control('chat.question.previous')).toBeUndefined()
  expect(control('chat.choice.submit')).toBeDefined()
  expect(prompts()).toEqual(['When?'])
  expect(texts().some(text => text.includes('chat.question.progress'))).toBe(true)
})

it('names the recommended option in its label and sets the note in the note type', async () => {
  await mount()
  const note = tree!.root.findAll(node => typeof node.type === 'string' && node.props.children === 'chat.placement.recommended')[0]!
  expect(StyleSheet.flatten(note.props.style as StyleProp<TextStyle>)).toMatchObject({ fontSize: kitType.note.fontSize, lineHeight: kitType.note.lineHeight })
  expect(optionCards().some(card => card.props.accessibilityLabel.endsWith(', chat.placement.recommended'))).toBe(true)
})

it('moves screen reader focus to the new question after a quick option answer advances, and announces the position', async () => {
  const focus = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {})
  try {
    await mount()
    await __nextTask()
    expect(focus).not.toHaveBeenCalled()
    const position = tree!.root.findAll(node => typeof node.type === 'string' && typeof node.props.children === 'string' && node.props.children.includes('chat.choice.position'))
    expect(position).toHaveLength(1)
    expect(position[0]!.props.accessibilityLiveRegion).toBe('polite')
    await renderer.act(() => optionCards().find(card => /Morning/.test(card.props.accessibilityLabel))!.props.onPress())
    expect(prompts()).toEqual(['Which activities?'])
    expect(focus).not.toHaveBeenCalled()
    await __nextTask()
    expect(focus).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'focus')
    expect(__getEventHost(focus.mock.calls[0]![0])).toMatchObject({ name: 'Text', children: 'Which activities?' })
  } finally { focus.mockRestore() }
})

it('moves screen reader focus after the previous and the next control, and keeps it where it is for a block of one question', async () => {
  const focus = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {})
  try {
    await mount()
    await renderer.act(() => control('chat.question.next')!.props.onPress())
    await __nextTask()
    expect(focus).toHaveBeenCalledTimes(1)
    await renderer.act(() => control('chat.question.previous')!.props.onPress())
    await __nextTask()
    expect(focus).toHaveBeenCalledTimes(2)
    tree!.unmount()
    focus.mockClear()
    await renderer.act(() => { tree = renderer.create(<QuestionBlock block={oneQuestion} interaction={interaction()} />) })
    await __nextTask()
    expect(focus).not.toHaveBeenCalled()
  } finally { focus.mockRestore() }
})

it('does not move screen reader focus when the block draws again with the same question in view', async () => {
  const focus = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {})
  try {
    await mount()
    await __nextTask()
    await renderer.act(() => { tree!.update(<QuestionBlock block={block} interaction={interaction()} />) })
    expect(optionCards().length).toBeGreaterThan(0)
    await renderer.act(() => { tree!.update(<QuestionBlock block={{ ...block }} interaction={interaction()} />) })
    await __nextTask()
    expect(focus).not.toHaveBeenCalled()
  } finally { focus.mockRestore() }
})

it('names the node that takes screen reader focus with the prompt of the question in view, also when question 1 of an untitled block returns', async () => {
  const taken: unknown[] = []
  const focus = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation((handle) => { taken.push(handle) })
  const focused = () => __getEventHost(taken.at(-1))
  try {
    await renderer.act(() => { tree = renderer.create(<QuestionBlock block={{ ...block, title: undefined }} interaction={interaction()} />) })
    await renderer.act(() => control('chat.question.next')!.props.onPress())
    await __nextTask()
    expect(focused()).toMatchObject({ name: 'Text', children: 'Which activities?' })
    await renderer.act(() => control('chat.question.previous')!.props.onPress())
    await __nextTask()
    expect(taken).toHaveLength(2)
    expect(focused()).toMatchObject({ name: 'Text', children: 'When?' })
  } finally { focus.mockRestore() }
})
