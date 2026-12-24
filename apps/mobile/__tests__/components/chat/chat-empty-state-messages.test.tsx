import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { I18nextProvider } from 'react-i18next'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChatEmptyState } from '@/components/chat/chat-empty-state'
import { i18n } from '@/lib/i18n'

vi.unmock('react-i18next')

const TestRenderer = require('react-test-renderer')

async function renderEmptyState(locale: 'en' | 'pt-BR', title: string, line?: string) {
  await i18n.changeLanguage(locale)
  let tree: any
  TestRenderer.act(() => {
    tree = TestRenderer.create(<I18nextProvider i18n={i18n}><ChatEmptyState title={title} line={line} /></I18nextProvider>)
  })
  return tree
}

function renderedText(tree: any): string {
  return tree.root.findAll((node: any) => node.type === 'Text').map((node: any) => [node.props.children].flat().join('')).join('|')
}

afterEach(async () => { await i18n.changeLanguage('en') })

describe('ChatEmptyState copy (mobile)', () => {
  it.each(['pt-BR', 'en'] as const)('reads only the localized title and disclosure in %s', async (locale) => {
    const words = locale === 'pt-BR' ? pt : en
    const tree = await renderEmptyState(locale, words.chat.empty.title)
    const text = renderedText(tree)

    expect(text).toContain(words.aiDisclosure.notMedicalAdvice)
    expect(text.replaceAll('|', ' ')).toContain(words.chat.empty.title.replaceAll('|', ' ').split(' ')[0])
    expect(tree.root.findAll((node: any) => node.props?.testID === 'astra-ai-disclosure' && typeof node.type === 'string')).toHaveLength(1)
    TestRenderer.act(() => tree.unmount())
  })

  it('says why the thread rests in one line above the disclosure', async () => {
    const tree = await renderEmptyState('en', 'Back|at midnight', 'You are offline.')
    const text = renderedText(tree)

    expect(text.indexOf('You are offline.')).toBeGreaterThan(-1)
    expect(text.indexOf('You are offline.')).toBeLessThan(text.indexOf(en.aiDisclosure.notMedicalAdvice))
    TestRenderer.act(() => tree.unmount())
  })
})
