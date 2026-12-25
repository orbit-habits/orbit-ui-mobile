import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { onDemand } from '@/lib/on-demand'

function openPart(importModule: () => Promise<{ word: string }>) {
  const { useModule } = onDemand(importModule)
  function Part() {
    const { module, failed, retry } = useModule(true)
    if (module) return <p>{module.word}</p>
    return failed ? <button type="button" onClick={retry}>again</button> : <p>loading</p>
  }
  return render(<Part />)
}

const lostConnection = () => Promise.reject(new Error('Loading chunk failed'))

describe('a part that loads on demand', () => {
  it('tells that the load failed, and loads the part when the person asks again', async () => {
    const importModule = vi.fn().mockImplementationOnce(lostConnection).mockResolvedValue({ word: 'ready' })
    openPart(importModule)
    expect(screen.getByText('loading')).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'again' }))
    expect(screen.getByText('loading')).toBeInTheDocument()
    expect(await screen.findByText('ready')).toBeInTheDocument()
    expect(importModule).toHaveBeenCalledTimes(2)
  })

  it('loads the part when the connection returns', async () => {
    openPart(vi.fn().mockImplementationOnce(lostConnection).mockResolvedValue({ word: 'ready' }))
    await screen.findByRole('button', { name: 'again' })
    act(() => { window.dispatchEvent(new Event('online')) })
    expect(await screen.findByText('ready')).toBeInTheDocument()
  })

  it('does not load again by itself while each load fails', async () => {
    const importModule = vi.fn(lostConnection)
    openPart(importModule)
    await screen.findByRole('button', { name: 'again' })
    await act(async () => { await Promise.resolve() })
    expect(importModule).toHaveBeenCalledOnce()
  })
})
