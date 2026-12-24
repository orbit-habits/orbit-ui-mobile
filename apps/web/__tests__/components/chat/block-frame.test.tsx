import userEvent from '@testing-library/user-event'
import { fireEvent, render, screen } from '@testing-library/react'
import type { BlockFrameItem, BlockFrameProps } from '@orbit/shared/contracts/blocks'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BlockFrame } from '@/components/chat/block-frame'
import { Button } from '@/components/ui/pill-button'

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => ({
    'status.done': 'Done',
    'status.acting': 'In progress',
    'status.failed': 'Failed',
    refresh: 'Refresh',
  })[key] ?? key,
}))

const items: readonly BlockFrameItem[] = [
  { id: 'one', label: 'First row' },
  { id: 'two', label: 'Second row', meta: 'Second detail' },
]

function resting(overrides: Partial<BlockFrameProps> = {}): BlockFrameProps {
  return { state: 'resting', title: 'Changes', items, ...overrides } as BlockFrameProps
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('BlockFrame on web', () => {
  it('renders a body without a zero count when there are no rows', () => {
    const { container } = render(<BlockFrame {...resting({ items: [], body: <p>Nothing logged</p> })} />)
    expect(screen.getByText('Nothing logged')).toBeInTheDocument()
    expect(screen.queryByText('0')).not.toBeInTheDocument()
    expect(container.querySelector('section')).toContainElement(screen.getByText('Nothing logged'))
  })

  it('renders a busy loading skeleton without row labels', () => {
    const { container } = render(<BlockFrame {...resting({ state: 'loading', actions: <button>Save</button> })} />)
    expect(container.querySelector('[data-state="loading"]')).not.toHaveAttribute('aria-busy')
    expect(container.querySelector('[data-loading-skeleton]')).toBeInTheDocument()
    expect(container.querySelectorAll('[data-loading-skeleton] > div').length).toBeGreaterThan(0)
    expect(screen.queryByText('First row')).not.toBeInTheDocument()
  })

  it('renders rows in order and derives the header count from items', () => {
    const { container } = render(<BlockFrame {...resting()} />)
    expect(screen.getByText('2')).toBeInTheDocument()
    const body = container.querySelector('div[aria-live="polite"]')
    const labels = [...body!.children].map((row) => row.textContent)
    expect(labels).toEqual(['First row', 'Second rowSecond detail'])
  })

  it('refreshes a stale frame once and withholds old actions', () => {
    const onRefresh = vi.fn()
    render(
      <BlockFrame
        state="stale"
        title="Changes"
        items={items}
        staleMessage="The source moved"
        onRefresh={onRefresh}
        actions={<button>Old action</button>}
      />,
    )
    const refresh = screen.getByRole('button', { name: 'Refresh' })
    expect(refresh.textContent).toBe('')
    expect(refresh).toHaveAttribute('title', 'Refresh')
    fireEvent.click(refresh)
    expect(screen.getByText('The source moved')).toBeInTheDocument()
    expect(screen.queryByText('Old action')).not.toBeInTheDocument()
    expect(onRefresh).toHaveBeenCalledOnce()
  })

  it('keeps explicitly safe stale actions beside refresh while withholding write actions', () => {
    const onDisclose = vi.fn()
    render(<BlockFrame state="stale" title="Recap" items={[]} staleMessage="The source moved" onRefresh={vi.fn()}
      actions={<button>Apply</button>} staleActions={<button onClick={onDisclose}>Show more</button>} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    expect(onDisclose).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument()
  })

  it('keeps pending rows editable and status rows fixed', () => {
    const onEditItem = vi.fn()
    const { container } = render(
      <BlockFrame
        {...resting({
          items: [items[0]!, { id: 'done', label: 'Finished', status: 'done' }],
          onEditItem,
          editLabel: 'Edit item',
        })}
      />,
    )
    expect(container.querySelector('[data-status="done"]')).toHaveTextContent('Done')
    expect(screen.getAllByRole('button', { name: 'Edit item' })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Edit item' }))
    expect(onEditItem).toHaveBeenCalledWith('one')
  })

  it('uses a row status override and keeps its control before the status', () => {
    const { container, rerender } = render(
      <BlockFrame
        {...resting({
          items: [{ id: 'done', label: 'Finished', status: 'done', control: <button>Control</button> }],
        })}
      />,
    )
    const row = container.querySelector('[data-status="done"]')
    expect(row).toHaveTextContent('ControlDone')
    rerender(
      <BlockFrame
        {...resting({ items: [{ id: 'done', label: 'Finished', status: 'done', statusLabel: 'Saved' }] })}
      />,
    )
    expect(screen.getByText('Saved')).toBeInTheDocument()
    expect(screen.queryByText('Done')).not.toBeInTheDocument()
  })

  it('retains per-item outcomes and the retry-failures action when partially failed', () => {
    const { container } = render(
      <BlockFrame
        {...resting({
          state: 'partiallyFailed',
          items: [
            { id: 'done', label: 'Saved row', status: 'done' },
            { id: 'failed', label: 'Failed row', status: 'failed' },
          ],
          actions: <button>Retry failures</button>,
        })}
      />,
    )

    expect(container.querySelector('[data-state="partiallyFailed"]')).not.toHaveAttribute('aria-busy')
    expect(container.querySelector('[data-status="done"]')).toHaveTextContent('Saved rowDone')
    expect(container.querySelector('[data-status="failed"]')).toHaveTextContent('Failed rowFailed')
    expect(screen.getAllByRole('button', { name: 'Retry failures' })).toHaveLength(1)
  })

  it('marks only suggested rows as proposed', () => {
    const { container } = render(
      <BlockFrame
        {...resting({
          items: [
            { id: 'plain', label: 'Plain' },
            { id: 'suggested', label: 'Suggested', proposed: true },
          ],
          proposedLabel: 'Proposed by Orbit',
        })}
      />,
    )
    expect(container.querySelectorAll('.cv-row[data-proposed]')).toHaveLength(1)
    expect(screen.getByText('Suggested').closest('[data-proposed]')).not.toBeNull()
  })

  it('shows confirmation once based on reversibility, never item count', () => {
    const ten = Array.from({ length: 10 }, (_, index) => ({ id: String(index), label: `Row ${index}` }))
    const labels = { irreversibleLabel: 'Permanent', confirmNote: 'Confirm this consequence' }
    const { rerender } = render(<BlockFrame {...resting({ items: ten, ...labels })} />)
    expect(screen.queryByText(labels.confirmNote)).not.toBeInTheDocument()

    rerender(<BlockFrame {...resting({ items: ten.map((item, index) => index === 4 ? { ...item, irreversible: true } : item), ...labels })} />)
    expect(screen.getAllByText(labels.confirmNote)).toHaveLength(1)

    rerender(<BlockFrame {...resting({ items: [{ id: 'one', label: 'One', irreversible: true }], ...labels })} />)
    expect(screen.getAllByText(labels.confirmNote)).toHaveLength(1)
  })

  it('keeps one actions slot after the scroll body', () => {
    const { container } = render(
      <BlockFrame {...resting({ actions: <button>Apply</button> })} />,
    )
    expect(container.querySelector('header')).toHaveTextContent('Changes2')
    const body = container.querySelector('[aria-live="polite"]')
    const actionRow = container.querySelector('[data-slot="action-row"]')
    expect(actionRow).toContainElement(screen.getByRole('button', { name: 'Apply' }))
    expect(body!.compareDocumentPosition(actionRow!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Apply' })).toHaveLength(1)
  })

  it('disables the actions while keeping confirmation above the row', async () => {
    const onClick = vi.fn()
    const { container } = render(<BlockFrame {...resting({
      state: 'acting', items: [{ id: 'unsafe', label: 'Unsafe', irreversible: true }],
      irreversibleLabel: 'Permanent', confirmNote: 'Confirm this consequence',
      actions: <><Button variant="ghost" onClick={onClick}>Cancel</Button><Button size="md" onClick={onClick}>Apply</Button></>,
    })} />)
    const row = container.querySelector('[data-slot="action-row"]')
    expect(row).toContainElement(screen.getByRole('button', { name: 'Apply' }))
    expect(row).not.toContainElement(screen.getByText('Confirm this consequence'))
    expect(screen.getByText('Confirm this consequence').compareDocumentPosition(row!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    for (const name of ['Cancel', 'Apply']) {
      const button = screen.getByRole('button', { name })
      expect(button).toBeDisabled()
      await userEvent.click(button)
    }
    expect(onClick).not.toHaveBeenCalled()
  })

  it('throws every missing runtime label in development', () => {
    expect(() => render(
      <BlockFrame
        {...resting({ items: [{ id: 'unsafe', label: 'Unsafe', irreversible: true, proposed: true }] })}
      />,
    )).toThrow('irreversibleLabel, confirmNote, proposedLabel')
  })

  it('renders rows but withholds actions for missing labels in production', () => {
    vi.stubEnv('NODE_ENV', 'production')
    render(
      <BlockFrame
        {...resting({
          items: [{ id: 'unsafe', label: 'Unsafe', irreversible: true }],
          actions: <button>Apply</button>,
        })}
      />,
    )
    expect(screen.getByText('Unsafe')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument()
  })

  it('keeps announcements local without owning feed busy state', () => {
    const { container, rerender } = render(<BlockFrame {...resting()} />)
    expect(container.querySelector('[aria-live="polite"]')).toBeInTheDocument()
    expect(container.querySelector('[data-state="resting"]')).not.toHaveAttribute('aria-busy')

    rerender(<BlockFrame {...resting({ state: 'acting' })} />)
    expect(container.querySelector('[data-state="acting"]')).toHaveAttribute('aria-busy', 'true')
    expect(screen.getAllByText('In progress')).toHaveLength(items.length)
  })
})
