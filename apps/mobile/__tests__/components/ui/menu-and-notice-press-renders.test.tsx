import { Profiler, type ReactElement, type ReactNode } from 'react'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMockHabit, createMockNotification, createMockProfile } from '@orbit/shared/__tests__/factories'
import { notificationKeys, profileKeys } from '@orbit/shared/query'
import en from '@orbit/shared/i18n/en.json'
import { makeEveningRoutinePreview } from '@orbit/shared/test-support/pending-operation-preview-fixtures'
import { CalendarOptions } from '@/app/(tabs)/calendar/_components/calendar-options'
import { PendingOperationCard } from '@/components/chat/pending-operation-card'
import { CommandGroups } from '@/components/command/command-groups'
import { HabitListEmptyState } from '@/components/habit-list/empty-state'
import { ReminderPermissionNotice } from '@/components/habits/habit-form-fields/reminder-permission-notice'
import { HabitLogButton } from '@/components/habits/habit-log-button'
import { NotificationInbox } from '@/components/navigation/notification-inbox'
import { SearchResult } from '@/components/search/search-results'
import { PushNotificationsProvider } from '@/hooks/use-push-notifications'
import { createTokensV2 } from '@/lib/theme'

vi.mock('expo-crypto', () => ({ randomUUID: () => 'press-render' }))
vi.mock('expo-device', () => ({ isDevice: true }))
vi.mock('expo', async (importOriginal) => ({ ...(await importOriginal<typeof import('expo')>()), isRunningInExpoGo: () => false }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), canGoBack: () => false }), usePathname: () => '/' }))

const tokens = createTokensV2('purple', 'dark')

const hosts = (tree: ReactTestRenderer, type: string) => tree.root.findAll((node) => String(node.type) === type)
const buttons = (tree: ReactTestRenderer) => hosts(tree, 'Pressable')
const labelled = (label: string) => (tree: ReactTestRenderer) => buttons(tree).find((node) => String(node.props.accessibilityLabel).startsWith(label))

interface Control {
  name: string
  element: ReactElement
  find: (tree: ReactTestRenderer) => ReactTestInstance | undefined
}

const controls: Control[] = [
  { name: 'search result row', element: <SearchResult habit={createMockHabit({ title: 'Read' })} query="Read" onOpen={vi.fn()} />, find: (tree) => buttons(tree).find((node) => node.props.testID === 'search-result-row') },
  { name: 'command row', element: <CommandGroups query="" onSelect={vi.fn()} />, find: (tree) => buttons(tree)[0] },
  { name: 'notification options', element: <NotificationInbox />, find: labelled('notifications.options') },
  { name: 'calendar options', element: <CalendarOptions tokens={tokens} />, find: labelled('calendar.options') },
  { name: 'pending operation item removal', element: <PendingOperationCard pendingOperation={makeEveningRoutinePreview('en')} onConfirmExecute={vi.fn()} onPrepareStepUp={vi.fn()} onVerifyStepUp={vi.fn()} onRevise={vi.fn()} />, find: labelled('chat.operation.remove') },
  { name: 'empty state link', element: <HabitListEmptyState variant="secondary" title="Empty" description="" actionLabel={en.common.all} onAction={vi.fn()} />, find: labelled(en.common.all) },
  { name: 'reminder permission notice', element: <ReminderPermissionNotice visible tokens={tokens} onPress={vi.fn()} />, find: (tree) => buttons(tree)[0] },
  { name: 'habit log button', element: <HabitLogButton label="Log Read" logged={false} onPress={vi.fn()} />, find: labelled('Log Read') },
]

function Providers({ children }: Readonly<{ children: ReactNode }>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity, refetchOnMount: false } } })
  client.setQueryData(profileKeys.detail(), createMockProfile())
  client.setQueryData(notificationKeys.lists(), { items: [createMockNotification()], unreadCount: 1 })
  return <QueryClientProvider client={client}><PushNotificationsProvider>{children}</PushNotificationsProvider></QueryClientProvider>
}

describe('menus, notices and search press renders', () => {
  it.each(controls)('renders nothing on press in and press out of the $name', async ({ element, find }) => {
    let tree!: ReactTestRenderer
    let renders = 0
    await act(() => { tree = create(<Providers><Profiler id="control" onRender={() => { renders += 1 }}>{element}</Profiler></Providers>) })
    const host = find(tree)
    expect(host).toBeDefined()
    const before = renders
    await act(() => { (host!.props.onPressIn as (() => void) | undefined)?.() })
    await act(() => { (host!.props.onPressOut as (() => void) | undefined)?.() })
    expect(renders - before).toBe(0)
    await act(() => tree.update(<></>))
  })
})
