import React from 'react'
import { afterEach, expect, it } from 'vitest'
import { StyleSheet } from 'react-native'
import { Sentence, SentenceWord } from '@/components/kit/sentence'
import { __resetTestHostConfig, __setWindowDimensions } from '../../../test-mocks/react-native'

const TestRenderer = require('react-test-renderer')

type Node = { type: unknown; props: Record<string, any>; findAll: (predicate: (node: Node) => boolean) => Node[] }

const WORDS = 'on the day, 15 minutes before and 1 hour before'
const sentence = () => <Sentence><SentenceWord active label="Reminders" onPress={() => {}}>{WORDS}</SentenceWord></Sentence>

afterEach(() => __resetTestHostConfig())

it.each([
  ['a narrower window', { width: 507, height: 1194, scale: 2, fontScale: 1 }],
  ['larger letters of the person', { width: 1194, height: 834, scale: 2, fontScale: 1.3 }],
])('measures the word in change again after %s, so no letter is cut', (_change, next) => {
  __setWindowDimensions({ width: 1194, height: 834, scale: 2, fontScale: 1 })
  let tree!: { root: Node; update: (element: React.ReactElement) => void; unmount: () => void }
  TestRenderer.act(() => { tree = TestRenderer.create(sentence()) })
  const word = () => tree.root.findAll((node) => typeof node.type === 'string' && typeof node.props.onTextLayout === 'function')[0]!
  const width = () => StyleSheet.flatten(word().props.style).width as number | undefined
  TestRenderer.act(() => { word().props.onTextLayout({ nativeEvent: { lines: [{ width: 640 }, { width: 120 }] } }) })
  expect(width()).toBe(641)

  __setWindowDimensions(next)
  TestRenderer.act(() => { tree.update(sentence()) })
  expect(width()).toBeUndefined()
  TestRenderer.act(() => { word().props.onTextLayout({ nativeEvent: { lines: [{ width: 380 }, { width: 370 }] } }) })
  expect(width()).toBe(381)
  TestRenderer.act(() => tree.unmount())
})
