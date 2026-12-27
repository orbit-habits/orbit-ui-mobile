import { createElement, useReducer, useRef } from 'react'
import { act, create } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_GOAL_PROGRESS_NOTE_LENGTH } from '../validation/constants'
import { createGoalProgressEntry, createUseGoalProgressEntry, getGoalProgressEntryRequest, reduceGoalProgressEntry, type GoalProgressEntry } from '../hooks/goal-progress-entry-core'

describe('goal progress entry', () => {
  it.each(['', '  ', '-1', 'abc', 'Infinity'])('rejects invalid input %j before constructing a request', value => {
    expect(getGoalProgressEntryRequest(value, 'Retain this', 12, 'en')).toEqual({ errorKey: 'goals.form.progressValueInvalid', request: null })
  })

  it.each([['0', 0], ['7.5', 7.5], ['7,5', 7.5], ['100', 12]] as const)('accepts and caps %s as an absolute value', (value, expected) => {
    expect(getGoalProgressEntryRequest(value, '  Note  ', 12, 'en')).toEqual({ errorKey: null, request: { currentValue: expected, note: 'Note' } })
  })

  it('starts with the decimal mark of the language', () => {
    expect(createGoalProgressEntry(42.5, 'pt-BR')).toMatchObject({ value: '42,5', initialText: '42,5' })
    expect(createGoalProgressEntry(42.5, 'en').value).toBe('42.5')
  })

  it('permits note-only changes and omits whitespace-only notes', () => {
    expect(getGoalProgressEntryRequest('3', '  ', 12, 'en')).toEqual({ errorKey: null, request: { currentValue: 3, note: undefined } })
    expect(getGoalProgressEntryRequest('3', 'Note', 12, 'en')).toEqual({ errorKey: null, request: { currentValue: 3, note: 'Note' } })
  })

  it('accepts a note at the limit after trimming surrounding whitespace', () => {
    const note = 'a'.repeat(MAX_GOAL_PROGRESS_NOTE_LENGTH)
    expect(getGoalProgressEntryRequest('7.5', `  ${note}  `, 12, 'en')).toEqual({ errorKey: null, request: { currentValue: 7.5, note } })
  })

  it('rejects an over-limit note before constructing a request', () => {
    expect(getGoalProgressEntryRequest('7.5', 'a'.repeat(MAX_GOAL_PROGRESS_NOTE_LENGTH + 1), 12, 'en')).toEqual({ errorKey: 'goals.form.progressNoteTooLong', errorField: 'note', request: null })
  })

  it('requests focus only for the submitted invalid field', () => {
    const noteInvalid = reduceGoalProgressEntry(createGoalProgressEntry(3), { type: 'invalid', field: 'note' })
    expect(noteInvalid).toMatchObject({ focusRequest: 0, noteFocusRequest: 1 })
    const corrected = reduceGoalProgressEntry(noteInvalid, { type: 'note', note: 'Corrected' })
    expect(corrected).toMatchObject({ focusRequest: 0, noteFocusRequest: 1 })
    expect(reduceGoalProgressEntry(corrected, { type: 'invalid' })).toMatchObject({ focusRequest: 1, noteFocusRequest: 1 })
  })

  it('retains both draft fields through validation, a failed write and retry', () => {
    let draft = createGoalProgressEntry(3)
    draft = reduceGoalProgressEntry(draft, { type: 'value', value: '7.5' })
    draft = reduceGoalProgressEntry(draft, { type: 'note', note: 'Draft' })
    draft = reduceGoalProgressEntry(draft, { type: 'invalid' })
    expect(draft.focusRequest).toBe(1)
    draft = reduceGoalProgressEntry(draft, { type: 'begin' })
    expect(draft.busy).toBe(true)
    const failure = new Error('offline')
    draft = reduceGoalProgressEntry(draft, { type: 'failure', failure })
    draft = reduceGoalProgressEntry(draft, { type: 'finish' })
    expect(draft).toMatchObject({ value: '7.5', note: 'Draft', initialText: '3', busy: false, failure })
    draft = reduceGoalProgressEntry(draft, { type: 'begin' })
    expect(draft).toMatchObject({ busy: true, failure: null, value: '7.5', note: 'Draft' })
  })
})

describe('goal progress entry hook', () => {
  const useGoalProgressEntry = createUseGoalProgressEntry({ useReducer, useRef })
  const save = vi.fn<(request: unknown) => Promise<unknown>>()
  const refetchDetail = vi.fn(() => Promise.resolve())

  function mountEntry(initialValue: number, locale: string) {
    let entry!: GoalProgressEntry
    function EntryProbe() {
      entry = useGoalProgressEntry(initialValue, 42, save, refetchDetail, locale)
      return null
    }
    void act(() => { create(createElement(EntryProbe)) })
    return { get entry() { return entry }, type: (value: string) => { void act(() => entry.setValue(value)) }, submit: () => act(() => entry.submit().then(() => undefined)) }
  }

  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.clearAllMocks(); save.mockResolvedValue(undefined) })
  afterEach(() => vi.unstubAllGlobals())

  it.each([['pt-BR', '7,5', '42,5'], ['en', '7.5', '42.5']])('shows and reads the decimals of %s', async (locale, shown, above) => {
    const mounted = mountEntry(7.5, locale)
    expect(mounted.entry).toMatchObject({ value: shown, isDirty: false, exceedsTarget: false })
    mounted.type(above)
    expect(mounted.entry).toMatchObject({ value: above, isDirty: true, exceedsTarget: true })
    await mounted.submit()
    expect(save).toHaveBeenCalledWith({ currentValue: 42, note: undefined })
    expect(refetchDetail).toHaveBeenCalledTimes(1)
  })

  it('keeps the words and shows the failure when the save fails', async () => {
    const failure = new Error('offline')
    save.mockRejectedValue(failure)
    const mounted = mountEntry(3, 'en')
    mounted.type('5')
    await mounted.submit()
    expect(mounted.entry).toMatchObject({ value: '5', busy: false, failure })
    expect(refetchDetail).not.toHaveBeenCalled()
  })
})
