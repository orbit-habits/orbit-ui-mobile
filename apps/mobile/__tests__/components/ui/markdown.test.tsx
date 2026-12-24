import { describe, expect, it, vi, beforeEach } from 'vitest'
import { Profiler, isValidElement, type ReactElement } from 'react'
import { StyleSheet, Text } from 'react-native'
import { Tokenizer } from 'marked'
import type { useMarkdownHookOptions } from 'react-native-marked'
import { MessageBubble } from '@/components/message-bubble'
import { makeHeldHabitMessage } from '@orbit/shared/test-support/chat-fixtures'
import { Markdown } from '@/components/ui/markdown'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

const TestRenderer = require('react-test-renderer')
const { default: useMarkdown } = await vi.importActual<{ default: typeof import('react-native-marked').useMarkdown }>('react-native-marked/src/hooks/useMarkdown')

const themeSelection = vi.hoisted((): { currentScheme: 'purple'; currentTheme: 'dark' | 'light' } => ({
  currentScheme: 'purple',
  currentTheme: 'dark',
}))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => themeSelection }))

const openURL = vi.fn((_url: string) => Promise.resolve())
vi.mock('react-native', async (importOriginal) => ({
  ...await importOriginal<typeof import('react-native')>(),
  Linking: { openURL: (url: string) => openURL(url) },
  Text: 'Text',
  TouchableHighlight: 'TouchableHighlight',
}))

vi.mock('react-native-marked/src/components/MDImage', () => ({ default: 'Image' }))
vi.mock('react-native-marked/src/components/MDSvg', () => ({ default: 'Image' }))
vi.mock('react-native-marked/src/components/MDList', () => ({
  default: ({ li }: { li: ReactElement[] }) => <section>{li}</section>,
}))
vi.mock('react-native-marked/src/components/MDTable', () => ({ default: 'Table' }))

const renderSelection = vi.hoisted(() => ({ current: false }))
const markedProps: { current: Record<string, unknown> | null } = { current: null }
vi.mock('react-native-marked', async () => {
  const { default: Renderer } = await vi.importActual<{ default: typeof import('react-native-marked').Renderer }>('react-native-marked/src/lib/Renderer')
  return {
    __esModule: true,
    default: (props: Record<string, unknown>) => {
      markedProps.current = props
      return renderSelection.current ? <ParsedMarkdown content={props.value as string} options={props} /> : null
    },
    Renderer,
    MarkedTokenizer: Tokenizer,
  }
})

interface NativeLinkProps {
  onPress?: () => void
  onPressIn?: () => void
  onPressOut?: () => void
  accessibilityRole?: string
  style: { color?: string; backgroundColor?: string; textDecorationLine?: string }[]
}

interface CapturedRenderer {
  link(children: unknown, href: string): ReactElement
}

function renderLink(element: ReactElement) {
  let tree: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(element) })
  return {
    get props(): NativeLinkProps { return tree.root.findAllByType('Text')[0].props },
    get nestedProps(): NativeLinkProps { return tree.root.findAllByType('Text')[1].props },
  }
}

function resetCapturedMarkedProps(): void {
  markedProps.current = null
}

function renderMarkdown(props: Parameters<typeof Markdown>[0]): Record<string, unknown> {
  resetCapturedMarkedProps()
  TestRenderer.act(() => {
    TestRenderer.create(<Markdown {...props} />)
  })
  if (!markedProps.current) throw new Error('Markdown did not render react-native-marked')
  return markedProps.current
}

function ParsedMarkdown({ content, options }: { content: string; options: useMarkdownHookOptions }) {
  return <>{useMarkdown(content, options)}</>
}

function renderParsedMarkdown(content: string, tone?: Parameters<typeof Markdown>[0]['tone']) {
  const props = renderMarkdown({ children: content, tone })
  let tree: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(<ParsedMarkdown content={content} options={props} />) })
  return tree
}

const setStringAsync = vi.hoisted(() => vi.fn())
vi.mock('expo-clipboard', () => ({ setStringAsync }))
vi.mock('@/hooks/use-habits', () => ({
  useHabits: () => ({ data: { habitsById: new Map() } }), useLogHabit: () => ({ mutate: vi.fn() }),
  useBulkCreateHabits: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

vi.mock('@/hooks/use-habit-queries', () => {

return { useHabits: () => ({ data: { habitsById: new Map() } }) }
})

vi.mock('@/hooks/use-habit-logging', () => {

return { useLogHabit: () => ({ mutate: vi.fn() }) }
})

vi.mock('@/hooks/use-bulk-create-habits', () => {

return { useBulkCreateHabits: () => ({ mutateAsync: vi.fn(), isPending: false }) }
})
vi.mock('@/hooks/use-resolve-clarification', () => ({ useResolveClarification: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: 'Pacific/Honolulu' } }) }))
vi.mock('@/hooks/use-time-format', () => ({ useTimeFormat: () => ({ displayTime: (value: string) => value }) }))

it('sets a code block in the mono font', () => {
  const code = renderParsedMarkdown('```\nconst day = 1\n```', 'thread').root.findAllByType('Text')
    .find((node: { props: { children?: unknown } }) => node.props.children === 'const day = 1')
  expect(StyleSheet.flatten(code.props.style)).toMatchObject({ fontFamily: 'GeistMono_500Medium' })
})

it.each(['ai', 'user'] as const)('keeps %s message text selectable through the native renderer', role => {
  const content = 'A paragraph with **emphasis**, *italics*, `code` and a [link](https://example.com).'
  let tree: ReturnType<typeof TestRenderer.create>
  renderSelection.current = true
  try {
    TestRenderer.act(() => {
      tree = TestRenderer.create(<MessageBubble message={makeHeldHabitMessage({ role, content, pendingOperations: [] })} />)
    })
    expect(tree!.root.findAll((node: { props: { accessibilityRole?: string } }) => node.props.accessibilityRole === 'button')).toHaveLength(0)
    const texts = tree!.root.findAllByType('Text')
    expect(texts.length).toBeGreaterThan(role === 'ai' ? 4 : 0)
    for (const text of texts) expect(text.props.selectable).toBe(true)
  } finally {
    renderSelection.current = false
    TestRenderer.act(() => { tree?.unmount() })
  }
})

describe('mobile Markdown wrapper', () => {
  describe.each([false, true])('list image labels with linked=%s', (linked) => {
    it.each([false, true])('keeps list prose inline with nested=%s', (nested) => {
      const image = '![alt](image.png)'
      const content = `- before ${linked ? `[${image}](https://example.com/path)` : image} after${nested ? '\n  - nested' : ''}`
      const tree = renderParsedMarkdown(content)
      const item = tree.root.findAllByType('View')[0]
      const inline = item.children.filter((child: { type: unknown }) => child.type === 'Text')
      expect(inline, 'list item must have one inline text flow').toHaveLength(1)
      const leaves = inline[0].findAllByType('Text').flatMap((node: { children: unknown[] }) => node.children.filter((child) => typeof child === 'string'))
      expect(leaves.join('')).toBe('before alt after')
      expect(tree.root.findAllByType('Image')).toHaveLength(0)
      if (nested) {
        expect(item.children).toHaveLength(2)
        expect(inline[0].findAllByType('section')).toHaveLength(0)
        expect(item.findAllByType('section')).toHaveLength(1)
      }
      if (linked) {
        const link = inline[0].findAllByType('Text').find((node: { props: NativeLinkProps }) => node.props.accessibilityRole === 'link')
        link.props.onPress()
        expect(openURL).toHaveBeenCalledExactlyOnceWith('https://example.com/path')
      }
    })
  })

  describe.each([false, true])('inline image labels with linked=%s', (linked) => {
    it.each(['alt', 'first  \nsecond'])('keeps the label in one inline sentence: %s', (source) => {
      const image = `![${source}](image.png)`
      const content = `before ${linked ? `[${image}](https://example.com/path)` : image} after`
      const tree = renderParsedMarkdown(content)
      const paragraphs = tree.root.findAllByType('View')
      const paragraph = paragraphs[0]
      expect(paragraph.children, 'paragraph must have one inline text flow').toHaveLength(1)
      expect(paragraph.children[0].type).toBe('Text')
      const leaves = paragraph.findAllByType('Text').flatMap((node: { children: unknown[] }) => node.children.filter((child) => typeof child === 'string'))
      expect(leaves.join('')).toBe(`before ${source.replace('  \n', '\n')} after`)
      expect(tree.root.findAllByType('Image')).toHaveLength(0)
      if (linked) {
        const link = paragraph.findAllByType('Text').find((node: { props: NativeLinkProps }) => node.props.accessibilityRole === 'link')
        link.props.onPress()
        expect(openURL).toHaveBeenCalledExactlyOnceWith('https://example.com/path')
      }
    })
  })

  it.each([
    ['![outer ![](inner.png "inner title") after](outer.png)', 'outer inner title after'],
    ['![![](inner.png)](outer.png "outer title")', 'outer title'],
    ['![outer [inner][ref]](image.png)\n\n[ref]: https://example.com', 'outer inner'],
    ['![outer [inner][ref]][picture]\n\n[ref]: https://example.com\n[picture]: image.png', 'outer inner'],
    ['![](image.png "**literal**")', '**literal**'],
    ['[![](image.png "**literal**")](https://example.com/path)', '**literal**'],
  ])('preserves document context and literal titles: %s', (content, label) => {
    const tree = renderParsedMarkdown(content)
    const text = tree.root.findAllByType('Text').find((node: { children: unknown[] }) => node.children.every((child) => typeof child === 'string'))
    expect(text.children.join('')).toBe(label)
    expect(tree.root.findAllByType('Image')).toHaveLength(0)
    if (content.startsWith('[!')) {
      expect(text.props.accessibilityRole).toBe('link')
      text.props.onPress()
      expect(openURL).toHaveBeenCalledExactlyOnceWith('https://example.com/path')
    } else {
      expect(text.props.style).toMatchObject({ color: createTokensV2('purple', 'dark').fg2 })
      expect(openURL).not.toHaveBeenCalled()
    }
  })

  describe.each(['bare', 'linked'])('%s image labels', (context) => {
    it.each([
      ['**bold**', 'bold'],
      ['A &amp; B', 'A & B'],
      ['a \\* b', 'a * b'],
      ['**bold** <b title="&amp;">x</b>', 'bold <b title="&amp;">x</b>'],
      ['***nested*** ~~removed~~ `&amp;`', 'nested removed &amp;'],
      ['&#42;literal&#42; &amp;amp; &#x1F680; \\&amp;', '*literal* &amp; 🚀 &amp;'],
    ])('renders semantic plain text for %s', (source, label) => {
      const image = `![${source}](https://example.com/i.png)`
      const content = context === 'linked' ? `[${image}](https://example.com/path)` : image
      const tree = renderParsedMarkdown(content)
      const text = tree.root.findAllByType('Text').find((node: { children: unknown[] }) => node.children.every((child) => typeof child === 'string'))
      expect(text.children.join('')).toBe(label)
      expect(tree.root.findAllByType('Image')).toHaveLength(0)
      if (context === 'linked') {
        expect(text.props.accessibilityRole).toBe('link')
        text.props.onPress()
        expect(openURL).toHaveBeenCalledExactlyOnceWith('https://example.com/path')
      } else {
        expect(text.props.style).toMatchObject({ color: createTokensV2('purple', 'dark').fg2 })
        expect(openURL).not.toHaveBeenCalled()
      }
    })
  })

  beforeEach(() => {
    openURL.mockClear()
    themeSelection.currentTheme = 'dark'
  })

  it('blocks unsafe linked images before they can open a URL', () => {
    const tree = renderParsedMarkdown('[![alt](https://example.com/i.png)](javascript:alert(1))')
    const pressable = tree.root.findAll((node: { props: NativeLinkProps }) => typeof node.props.onPress === 'function')
    expect(pressable).toHaveLength(0)
    expect(tree.root.findAllByType('Text').some((node: { children: unknown[] }) => node.children.join('') === 'alt')).toBe(true)
    expect(tree.root.findAllByType('Image')).toHaveLength(0)
    expect(openURL).not.toHaveBeenCalled()
  })

  it('opens safe linked images through their accessible text label', () => {
    const tree = renderParsedMarkdown('[![alt](https://example.com/i.png)](https://example.com/path)')
    const link = tree.root.findAllByType('Text').find((node: { props: NativeLinkProps }) => node.props.accessibilityRole === 'link')
    expect(link).toBeDefined()
    expect(link.children.join('')).toBe('alt')
    expect(typeof link.props.onPress).toBe('function')
    link.props.onPress()
    expect(openURL).toHaveBeenCalledExactlyOnceWith('https://example.com/path')
    expect(tree.root.findAllByType('Image')).toHaveLength(0)
  })

  it.each([
    ['![alt](https://example.com/i.png)', 'alt'],
    ['![](https://example.com/i.png "title")', 'title'],
    ['![<b>alt</b>](https://example.com/i.png)', '<b>alt</b>'],
  ])('renders a bare image as themed text: %s', (content, label) => {
    const tree = renderParsedMarkdown(content)
    const text = tree.root.findAllByType('Text').find((node: { props: { children: unknown } }) => node.props.children === label)
    expect(text).toBeDefined()
    expect(text.props.style).toMatchObject({ color: createTokensV2('purple', 'dark').fg2 })
    expect(tree.root.findAllByType('Image')).toHaveLength(0)
    expect(openURL).not.toHaveBeenCalled()
  })

  it('passes the content through as the markdown value', () => {
    const props = renderMarkdown({ children: '# Hello' })
    expect(props.value).toBe('# Hello')
  })

  it('opens http(s) and mailto links', () => {
    const props = renderMarkdown({ children: 'x' })
    const renderer = props.renderer as CapturedRenderer

    for (const href of ['https://orbit.app', 'http://example.com', 'mailto:a@b.com']) {
      const element = renderer.link(['label'], href)
      expect(isValidElement(element)).toBe(true)
      const link = renderLink(element)
      expect(typeof link.props.onPress).toBe('function')
      expect(link.props.accessibilityRole).toBe('link')
      link.props.onPress?.()
    }

    expect(openURL).toHaveBeenCalledTimes(3)
    expect(openURL).toHaveBeenCalledWith('https://orbit.app')
  })

  it('refuses to open javascript: and data: link schemes', () => {
    const props = renderMarkdown({ children: 'x' })
    const renderer = props.renderer as CapturedRenderer

    for (const href of ['javascript:alert(1)', 'data:text/html,<script>']) {
      const link = renderLink(renderer.link(['label'], href))
      expect(link.props.onPress).toBeUndefined()
      expect(link.props.onPressIn).toBeUndefined()
      expect(link.props.onPressOut).toBeUndefined()
      expect(link.props.accessibilityRole).toBeUndefined()
      const styles = props.styles as { text: { color: string } }
      expect(link.props.style.at(-1)).toMatchObject({ color: styles.text.color, textDecorationLine: 'none' })
    }
    expect(openURL).not.toHaveBeenCalled()
  })

  it('forces a transparent background on the rendered flat list', () => {
    const props = renderMarkdown({ children: 'x' })
    const flatListProps = props.flatListProps as { style?: { backgroundColor?: string } }
    expect(flatListProps.style?.backgroundColor).toBe('transparent')
  })

  it.each(['dark', 'light'] as const)('uses neutral underlined links on raised surfaces in %s mode', (mode) => {
    themeSelection.currentTheme = mode
    const { currentScheme, currentTheme } = useAppTheme()
    const tokens = createTokensV2(currentScheme, currentTheme)
    for (const tone of ['default', 'muted'] as const) {
      const props = renderMarkdown({ children: 'x', tone })
      const styles = props.styles as { link: { color: string; textDecorationLine: string } }
      const theme = props.theme as { colors: { link: string } }
      expect(styles.link.color).toBe(tokens.fg1)
      expect(theme.colors.link).toBe(tokens.fg1)
      expect(styles.link.textDecorationLine).toBe('underline')
    }
  })

  it.each(['default', 'muted', 'thread'] as const)('restores the link after pressing in %s prose, including nested text', (tone) => {
    const props = renderMarkdown({ children: 'x', tone })
    const renderer = props.renderer as CapturedRenderer
    const { currentScheme, currentTheme } = useAppTheme()
    const tokens = createTokensV2(currentScheme, currentTheme)
    const styles = props.styles as { link: { color: string } }
    const link = renderLink(renderer.link([<Text key="bold" style={styles.link}>label</Text>], 'https://orbit.app'))
    const colorOf = (props: NativeLinkProps) => StyleSheet.flatten(props.style).color
    const underlineOf = (props: NativeLinkProps) => StyleSheet.flatten(props.style).textDecorationLine
    expect(colorOf(link.props)).toBe(tokens.fg1)
    TestRenderer.act(() => { link.props.onPressIn?.() })
    expect(colorOf(link.props)).toBe(tokens.fg2)
    expect(colorOf(link.nestedProps)).toBe(tokens.fg2)
    TestRenderer.act(() => { link.props.onPressOut?.() })
    expect(colorOf(link.props)).toBe(tokens.fg1)
    expect(colorOf(link.nestedProps)).toBe(tokens.fg1)
    expect(underlineOf(link.props)).toBe('underline')
    expect(openURL).not.toHaveBeenCalled()
  })

  it('renders nothing on press in and press out of a link', () => {
    const props = renderMarkdown({ children: 'x' })
    const renderer = props.renderer as CapturedRenderer
    let renders = 0
    const link = renderLink(<Profiler id="link" onRender={() => { renders += 1 }}>{renderer.link(['label'], 'https://orbit.app')}</Profiler>)
    const before = renders
    TestRenderer.act(() => { link.props.onPressIn?.() })
    TestRenderer.act(() => { link.props.onPressOut?.() })
    expect(renders - before).toBe(0)
  })

  it('renders nested text in a rejected link with the muted body treatment', () => {
    const props = renderMarkdown({ children: 'x', tone: 'muted' })
    const renderer = props.renderer as CapturedRenderer
    const styles = props.styles as { text: { color: string }; link: { color: string } }
    const link = renderLink(renderer.link([<Text key="bold" style={styles.link}>label</Text>], 'javascript:alert(1)'))
    expect(link.nestedProps.style.at(-1)).toMatchObject({ color: styles.text.color, textDecorationLine: 'none' })
  })

  it('themes text with a different color for muted descriptions', () => {
    const defaultProps = renderMarkdown({ children: 'x' })
    const mutedProps = renderMarkdown({ children: 'x', tone: 'muted' })
    const defaultStyles = defaultProps.styles as { text: { color: string } }
    const mutedStyles = mutedProps.styles as { text: { color: string } }
    expect(defaultStyles.text.color).not.toBe(mutedStyles.text.color)
  })

  it('paints thread prose at 16/24 in the first foreground tone', () => {
    const props = renderMarkdown({ children: '# Heading', tone: 'thread' })
    const styles = props.styles as {
      text: { color: string; fontSize: number; lineHeight: number }
      paragraph: { marginVertical: number; paddingVertical?: number }
      h1: { color: string }
      link: { color: string }
    }
    const { currentScheme, currentTheme } = useAppTheme()
    const tokens = createTokensV2(currentScheme, currentTheme)
    expect(styles.text).toMatchObject({ color: tokens.fg1, fontSize: 16, lineHeight: 24 })
    expect(styles.paragraph).toEqual({ marginVertical: 0, paddingVertical: 0 })
    const flatListProps = props.flatListProps as { ItemSeparatorComponent?: () => ReactElement }
    expect(flatListProps.ItemSeparatorComponent).toBeDefined()
    expect(styles.text.color).toBe(styles.h1.color)
    expect(styles.link.color).toBe(styles.text.color)
  })

  it.each(['default', 'muted', 'thread'] as const)('paints quoted %s prose in the third foreground tone and keeps bold in its own tone, as web does', (tone) => {
    const tree = renderParsedMarkdown('> quoted **words**\n\nplain', tone)
    const { currentScheme, currentTheme } = useAppTheme()
    const tokens = createTokensV2(currentScheme, currentTheme)
    const colorOf = (node: { props: { style?: unknown } }) =>
      [node.props.style].flat(Infinity).reduce<string | undefined>(
        (color, style) => (style && typeof style === 'object' && 'color' in style ? String(style.color) : color),
        undefined,
      )
    const leafColor = (text: string) => {
      const node = tree.root.findAllByType('Text').find((candidate: { children: unknown[] }) => candidate.children.includes(text))
      if (!node) throw new Error(`no text node for ${text}`)
      return colorOf(node)
    }
    expect(leafColor('quoted ')).toBe(tokens.fg3)
    const strongColor = { default: tokens.fg1, muted: tokens.fg2, thread: tokens.fg1 }[tone]
    expect(leafColor('words')).toBe(strongColor)
    const bodyColor = { default: tokens.fg2, muted: tokens.fg3, thread: tokens.fg1 }[tone]
    expect(leafColor('plain')).toBe(bodyColor)
  })

  it('keeps prose shrinkable and maps headings to the shared type roles', () => {
    const props = renderMarkdown({ children: '# Heading' })
    const styles = props.styles as {
      text: { flexShrink?: number }
      link: { flexShrink?: number }
      h1: { fontSize: number; fontFamily: string }
      h2: { fontSize: number }
      h3: { fontSize: number; fontFamily: string }
    }
    const flatListProps = props.flatListProps as { style?: { minWidth?: number } }

    expect(styles.text.flexShrink).toBe(1)
    expect(styles.link.flexShrink).toBe(1)
    expect(styles.h1).toMatchObject({ fontSize: 28, fontFamily: 'Geist_500Medium' })
    expect(styles.h2.fontSize).toBe(22)
    expect(styles.h3).toMatchObject({ fontSize: 17, fontFamily: 'Geist_400Regular' })
    expect(flatListProps.style?.minWidth).toBe(0)
  })
})


describe('Astra block copying', () => {
  it.each([
    ['```sh\nprintf "<tag> & café"  \n  next\n```', ['printf "<tag> & café"  \n  next']],
    ['```\nfirst\n```\n\n    second', ['first', 'second']],
    ['A paragraph and `inline code`.', []],
  ])('copies only reply blocks in %s and confirms each independently', async (content, blocks) => {
    vi.useFakeTimers()
    setStringAsync.mockClear()
    renderSelection.current = true
    let tree: ReturnType<typeof TestRenderer.create>
    try {
      TestRenderer.act(() => { tree = TestRenderer.create(<MessageBubble message={makeHeldHabitMessage({ role: 'ai', content, pendingOperations: [] })} />) })
      const buttons = () => tree!.root.findAllByType('Pressable').filter((node: { props: { accessibilityRole?: string } }) => node.props.accessibilityRole === 'button')
      expect(buttons()).toHaveLength(blocks.length)
      for (const [index, text] of blocks.entries()) {
        await TestRenderer.act(async () => { await buttons()[index].props.onPress() })
        expect(setStringAsync).toHaveBeenLastCalledWith(text)
        expect(buttons()[index].props.accessibilityLabel).toBe('chat.blockCopy.copied')
        const liveRegions = tree!.root.findAllByType('Text').filter((node: { props: { accessibilityLiveRegion?: string } }) => node.props.accessibilityLiveRegion === 'polite')
        expect(liveRegions[index].props.children).toBe('chat.blockCopy.copied')
        for (const other of buttons().filter((_: unknown, otherIndex: number) => otherIndex !== index)) expect(other.props.accessibilityLabel).toBe('chat.blockCopy.copy')
        TestRenderer.act(() => { vi.advanceTimersByTime(5000) })
        expect(buttons()[index].props.accessibilityLabel).toBe('chat.blockCopy.copy')
        expect(liveRegions[index].props.children).toBe('')
      }
      const texts = tree!.root.findAllByType('Text')
      for (const text of blocks) expect(texts.some((node: { props: { children: unknown; selectable?: boolean } }) => node.props.children === text && node.props.selectable)).toBe(true)
    } finally {
      renderSelection.current = false
      TestRenderer.act(() => tree?.unmount())
      vi.useRealTimers()
    }
  })

  it('preserves copied feedback when more reply prose streams in', async () => {
    vi.useFakeTimers()
    renderSelection.current = true
    const content = '```\nkeep me\n```\n\nA reply'
    let tree: ReturnType<typeof TestRenderer.create>
    try {
      const message = makeHeldHabitMessage({ role: 'ai', content, pendingOperations: [] })
      TestRenderer.act(() => { tree = TestRenderer.create(<MessageBubble message={message} />) })
      const button = tree!.root.findAllByType('Pressable')[0]
      const region = tree!.root.findAllByType('Text').find((node: { props: { accessibilityLiveRegion?: string } }) => node.props.accessibilityLiveRegion === 'polite')
      await TestRenderer.act(async () => { await button.props.onPress() })
      TestRenderer.act(() => { tree!.update(<MessageBubble message={{ ...message }} />) })
      expect(tree!.root.findAllByType('Pressable')[0]).toBe(button)
      TestRenderer.act(() => { tree!.update(<MessageBubble message={{ ...message, content: `${content} that continues.` }} />) })
      expect(tree!.root.findAllByType('Pressable')[0]).toBe(button)
      expect(tree!.root.findAllByType('Text').find((node: { props: { accessibilityLiveRegion?: string } }) => node.props.accessibilityLiveRegion === 'polite')).toBe(region)
      expect(button.props.accessibilityLabel).toBe('chat.blockCopy.copied')
      TestRenderer.act(() => { vi.advanceTimersByTime(5000) })
      expect(button.props.accessibilityLabel).toBe('chat.blockCopy.copy')
    } finally {
      renderSelection.current = false
      TestRenderer.act(() => tree?.unmount())
      vi.useRealTimers()
    }
  })

  it.each([
    ['quote', '> ```\n> keep me\n> ```', '\n>\n> More prose.'],
    ['list', '- item\n\n  ```\n  keep me\n  ```', '\n\n  More prose.'],
  ])('preserves nested %s copy feedback and attention while prose streams in', async (_context, content, appended) => {
    vi.useFakeTimers()
    renderSelection.current = true
    let tree: ReturnType<typeof TestRenderer.create>
    try {
      const message = makeHeldHabitMessage({ role: 'ai', content, pendingOperations: [] })
      TestRenderer.act(() => { tree = TestRenderer.create(<MessageBubble message={message} />) })
      const button = tree!.root.findAllByType('Pressable')[0]
      const region = tree!.root.findAllByType('Text').find((node: { props: { accessibilityLiveRegion?: string } }) => node.props.accessibilityLiveRegion === 'polite')
      await TestRenderer.act(async () => { await button.props.onPress(); button.props.onFocus(); button.props.onHoverIn() })
      TestRenderer.act(() => { tree!.update(<MessageBubble message={{ ...message, content: content + appended }} />) })
      const updatedButton = tree!.root.findAllByType('Pressable')[0]
      expect(updatedButton.props.accessibilityLabel).toBe('chat.blockCopy.copied')
      expect(updatedButton).toBe(button)
      expect(tree!.root.findAllByType('Text').find((node: { props: { accessibilityLiveRegion?: string } }) => node.props.accessibilityLiveRegion === 'polite')).toBe(region)
      expect(region.props.children).toBe('chat.blockCopy.copied')
      TestRenderer.act(() => { vi.advanceTimersByTime(6000) })
      expect(button.props.accessibilityLabel).toBe('chat.blockCopy.copied')
      TestRenderer.act(() => { button.props.onBlur() })
      TestRenderer.act(() => { vi.advanceTimersByTime(6000) })
      expect(button.props.accessibilityLabel).toBe('chat.blockCopy.copied')
      TestRenderer.act(() => { button.props.onHoverOut() })
      TestRenderer.act(() => { vi.advanceTimersByTime(5000) })
      expect(button.props.accessibilityLabel).toBe('chat.blockCopy.copy')
    } finally {
      renderSelection.current = false
      TestRenderer.act(() => tree?.unmount())
      vi.useRealTimers()
    }
  })

  it.each(['focus', 'hover'])('retains copied feedback during %s and resets after attention leaves', async (attention) => {
    vi.useFakeTimers()
    renderSelection.current = true
    let tree: ReturnType<typeof TestRenderer.create>
    try {
      TestRenderer.act(() => { tree = TestRenderer.create(<MessageBubble message={makeHeldHabitMessage({ role: 'ai', content: '```\nkeep me\n```', pendingOperations: [] })} />) })
      const button = tree!.root.findAllByType('Pressable')[0]
      await TestRenderer.act(async () => { await button.props.onPress() })
      TestRenderer.act(() => { if (attention === 'focus') button.props.onFocus(); else button.props.onHoverIn() })
      TestRenderer.act(() => { vi.advanceTimersByTime(6000) })
      expect(button.props.accessibilityLabel).toBe('chat.blockCopy.copied')
      TestRenderer.act(() => { if (attention === 'focus') button.props.onBlur(); else button.props.onHoverOut() })
      TestRenderer.act(() => { vi.advanceTimersByTime(5000) })
      expect(button.props.accessibilityLabel).toBe('chat.blockCopy.copy')
    } finally {
      renderSelection.current = false
      TestRenderer.act(() => tree?.unmount())
      vi.useRealTimers()
    }
  })

  it('does not confirm a pending or rejected native block write and allows retry', async () => {
    renderSelection.current = true
    let tree: ReturnType<typeof TestRenderer.create>
    try {
      TestRenderer.act(() => { tree = TestRenderer.create(<MessageBubble message={makeHeldHabitMessage({ role: 'ai', content: '```\nkeep me\n```', pendingOperations: [] })} />) })
      const button = tree!.root.findAllByType('Pressable')[0]
      setStringAsync.mockRejectedValueOnce(new Error('Clipboard unavailable'))
      await TestRenderer.act(async () => { button.props.onPress(); await Promise.resolve() })
      expect(button.props.accessibilityLabel).toBe('chat.blockCopy.copy')
      expect(tree!.root.findAllByType('Text').some((node: { props: { children: unknown } }) => node.props.children === 'chat.blockCopy.copyError')).toBe(true)
      let finishWrite!: (written: boolean) => void
      const write = new Promise<boolean>((resolve) => { finishWrite = resolve })
      setStringAsync.mockReturnValueOnce(write)
      await TestRenderer.act(async () => { button.props.onPress(); await Promise.resolve() })
      expect(setStringAsync).toHaveBeenLastCalledWith('keep me')
      expect(button.props.accessibilityLabel).toBe('chat.blockCopy.copy')
      await TestRenderer.act(async () => { finishWrite(true); await write })
      expect(button.props.accessibilityLabel).toBe('chat.blockCopy.copied')
      expect(tree!.root.findAllByType('Text').some((node: { props: { children: unknown } }) => node.props.children === 'chat.blockCopy.copyError')).toBe(false)
    } finally {
      renderSelection.current = false
      TestRenderer.act(() => tree?.unmount())
    }
  })

  it('never gives user code blocks a control', () => {
    renderSelection.current = true
    let tree: ReturnType<typeof TestRenderer.create>
    try {
      TestRenderer.act(() => { tree = TestRenderer.create(<MessageBubble message={makeHeldHabitMessage({ role: 'user', content: '```\nprivate\n```', pendingOperations: [] })} />) })
      expect(tree!.root.findAllByType('Pressable')).toHaveLength(0)
      expect(tree!.root.findAllByType('Text').some((node: { props: { children: unknown; selectable?: boolean } }) => String(node.props.children).includes('private') && node.props.selectable)).toBe(true)
    } finally {
      renderSelection.current = false
      TestRenderer.act(() => tree?.unmount())
    }
  })
})
