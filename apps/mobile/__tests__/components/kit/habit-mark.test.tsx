import type { ReactElement } from 'react'
import { Text } from 'react-native'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import { HabitRow } from '@/components/habits/habit-row'
import { HabitMark } from '@/components/kit/habit-mark'
import { SearchResult } from '@/components/search/search-results'

let tree: ReactTestRenderer | undefined
const mount = (element: ReactElement) => { void act(() => { tree = create(element) }); return tree!.root }
afterEach(() => { void act(() => tree?.unmount()); tree = undefined })

const wordsIn = (place: ReactTestInstance) => place.findAllByType(Text).map((node) => [node.props.children].flat().join(''))
const marksIn = (place: ReactTestInstance) => place.findAllByType(HabitMark).map((mark) => wordsIn(mark).join(''))

describe('the mark of a habit with no emoji (mobile)', () => {
  it.each([0, 1])('is the first letter of its name in a row at depth %s', (depth) => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
    client.setQueryData(profileKeys.detail(), createMockProfile())
    expect(marksIn(mount(<QueryClientProvider client={client}><HabitRow habit={createMockHabit({ title: 'charger', emoji: null })} depth={depth} /></QueryClientProvider>))[0]).toBe('C')
  })

  it('is the first letter of its name in a search result', () => {
    expect(marksIn(mount(<SearchResult habit={createMockHabit({ title: 'charger', emoji: null })} query="charger" onOpen={vi.fn()} />))).toEqual(['C'])
  })

  it.each(['   ', '!!!'])('is still a circle for the name "%s"', (title) => {
    const root = mount(<HabitMark title={title} />)
    expect(root.findAll((node) => String(node.type) === 'View' && node.props.testID === 'habit-letter')).toHaveLength(1)
    expect(wordsIn(root)).toEqual([])
  })
})
