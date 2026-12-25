import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { createMockNotification } from '@orbit/shared/__tests__/factories'
import { NotificationList } from '@/components/navigation/notification-list'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

const items = Array.from({ length: 60 }, (_, index) => createMockNotification({ id: `notice-${index}` }))
const list = (state: { isLoadingMore?: boolean; loadMoreFailed?: boolean }, onLoadMore = vi.fn()) => (
  <NotificationList items={items} scope="all" onOpen={vi.fn()} onDelete={vi.fn()} hasMore isLoadingMore={false} loadMoreFailed={false} onLoadMore={onLoadMore} {...state} />
)

it('says that older notices are loading', () => {
  render(list({ isLoadingMore: true }))
  expect(screen.getByRole('status')).toHaveTextContent('common.loading')
})

it('shows the error of an older page under the notices, with a retry', () => {
  const onLoadMore = vi.fn()
  render(list({ loadMoreFailed: true }, onLoadMore))
  expect(screen.getByRole('list', { name: 'notifications.title' })).toBeInTheDocument()
  expect(screen.getByText('notifications.loadMoreError')).toBeInTheDocument()
  expect(onLoadMore).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: /retry/i }))
  expect(onLoadMore).toHaveBeenCalledOnce()
})
