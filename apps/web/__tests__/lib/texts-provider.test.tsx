import { act, Component, startTransition, useState, type ReactNode } from 'react'
import { createRoot, hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { fireEvent } from '@testing-library/react'
import { useTranslations } from 'next-intl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { renderedTexts } from '@/lib/rendered-texts'
import { TextsProvider } from '@/lib/texts-provider'

vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }))

const answer = vi.fn<(href: string) => Promise<Response>>()
const reload = vi.fn()
let container: HTMLElement
let root: Root | undefined
let shown: string[]
let address = 0

function Words() {
  const t = useTranslations()
  const [presses, setPresses] = useState(0)
  return <button onClick={() => setPresses((count) => count + 1)}>{t('common.save')} {presses}</button>
}

class FailureScreen extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  override render() {
    return this.state.failed ? <button onClick={() => this.setState({ failed: false })}>failure</button> : this.props.children
  }
}

const app = (locale: string, href: string) => (
  <FailureScreen><TextsProvider locale={locale} href={href}><Words /></TextsProvider></FailureScreen>
)
const nextHref = (locale: string) => `/texts/${locale}.${address += 1}.json`
const press = () => fireEvent.click(container.querySelector('button')!)
const pass = (milliseconds: number) => act(async () => { await vi.advanceTimersByTimeAsync(milliseconds) })

async function open(locale: string, href: string) {
  await act(async () => {
    root ??= createRoot(container)
    startTransition(() => root!.render(app(locale, href)))
  })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.stubGlobal('fetch', answer)
  vi.stubGlobal('location', { reload })
  sessionStorage.clear()
  reload.mockReset()
  answer.mockReset()
  answer.mockImplementation(async (href) => Response.json(href.includes('pt-BR') ? ptBR : en))
  container = document.createElement('div')
  document.body.append(container)
  shown = []
  new MutationObserver(() => shown.push(container.textContent)).observe(container, { childList: true, subtree: true, characterData: true })
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  container.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the texts of the client components', () => {
  it('keeps the words of the server until the file arrives, and then answers a press', async () => {
    const href = nextHref('pt-BR')
    renderedTexts.set(href, ptBR)
    container.innerHTML = renderToString(app('pt-BR', href))
    renderedTexts.delete(href)
    let release!: (response: Response) => void
    answer.mockReturnValue(new Promise((resolve) => { release = resolve }))
    const recovered = vi.fn()

    await act(async () => { startTransition(() => { root = hydrateRoot(container, app('pt-BR', href), { onRecoverableError: recovered }) }) })
    expect(container).toHaveTextContent(`${ptBR.common.save} 0`)
    await act(async () => release(Response.json(ptBR)))
    press()

    expect(container).toHaveTextContent(`${ptBR.common.save} 1`)
    expect(recovered).not.toHaveBeenCalled()
    expect(shown.every((words) => words.includes(ptBR.common.save))).toBe(true)
  })

  it('shows the old language until the new one is complete, and keeps the state of the page', async () => {
    await open('en', nextHref('en'))
    press()
    let release!: (response: Response) => void
    answer.mockReturnValue(new Promise((resolve) => { release = resolve }))

    await open('pt-BR', nextHref('pt-BR'))
    expect(container).toHaveTextContent(`${en.common.save} 1`)
    await act(async () => release(Response.json(ptBR)))

    expect(container).toHaveTextContent(`${ptBR.common.save} 1`)
    expect(shown.every((words) => words.includes(en.common.save) || words.includes(ptBR.common.save))).toBe(true)
  })

  it('asks for the file one time for all the renders of a document', async () => {
    const href = nextHref('en')
    await open('en', href)
    await open('en', href)

    expect(answer.mock.calls).toEqual([[href]])
  })

  it('tries again when the connection drops one time', async () => {
    answer.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await open('en', nextHref('en'))
    expect(container).toHaveTextContent('')

    await pass(1000)

    expect(container).toHaveTextContent(`${en.common.save} 0`)
  })

  it('ends in the error screen when the file does not arrive, and a new try brings the page back', async () => {
    answer.mockRejectedValue(new TypeError('Failed to fetch'))
    await open('en', nextHref('en'))
    await pass(4000)
    expect(container).toHaveTextContent('failure')
    expect(answer).toHaveBeenCalledTimes(3)

    await pass(1000)
    answer.mockResolvedValue(Response.json(en))
    await act(async () => press())

    expect(container).toHaveTextContent(`${en.common.save} 0`)
  })

  it('ends in the error screen when the connection hangs', async () => {
    answer.mockReturnValue(new Promise(() => undefined))
    await open('en', nextHref('en'))
    await pass(60_000)

    expect(container).toHaveTextContent('failure')
  })

  it('loads the new build one time when a release replaced the file', async () => {
    answer.mockResolvedValue(new Response(null, { status: 404 }))
    await open('en', nextHref('en'))
    await pass(4000)

    expect(reload).toHaveBeenCalledTimes(1)
  })
})
