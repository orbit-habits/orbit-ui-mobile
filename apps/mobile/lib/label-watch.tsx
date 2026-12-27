import { createContext, forwardRef, isValidElement, use, useEffect, useRef, type ComponentProps, type ElementRef, type ReactNode } from 'react'
import * as Sentry from '@sentry/react-native'
import { Dimensions, PixelRatio, type TextLayoutEvent } from 'react-native'

/**
 * A development build measures each text that the app draws and reports an app label that takes a second line, and an app text that ends in an ellipsis,
 * because `DESIGN.md` (Bans) refuses both from 360 wide. A text that the person typed (`fit="user"`) may end in an ellipsis, and a sentence (`fit="prose"`) may wrap.
 * A label is a text in a control, a header or a `Text` with `fit="label"`. Above the font scale of 1.3 a label may wrap (`DESIGN.md`, Large accessibility text).
 * A text lays out again while its screen or its row moves in, so only a layout that stays for `SETTLED_MS` counts. A text with no box, or beside the window
 * (a page of a pager that is not in view), is one that no person sees. Each report names its launch, and the first measured text sends `ready`,
 * after `lib/sentry-init`, so the flow `.maestro/flows/labels-fit-every-page.yaml` reads the reports of the launch that it drove from the local Sentry.
 */
export const LABEL_CHECK = { ready: 'label-check.ready', fault: 'label-check.fault' } as const

const LABEL_ROLES = new Set(['button', 'header', 'link', 'tab', 'menuitem', 'radio', 'switch', 'checkbox', 'togglebutton'])
const InControl = createContext(false)
const reported = new Set<string>()
let ready = false
const launch = Date.now().toString(36)
const SETTLED_MS = 1500

type NativeTextProps = ComponentProps<typeof import('react-native').Text> & { 'data-fit'?: 'label' | 'prose' | 'user'; 'data-measure'?: boolean }

function words(children: ReactNode): string {
  if (typeof children === 'string' || typeof children === 'number') return String(children)
  if (Array.isArray(children)) return children.map(words).join('')
  if (isValidElement<{ children?: ReactNode }>(children)) return words(children.props.children)
  return ''
}

const plain = (text: string) => text.replace(/\s+/g, '')

/** What a person sees wrong in a laid out text, or nothing. `data-measure` marks a hidden copy that measures a text, as `PersonalText` has. */
export function labelFault(props: NativeTextProps, inControl: boolean, lines: readonly { text: string }[], fontScale: number): string | undefined {
  const fit = props['data-fit']
  const full = words(props.children).trim()
  if (!full || fit === 'user' || props['data-measure'] || lines.length === 0) return undefined
  const drawn = lines.map((line) => line.text).join('')
  if (drawn.includes('…') || plain(drawn).length < plain(full).length) return `"${full}" ends in an ellipsis`
  const role = props.accessibilityRole ?? (typeof props.role === 'string' ? props.role : undefined)
  const label = fit === 'label' || (fit !== 'prose' && (inControl || (role !== undefined && LABEL_ROLES.has(role))))
  if (label && lines.length > 1 && fontScale <= 1.3) return `the label "${full}" takes ${lines.length} lines`
  return undefined
}

function tellReady() {
  if (ready) return
  ready = true
  Sentry.captureMessage(LABEL_CHECK.ready, { level: 'info', extra: { launch } })
}

function report(fault: string) {
  if (reported.has(fault)) return
  reported.add(fault)
  Sentry.captureMessage(LABEL_CHECK.fault, { level: 'warning', extra: { launch, fault } })
}

/** Puts the check into the `Text` and the `Pressable` that `react-native` gives each file of the app. */
export function watchLabels() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- the check replaces the getters of the CommonJS object of react-native, which an ES import copies.
  const native = require('react-native') as typeof import('react-native')
  const NativeText = native.Text
  const NativePressable = native.Pressable
  const WatchedText = forwardRef<ElementRef<typeof NativeText>, NativeTextProps>(function WatchedText(props, ref) {
    const inControl = use(InControl)
    const settle = useRef<ReturnType<typeof setTimeout>>(undefined)
    const own = useRef<ElementRef<typeof NativeText>>(null)
    useEffect(() => () => clearTimeout(settle.current), [])
    const onTextLayout = (event: TextLayoutEvent) => {
      tellReady()
      const lines = event.nativeEvent.lines.map(({ text }) => ({ text }))
      clearTimeout(settle.current)
      settle.current = setTimeout(() => {
        const fault = labelFault(props, inControl, lines, PixelRatio.getFontScale())
        if (!fault) return
        own.current?.measureInWindow((x, y, width, height) => {
          const window = Dimensions.get('window')
          if (width <= 2 || height <= 2 || x >= window.width || x + width <= 0) return
          report(`${fault} at ${Math.round(x)},${Math.round(y)} ${Math.round(width)}x${Math.round(height)}`)
        })
      }, SETTLED_MS)
      props.onTextLayout?.(event)
    }
    const attach = (node: ElementRef<typeof NativeText> | null) => {
      own.current = node
      if (typeof ref === 'function') ref(node)
      else if (ref) ref.current = node
    }
    return <NativeText {...props} ref={attach} onTextLayout={onTextLayout} />
  })
  const WatchedPressable = forwardRef<ElementRef<typeof NativePressable>, ComponentProps<typeof NativePressable>>(function WatchedPressable(props, ref) {
    return <InControl value><NativePressable {...props} ref={ref} /></InControl>
  })
  Object.defineProperty(native, 'Text', { configurable: true, enumerable: true, get: () => WatchedText })
  Object.defineProperty(native, 'Pressable', { configurable: true, enumerable: true, get: () => WatchedPressable })
}
