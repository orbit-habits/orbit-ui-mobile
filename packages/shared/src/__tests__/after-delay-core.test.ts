import { createElement, useEffect, useState } from 'react'
import { act, create } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createUseAfterDelay } from '../hooks/after-delay-core'

const useAfterDelay = createUseAfterDelay({ useState, useEffect })

describe('shared after delay', () => {
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.useFakeTimers() })
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

  it('is true only while the state stays on past the wait', () => {
    let late!: boolean
    function DelayProbe({ on }: { on: boolean }) {
      late = useAfterDelay(on, 350)
      return null
    }
    let tree!: ReturnType<typeof create>
    void act(() => { tree = create(createElement(DelayProbe, { on: true })) })
    void act(() => { vi.advanceTimersByTime(349) })
    expect(late).toBe(false)
    void act(() => { vi.advanceTimersByTime(1) })
    expect(late).toBe(true)
    void act(() => tree.update(createElement(DelayProbe, { on: false })))
    expect(late).toBe(false)
    void act(() => tree.update(createElement(DelayProbe, { on: true })))
    expect(late).toBe(false)
  })
})
