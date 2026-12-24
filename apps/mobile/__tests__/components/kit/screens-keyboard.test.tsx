import React, { useContext } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { StyleSheet, Text } from 'react-native'
import { SentenceScreen } from '@/components/kit/screens'
import { WordInViewContext } from '@/components/kit/sentence'
import { KeyboardAwareView } from '@/components/ui/keyboard-aware-scroll-view'
import { __emitKeyboardEvent, __resetTestHostConfig, __setScrollToImpl, __setWindowDimensions } from '../../../test-mocks/react-native'

const TestRenderer = require('react-test-renderer')

type Node = { type: unknown; props: Record<string, any>; findAll: (predicate: (node: Node) => boolean) => Node[] }

const SENTENCE_LEAST = 84
const DESK_ROOM = 270

function openKeyboard() {
  __emitKeyboardEvent('keyboardWillShow')
  __emitKeyboardEvent('keyboardDidShow')
}

function WordInChange({ top }: Readonly<{ top: number | null }>) {
  const show = useContext(WordInViewContext)
  React.useEffect(() => { show(top) }, [show, top])
  return <Text>word</Text>
}

async function render(element: React.ReactElement) {
  let tree!: { root: Node; update: (element: React.ReactElement) => void; unmount: () => void }
  await TestRenderer.act(async () => { tree = TestRenderer.create(element); await Promise.resolve() })
  return tree
}

const sentenceScroller = (tree: { root: Node }) => tree.root.findAll((node) => typeof node.props.onContentSizeChange === 'function' && typeof node.props.onLayout === 'function')[0]!
const avoiders = (tree: { root: Node }) => tree.root.findAll((node) => String(node.type) === 'KeyboardAvoidingView' && node.props.behavior !== undefined)

afterEach(() => { __emitKeyboardEvent('keyboardWillHide'); __emitKeyboardEvent('keyboardDidHide'); __resetTestHostConfig() })

describe('SentenceScreen with the keyboard open', () => {
  it.each([100, 250, 400, 700])('keeps at least 84 points for the sentence in a page of %i points, and the desk ends at the keyboard', async (page) => {
    __setWindowDimensions({ width: 360, height: 640, scale: 1, fontScale: 1 })
    openKeyboard()
    const tree = await render(<SentenceScreen title="Goal" sentence={<Text>Which habits count?</Text>} desk={<Text>desk</Text>} />)
    const column = tree.root.findAll((node) => typeof node.props.onLayout === 'function' && String(node.type) === 'View' && node.props.style && StyleSheet.flatten(node.props.style).flex === 1 && node.findAll((child) => child.props.testID === 'sky').length > 0)
    TestRenderer.act(() => { column.at(-1)!.props.onLayout({ nativeEvent: { layout: { height: page } } }) })
    const maxHeight = StyleSheet.flatten(sentenceScroller(tree).props.style).maxHeight as number
    expect(maxHeight).toBeGreaterThanOrEqual(SENTENCE_LEAST)
    expect(maxHeight).toBe(Math.max(SENTENCE_LEAST, page - DESK_ROOM))
    const keyboardParents = avoiders(tree)
    expect(keyboardParents).toHaveLength(1)
    expect(keyboardParents[0]!.props.behavior).toBe('padding')
    expect(keyboardParents[0]!.findAll((node) => node.props.children === 'desk').length, 'the desk stands inside the part that ends at the keyboard').toBeGreaterThan(0)
    TestRenderer.act(() => tree.unmount())
  })

  it('makes room for a keyboard that was open before the page, until the keyboard changes', async () => {
    __setWindowDimensions({ width: 360, height: 640, scale: 1, fontScale: 1 })
    __emitKeyboardEvent('keyboardDidShow', { endCoordinates: { height: 280, screenY: 360, screenX: 0, width: 360 } })
    const tree = await render(<SentenceScreen title="Goal" sentence={<Text>Which habits count?</Text>} desk={<Text>desk</Text>} />)
    const room = () => StyleSheet.flatten(tree.root.findAll((node) => node.props.testID === 'keyboard-open-before' && typeof node.type === 'string')[0]!.props.style).paddingBottom
    expect(room()).toBe(280)
    TestRenderer.act(() => { __emitKeyboardEvent('keyboardDidHide') })
    expect(room()).toBe(0)
    TestRenderer.act(() => tree.unmount())
  })

  it('lets only one of two keyboard parents make room', async () => {
    const tree = await render(<KeyboardAwareView style={{ flex: 1 }} behavior="padding">
      <SentenceScreen title="Goal" sentence={<Text>Which habits count?</Text>} desk={<Text>desk</Text>} />
    </KeyboardAwareView>)
    expect(avoiders(tree)).toHaveLength(1)
    expect(avoiders(tree)[0]!.findAll((node) => node.props.children === 'desk').length).toBeGreaterThan(0)
    TestRenderer.act(() => tree.unmount())
  })

  it('keeps the word in change in view, and the last words when no word is in change', async () => {
    const scrolled: number[] = []
    __setScrollToImpl(({ y }: { y?: number }) => { scrolled.push(y ?? 0) })
    const tree = await render(<SentenceScreen title="Goal" sentence={<WordInChange top={120} />} desk={<Text>desk</Text>} />)
    const scroller = sentenceScroller(tree)
    TestRenderer.act(() => { scroller.props.onLayout({ nativeEvent: { layout: { height: 100 } } }) })
    TestRenderer.act(() => { scroller.props.onContentSizeChange(300, 600) })
    expect(scrolled.at(-1), 'the word in change, not the end of the sentence').toBe(120)
    TestRenderer.act(() => { tree.update(<SentenceScreen title="Goal" sentence={<WordInChange top={null} />} desk={<Text>desk</Text>} />) })
    expect(scrolled.at(-1), 'the end of the sentence').toBe(500)
    TestRenderer.act(() => { tree.update(<SentenceScreen title="Goal" sentence={<WordInChange top={900} />} desk={<Text>desk</Text>} />) })
    expect(scrolled.at(-1), 'never past the end').toBe(500)
    TestRenderer.act(() => tree.unmount())
  })
})
