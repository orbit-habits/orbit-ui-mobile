import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { Input } from '@/components/ui/input'

const TestRenderer = require('react-test-renderer')

describe.each([false, true])('Input required state with multiline %s', (multiline) => {
  it.each([undefined, false, true])('renders required state %s on the control', async (required) => {
    let tree: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(multiline
        ? <Input label="Message" value="" onChange={vi.fn()} required={required} multiline />
        : <Input label="Message" value="" onChange={vi.fn()} required={required} />)
      await Promise.resolve()
    })
    const control = tree!.root.findByType('TextInput')
    expect(control.props.accessibilityLabel).toBe('Message')
    expect(control.props.accessibilityHint).toBe(required ? 'common.required' : undefined)
    expect(control.props.editable).toBe(true)
  })

  it.each([false, true])('preserves errors and hints with required state %s when disabled', async (required) => {
    let tree: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(multiline
        ? <Input label="Message" value="" onChange={vi.fn()} required={required} disabled error="Enter a message" hint="Your draft stays here" multiline />
        : <Input label="Message" value="" onChange={vi.fn()} required={required} disabled error="Enter a message" hint="Your draft stays here" />)
      await Promise.resolve()
    })
    const control = tree!.root.findByType('TextInput')
    expect(control.props.accessibilityHint).toBe(`${required ? 'common.required ' : ''}Enter a message Your draft stays here`)
    expect(control.props.accessibilityState).toEqual({ disabled: true })
    expect(control.props.editable).toBe(false)
    expect(tree!.root.findByType('TextInput').props.accessibilityLabel).toBe('Message')
  })
})

describe('Input minimum height', () => {
  it('rests the field at the minimum height: the text box with its padding and the control border add up to 44', async () => {
    let tree: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<Input label="Email" value="" onChange={vi.fn()} minimumHeight={44} />)
      await Promise.resolve()
    })
    const flat = (style: unknown): Record<string, number | undefined> => Object.assign({}, ...[style].flat(Infinity).filter(Boolean)) as Record<string, number | undefined>
    const control = flat(tree!.root.findByProps({ testID: 'input-control' }).props.style)
    const text = flat(tree!.root.findByType('TextInput').props.style)
    const padding = (text.paddingTop ?? text.paddingVertical ?? text.padding ?? 0) + (text.paddingBottom ?? text.paddingVertical ?? text.padding ?? 0)
    const restingText = Math.max(text.minHeight ?? 0, text.height ?? 0, (text.lineHeight ?? 0) + padding)
    const restingBox = Math.max(control.minHeight ?? 0, control.height ?? 0, restingText + 2 * (control.borderWidth ?? 0) + (control.paddingTop ?? control.paddingVertical ?? 0) + (control.paddingBottom ?? control.paddingVertical ?? 0))
    expect(restingBox).toBe(44)
  })
})
