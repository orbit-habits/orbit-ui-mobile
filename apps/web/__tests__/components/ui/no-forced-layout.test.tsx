import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { installLayoutStep } from '@/__tests__/support/layout-step'
import { Sentence, SentenceWord } from '@/components/kit/sentence'
import { SentenceMid } from '@/components/kit/sentence-mid'
import { PersonalTextDetails } from '@/components/ui/personal-text-details'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useOneBeat } from '@/components/ui/use-one-beat'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

const layout = installLayoutStep()

afterEach(() => { cleanup(); vi.restoreAllMocks() })

function watchSizes(sizes: { scrollHeight: number; clientHeight: number }) {
  const reads: string[] = []
  for (const size of ['scrollHeight', 'clientHeight'] as const) {
    vi.spyOn(HTMLElement.prototype, size, 'get').mockImplementation(() => { reads.push(size); return sizes[size] })
  }
  return reads
}

it('shows the end of a long sentence with an open word on each change and asks for no layout of its own', () => {
  const reads = watchSizes({ scrollHeight: 300, clientHeight: 100 })
  const sentence = (text: string) => <SentenceMid><Sentence><SentenceWord label="What" active onPress={() => {}}>{text}</SentenceWord></Sentence></SentenceMid>
  const { container, rerender } = render(sentence('Walk'))
  const mid = container.querySelector('.k-mid')!
  expect(reads).toEqual([])
  layout()
  expect(mid.scrollTop).toBe(300)

  mid.scrollTop = 0
  reads.length = 0
  rerender(sentence('Walk every day'))
  expect(reads).toEqual([])
  layout()
  expect(mid.scrollTop).toBe(300)
})

it('opens a long sentence with no open word at its start, where a person reads what they review or edit', () => {
  watchSizes({ scrollHeight: 300, clientHeight: 100 })
  const { container } = render(<SentenceMid><Sentence><SentenceWord label="What" onPress={() => {}}>Walk every day</SentenceWord></Sentence></SentenceMid>)
  const mid = container.querySelector('.k-mid')!
  mid.scrollTop = 200
  layout()
  expect(mid.scrollTop).toBe(0)
})

it('finds a clipped name after the browser placed it, and asks for the fonts only after the picture', () => {
  const reads = watchSizes({ scrollHeight: 60, clientHeight: 40 })
  const ready = vi.fn(() => Promise.resolve(document.fonts))
  const known = Object.getOwnPropertyDescriptor(document.fonts, 'ready')
  Object.defineProperty(document.fonts, 'ready', { configurable: true, get: ready })
  try {
    render(<PersonalTextDetails>Read for 20 minutes</PersonalTextDetails>)
    expect(reads).toEqual([])
    layout()
    expect(screen.getByRole('button', { name: 'Read for 20 minutes' })).toBeInTheDocument()
    expect(ready).not.toHaveBeenCalled()
  } finally {
    if (known) Object.defineProperty(document.fonts, 'ready', known)
    else Reflect.deleteProperty(document.fonts, 'ready')
  }
})

it('measures the words of the views after the browser placed them', () => {
  const measure = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.hasAttribute('data-segmented-control')) return new DOMRect(0, 0, 100, 20)
    return new DOMRect([...this.parentElement!.children].indexOf(this) * 80, 0, 70, 20)
  })
  render(<SegmentedControl label="Views" value="a" onChange={() => {}} options={[{ value: 'a', label: 'All' }, { value: 'b', label: 'General' }]} />)
  expect(measure).not.toHaveBeenCalled()
  layout()
  expect(screen.getByRole('button', { name: 'Views: All' })).toBeInTheDocument()
})

function Shape() {
  useOneBeat()
  return <i />
}

it('puts all the waiting shapes on one beat with one read after the next picture', async () => {
  const beats = Array.from({ length: 6 }, () => Object.assign(Object.create(CSSAnimationDouble.prototype) as CSSAnimationDouble, { animationName: 'k-wave-in', startTime: 0 }))
  const read = vi.fn(() => beats)
  vi.stubGlobal('CSSAnimation', CSSAnimationDouble)
  Object.assign(document, { getAnimations: read, timeline: { currentTime: 90_000 } })
  try {
    render(<>{beats.map((_, index) => <Shape key={index} />)}</>)
    expect(read).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(beats.map((beat) => beat.startTime)).toEqual(beats.map(() => 90_000)))
    expect(read).toHaveBeenCalledOnce()
  } finally {
    Reflect.deleteProperty(document, 'getAnimations')
    Reflect.deleteProperty(document, 'timeline')
    vi.unstubAllGlobals()
  }
})

class CSSAnimationDouble { animationName = ''; startTime = 0 }
