import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ListRow } from '@/components/ui/list-row'
import { RadioRow } from '@/components/ui/select-check'
import { SettingsGroup } from '@/components/ui/settings-group'

describe('list primitives on web', () => {
  it('keeps invoice actions and navigation controls beside their text as targets that never shrink', () => {
    const onDownload = vi.fn()
    const { container, rerender } = render(
      <ListRow title="Invoice" description="September subscription" chevron={false}
        action={{ icon: 'download', label: 'Download invoice', onPress: onDownload }} />,
    )
    const action = screen.getByRole('button', { name: 'Download invoice' })
    const line = container.firstElementChild
    expect(line).toHaveClass('k-cell-line')
    expect(action.parentElement).toBe(line)
    expect(action).toHaveClass('touch-target', 'rounded-full')
    action.focus()
    expect(action).toHaveFocus()
    fireEvent.pointerEnter(action)
    fireEvent.pointerDown(action)
    fireEvent.pointerUp(action)
    fireEvent.pointerLeave(action)
    fireEvent.click(action)
    expect(onDownload).toHaveBeenCalledOnce()

    rerender(<ListRow title="Account" onClick={vi.fn()} />)
    const navigation = screen.getByRole('button', { name: 'Account' })
    expect(navigation).toHaveClass('k-cell')
    expect(navigation.parentElement).toHaveClass('k-cell-line')
    expect(navigation.querySelector('[data-slot="list-row-title"]')).toHaveTextContent('Account')

    rerender(<ListRow title="Read only" readOnly />)
    expect(container.firstElementChild?.firstElementChild).toHaveClass('k-cell')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('draws every row at least 50 high and keeps the row of a column as the same row', () => {
    const view = render(<ListRow title="Tags" placement="column" onClick={vi.fn()} />)
    const column = screen.getByRole('button', { name: 'Tags' })
    expect(column).toHaveClass('k-cell')
    const kit = readFileSync(resolve(process.cwd(), 'app/kit.css'), 'utf8')
    expect(kit).toMatch(/^\.k-cell \{[^}]*min-height:\s*50px/m)
    view.rerender(<ListRow title="Tags" onClick={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Tags' }).className).toBe(column.className)
  })

  it('keeps the body and the action of a row as two targets that never overlap', () => {
    const onOpen = vi.fn()
    const onRemove = vi.fn()
    const { container } = render(
      <ListRow title="Template" onClick={onOpen} chevron={false}
        action={{ icon: 'trash', label: 'Remove template', onPress: onRemove }} />,
    )
    const body = screen.getByRole('button', { name: 'Template' })
    const action = screen.getByRole('button', { name: 'Remove template' })
    const row = container.firstElementChild
    expect(Array.from(row?.children ?? [])).toEqual([body, action])
    expect(body).toHaveClass('k-cell')
    expect(body.contains(action)).toBe(false)
    fireEvent.click(body)
    expect(onOpen).toHaveBeenCalledOnce()
    expect(onRemove).not.toHaveBeenCalled()
    fireEvent.click(action)
    expect(onOpen).toHaveBeenCalledOnce()
    expect(onRemove).toHaveBeenCalledOnce()
  })

  it('keeps ListRow body and trailing actions independent', () => {
    const onClick = vi.fn()
    const onAction = vi.fn()
    const { container, rerender } = render(
      <ListRow
        icon="home"
        title="Account"
        description="Profile and security"
        value="Ready"
        trailing={<span>Synced</span>}
        onClick={onClick}
        action={{ icon: 'trash', label: 'Remove account', onPress: onAction, danger: true }}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /Account/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove account' }))
    expect(onClick).toHaveBeenCalledOnce()
    expect(onAction).toHaveBeenCalledOnce()
    expect(screen.getByText('Profile and security')).toBeInTheDocument()
    expect(screen.getByText('Ready')).toBeInTheDocument()
    expect(screen.getByText('Synced')).toBeInTheDocument()
    expect(screen.getByText('Synced').closest('button')).toBe(
      screen.getByRole('button', { name: /Account/ }),
    )
    expect(container.querySelector('[data-icon="home"]')).toBeInTheDocument()

    rerender(
      <ListRow
        title="Danger zone"
        danger
        chevron={false}
        action={{ icon: 'trash', label: 'Archive', onPress: vi.fn() }}
      />,
    )
    expect(screen.queryByText('Profile and security')).toBeNull()
    expect(screen.getByText('Danger zone').closest('.k-cell')).toHaveClass('k-red')

    rerender(<ListRow title="Read only" readOnly />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('renders RadioRow selection details and disables unavailable choices', () => {
    const onSelect = vi.fn()
    const { rerender } = render(<RadioRow label="Daily" onSelect={onSelect} />)
    const choice = screen.getByRole('radio', { name: 'Daily' })
    expect(choice).toHaveAttribute('aria-checked', 'false')
    expect(choice).toHaveStyle({ paddingInlineStart: '16px' })
    fireEvent.click(choice)
    expect(onSelect).toHaveBeenCalledOnce()

    rerender(
      <RadioRow
        label="Weekly"
        description="Every Monday"
        selected
        onSelect={onSelect}
        leading={<span>W</span>}
        depth={2}
        meta="3/4"
        tag="Pro"
      />,
    )
    expect(screen.getByRole('radio', { name: /Weekly/ })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('radio', { name: /Weekly/ })).toHaveStyle({ paddingInlineStart: '32px' })
    expect(screen.getByText('Every Monday')).toBeInTheDocument()
    expect(screen.getByText('3/4')).toBeInTheDocument()
    expect(screen.getByText('Pro')).toBeInTheDocument()

    rerender(
      <RadioRow label="Locked" selected disabled reason="Upgrade required" depth={-2} />,
    )
    const disabled = screen.getByRole('radio', { name: /Locked/ })
    expect(disabled).toHaveAttribute('aria-disabled', 'true')
    expect(disabled).toHaveStyle({ paddingInlineStart: '16px' })
    expect(screen.getByText('Upgrade required')).toBeInTheDocument()
    for (const [depth, padding] of [[1, '24px'], [3, '48px'], [4, '64px'], [5, '96px']] as const) {
      rerender(<RadioRow label="Nested" depth={depth} />)
      expect(screen.getByRole('radio', { name: 'Nested' })).toHaveStyle({ paddingInlineStart: padding })
    }
  })



  it('renders static and actionable SettingsGroup entries with optional content', () => {
    const openProfile = vi.fn()
    const openPrivacy = vi.fn()
    render(
      <SettingsGroup>{[
          { label: 'Version' },
          { label: 'Profile', value: 'Alex', trailing: <span>Verified</span>, onClick: openProfile },
          { label: 'Plan', value: 'Pro' },
          { label: 'Privacy', onClick: openPrivacy },
        ].map((item: { label: string; value?: string; trailing?: React.ReactNode; onClick?: () => void }, index) => <ListRow key={index} title={item.label} value={item.value} trailing={item.trailing} readOnly={!item.onClick} onClick={item.onClick} />)}</SettingsGroup>,
    )

    expect(screen.getByText('Version').closest('button')).toBeNull()
    expect(screen.getByText('Plan').closest('button')).toBeNull()
    expect(screen.getByText('Alex')).toBeInTheDocument()
    expect(screen.getByText('Verified')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Profile/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Privacy' }))
    expect(openProfile).toHaveBeenCalledOnce()
    expect(openPrivacy).toHaveBeenCalledOnce()
  })

  it('keeps every SettingsGroup entry in order inside one group, with no divider or box between them', () => {
    const { container } = render(<SettingsGroup>{[{ label: 'Account', onClick: vi.fn() }, { label: 'Privacy', onClick: vi.fn() }].map((item: { label: string; value?: string; trailing?: React.ReactNode; onClick?: () => void }, index) => <ListRow key={index} title={item.label} value={item.value} trailing={item.trailing} readOnly={!item.onClick} onClick={item.onClick} />)}</SettingsGroup>)

    const group = container.firstElementChild!
    expect(group).toHaveClass('k-group')
    expect(Array.from(group.children).map((entry) => entry.textContent)).toEqual(['Account', 'Privacy'])
    for (const element of [group, ...group.querySelectorAll<HTMLElement>('*')]) expect((element as HTMLElement).style.borderTop).toBe('')
    expect(group.querySelector('hr, [role="separator"]')).toBeNull()
  })
})
