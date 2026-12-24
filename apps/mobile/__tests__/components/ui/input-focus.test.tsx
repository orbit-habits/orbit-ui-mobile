import React from 'react'
import { expect, it, vi } from 'vitest'
import { StyleSheet } from 'react-native'
import { Input } from '@/components/ui/input'
import { SIZES } from '@/components/kit/sizes'
import { createTokensV2 } from '@/lib/theme'

const TestRenderer = require('react-test-renderer')

for (const multiline of [false, true]) {
  it(`strengthens the line of a focused ${multiline ? 'multiline' : 'single-line'} input with no ring`, async () => {
    let tree: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(multiline
        ? <Input label="Name" value="" onChange={vi.fn()} multiline marks={[]} marksLabel="Marks" />
        : <Input label="Name" value="" onChange={vi.fn()} />)
      await Promise.resolve()
    })
    const tokens = createTokensV2('orange', 'dark')
    const input = tree!.root.findByType('TextInput')
    const line = () => StyleSheet.flatten(tree!.root.findByProps({ testID: 'input-control' }).props.style)
    const resting = line()
    TestRenderer.act(() => input.props.onFocus())
    expect(line().borderBottomWidth).toBe(SIZES.field.line)
    expect(line().borderBottomColor).toBe(tokens.fg1)
    expect(line().borderBottomColor).not.toBe(resting.borderBottomColor)
    expect(line().outlineWidth ?? 0).toBe(0)
    expect(line().borderWidth ?? 0).toBe(0)
  })
}
