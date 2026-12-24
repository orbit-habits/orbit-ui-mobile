import { afterEach, expect, it, vi } from 'vitest'
import { AccessibilityInfo, type TextInput } from 'react-native'
import type { ComponentProps } from 'react'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import { questionBlockFixture } from '@orbit/shared/test-support/chat-fixtures'
import type { BlockAnswerInteraction, QuestionBlockProps } from '@orbit/shared/chat'
import { questionBlockSchema } from '@orbit/shared/types/question-block'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { QuestionBlock } from '@/components/chat/question-block'
import { PillButton } from '@/components/ui/pill-button'
import { registerComposerInput } from '@/lib/composer-focus'
import { i18n } from '@/lib/i18n'

vi.unmock('react-i18next')
const renderer = require('react-test-renderer') as typeof import('react-test-renderer')
const block = questionBlockSchema.parse({ ...questionBlockFixture, questions: questionBlockFixture.questions.filter(question => question.type === 'yesNo') })
let tree: ReactTestRenderer & { toJSON: () => unknown; unmount: () => void }
const interaction = (overrides: Partial<BlockAnswerInteraction> = {}): BlockAnswerInteraction => ({ isOnline: true, isSending: false, atMessageLimit: false, allowance: 5, send: vi.fn(() => Promise.resolve({ ok: true as const })), close: vi.fn(() => Promise.resolve({ ok: true as const })), ...overrides })
async function mount(props: Partial<QuestionBlockProps> = {}) { await renderer.act(() => { tree = renderer.create(<QuestionBlock block={block} interaction={interaction()} {...props} />) }) }
const pillButtons = () => tree.root.findAll(node => node.type === PillButton) as (ReactTestInstance & { props: ComponentProps<typeof PillButton> })[]
const closeButton = (label = en.chat.question.skip) => pillButtons().find(node => node.props.children === label)
const text = () => JSON.stringify(tree.toJSON())
afterEach(async () => { await renderer.act(() => tree.unmount()); await i18n.changeLanguage('en'); vi.restoreAllMocks() })

it.each(['en', 'pt-BR'])('closes the card with the Skip word in %s, announces the closed line and focuses the composer', async locale => {
  await i18n.changeLanguage(locale)
  const words = locale === 'en' ? en : pt
  const announce = vi.spyOn(AccessibilityInfo, 'announceForAccessibility')
  const composer = { current: { focus: vi.fn() } as unknown as TextInput }
  const unregister = registerComposerInput(composer)
  const close = vi.fn(() => Promise.resolve({ ok: true as const }))
  await mount({ interaction: interaction({ close }) })
  await renderer.act(async () => { (closeButton(words.chat.question.skip)!.props.onPress as (() => void) | undefined)?.(); await Promise.resolve() })
  expect(close).toHaveBeenCalledExactlyOnceWith(block.blockId)
  expect(text()).toContain(words.chat.choice.closed)
  expect(closeButton(words.chat.question.skip)).toBeUndefined()
  expect(composer.current.focus).toHaveBeenCalledTimes(1)
  expect(announce).toHaveBeenCalledWith(words.chat.choice.closed)
  unregister()
})
it('reopens the card with the error when the close request fails', async () => {
  await mount({ interaction: interaction({ close: vi.fn(() => Promise.resolve({ ok: false as const, status: 500 })) }) })
  await renderer.act(async () => { (closeButton()!.props.onPress as (() => void) | undefined)?.(); await Promise.resolve() })
  expect(closeButton()).toBeDefined()
  expect(text()).toContain(en.chat.choice.error)
})
it('shows no Skip word without a close request and disables it offline and while the block acts', async () => {
  await mount({ interaction: interaction({ close: undefined }) })
  expect(closeButton()).toBeUndefined()
  await renderer.act(() => tree.unmount())
  await mount({ interaction: interaction({ isOnline: false }) })
  expect(closeButton()!.props.disabled).toBe(true)
  await renderer.act(() => tree.unmount())
  await mount({ interaction: interaction({ send: vi.fn(() => new Promise<never>(() => undefined)) }) })
  expect(closeButton()!.props.disabled).toBe(false)
  const no = tree.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityRole === 'radio' && String(node.props.accessibilityLabel).startsWith(en.common.no))[0]!
  await renderer.act(() => (no.props.onPress as () => void)())
  const submit = pillButtons().find(node => node.props.children === en.chat.choice.submit)!
  await renderer.act(async () => { (submit.props.onPress as (() => void) | undefined)?.(); await Promise.resolve() })
  expect(closeButton()!.props.disabled).toBe(true)
})
