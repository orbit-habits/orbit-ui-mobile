import { describe, expect, it } from 'vitest'
import {
  clearCreationDraftsOnSignOut,
  clearOtherAccountCreationDrafts,
  CREATION_DRAFT_TTL_MS,
  editDraftStorageKey,
  readEditDraft,
  writeEditDraft,
  writeGoalCreationDraft,
  type CreationDraftStorage,
} from '../utils'

function createMemoryStorage(): CreationDraftStorage & { map: Map<string, string> } {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value) },
    removeItem: (key) => { map.delete(key) },
    keys: () => [...map.keys()],
  }
}

const stored = { title: 'Read pages', description: 'Before bed', tagIds: ['tag-1'], reminderEnabled: false }
const NOW = 1_800_000_000_000

describe('the draft of an edit', () => {
  it('holds only the changed fields and gives them back for the same account and habit', () => {
    const storage = createMemoryStorage()
    const key = editDraftStorageKey('account-a', 'habit-edit', 'habit-1')
    writeEditDraft(storage, key, stored, { ...stored, title: 'Read pages after lunch' }, NOW)

    expect(JSON.parse(storage.map.get(key)!).draft).toEqual({ fields: { title: 'Read pages after lunch' } })
    expect(readEditDraft(storage, key, stored, NOW)).toEqual({ title: 'Read pages after lunch' })
  })

  it('is not read by another account or for another habit', () => {
    const storage = createMemoryStorage()
    writeEditDraft(storage, editDraftStorageKey('account-a', 'habit-edit', 'habit-1'), stored, { ...stored, title: 'Mine' }, NOW)

    expect(readEditDraft(storage, editDraftStorageKey('account-b', 'habit-edit', 'habit-1'), stored, NOW)).toBeNull()
    expect(readEditDraft(storage, editDraftStorageKey('account-a', 'habit-edit', 'habit-2'), stored, NOW)).toBeNull()
    expect(readEditDraft(storage, editDraftStorageKey('account-a', 'goal-edit', 'habit-1'), stored, NOW)).toBeNull()
  })

  it('drops a value that cannot be read, and a field of the wrong kind', () => {
    const storage = createMemoryStorage()
    const key = editDraftStorageKey('account-a', 'habit-edit', 'habit-1')
    storage.setItem(key, '{not json')
    expect(readEditDraft(storage, key, stored, NOW)).toBeNull()
    expect(storage.map.has(key)).toBe(false)

    storage.setItem(key, JSON.stringify({ version: 1, updatedAt: NOW, draft: { fields: { title: 7, tagIds: 'tag-2', unknown: 'x', description: 'After lunch' } } }))
    expect(readEditDraft(storage, key, stored, NOW)).toEqual({ description: 'After lunch' })
  })

  it('goes on top of the newest stored values when a field changed on the server', () => {
    const storage = createMemoryStorage()
    const key = editDraftStorageKey('account-a', 'habit-edit', 'habit-1')
    writeEditDraft(storage, key, stored, { ...stored, title: 'Read pages after lunch' }, NOW)
    const newest = { ...stored, title: 'Read ten pages', description: 'In the park' }

    const fields = readEditDraft(storage, key, newest, NOW)
    expect({ ...newest, ...fields }).toEqual({ ...newest, title: 'Read pages after lunch' })
  })

  it('leaves out a draft field that the server now holds, and deletes a draft with nothing left', () => {
    const storage = createMemoryStorage()
    const key = editDraftStorageKey('account-a', 'habit-edit', 'habit-1')
    writeEditDraft(storage, key, stored, { ...stored, title: 'Read ten pages' }, NOW)

    expect(readEditDraft(storage, key, { ...stored, title: 'Read ten pages' }, NOW)).toBeNull()
    expect(storage.map.has(key)).toBe(false)
  })

  it('deletes itself when nothing differs from the stored values, and when it is older than a day', () => {
    const storage = createMemoryStorage()
    const key = editDraftStorageKey('account-a', 'profile-name', 'account-a')
    writeEditDraft(storage, key, { name: 'Ana' }, { name: 'Ana Clara' }, NOW)
    writeEditDraft(storage, key, { name: 'Ana' }, { name: 'Ana' }, NOW)
    expect(storage.map.has(key)).toBe(false)

    writeEditDraft(storage, key, { name: 'Ana' }, { name: 'Ana Clara' }, NOW)
    expect(readEditDraft(storage, key, { name: 'Ana' }, NOW + CREATION_DRAFT_TTL_MS)).toBeNull()
  })

  it('goes away on a sign-out by the person, and only the drafts of another account go away on a sign-in', () => {
    const storage = createMemoryStorage()
    const mine = editDraftStorageKey('account-a', 'goal-progress', 'goal-1')
    const theirs = editDraftStorageKey('account-b', 'goal-progress', 'goal-1')
    writeEditDraft(storage, mine, { value: '1', note: '' }, { value: '5', note: '' }, NOW)
    writeEditDraft(storage, theirs, { value: '1', note: '' }, { value: '9', note: '' }, NOW)
    writeGoalCreationDraft(storage, 'account-a', { goalType: 'Standard', description: 'Run', targetValue: '', unit: '', deadline: '', habitIds: [] })

    clearOtherAccountCreationDrafts(storage, 'account-a')
    expect(storage.map.has(mine)).toBe(true)
    expect(storage.map.has(theirs)).toBe(false)

    clearCreationDraftsOnSignOut(storage, 'account-a')
    expect([...storage.map.keys()]).toEqual([])
  })
})
