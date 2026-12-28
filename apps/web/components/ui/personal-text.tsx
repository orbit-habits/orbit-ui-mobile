'use client'

import { Fragment, useLayoutEffect, useRef, useState, type ComponentProps, type CSSProperties, type RefObject } from 'react'
import { typeRoles, type TypeRole } from '@orbit/shared/theme'
import { Text, useReadableLineHeight } from '@/components/ui/text'
import { observeResize } from '@/lib/shared-resize-observer'
import { afterPaint } from '@/lib/after-paint'

export type PersonalTextTypography = Pick<ComponentProps<typeof Text>, 'role' | 'size' | 'weight' | 'tone' | 'leading'>

type PersonalTextProps = Omit<ComponentProps<'span'>, 'children' | 'role' | 'color' | 'style' | 'className'> & PersonalTextTypography & {
  children: string
  lines?: 1 | 2
  expanded?: boolean
  unclamped?: boolean
  wrapLongWords?: boolean
  flush?: boolean
  fill?: boolean
  onClampedChange?: (clamped: boolean) => void
}

const TOKEN_DESCENDER_ROOM = 4

function useClampedText(ref: RefObject<HTMLSpanElement | null>, text: string, lines: number, expanded: boolean, onClampedChange?: (clamped: boolean) => void) {
  useLayoutEffect(() => {
    const element = ref.current
    if (!element || expanded || !onClampedChange) return
    let active = true
    const measure = () => {
      if (!active) return
      const overflowingToken = [...element.querySelectorAll('span')].some((token) => token.scrollWidth > token.clientWidth)
      onClampedChange(element.scrollHeight > element.clientHeight + TOKEN_DESCENDER_ROOM + 1 || element.scrollWidth > element.clientWidth || overflowingToken)
    }
    const unobserve = observeResize(element, measure)
    document.fonts.addEventListener('loadingdone', measure)
    // WHY: a read of `ready` makes the browser place the whole page at once, so it waits for the paint, and a page with its fonts never asks. https://developer.mozilla.org/en-US/docs/Web/API/FontFaceSet/ready
    const stopFonts = document.fonts.status === 'loaded' ? () => {} : afterPaint(() => { void document.fonts.ready.then(measure) })
    return () => {
      active = false
      unobserve()
      stopFonts()
      document.fonts.removeEventListener('loadingdone', measure)
    }
  }, [ref, text, lines, expanded, onClampedChange])
}

function ScrollableToken({ children, accessibleName, className = '', ...props }: Readonly<ComponentProps<'span'> & { accessibleName: string }>) {
  const [overflowing, setOverflowing] = useState(false)
  const scrollerRef = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const element = scrollerRef.current
    if (!element) return
    const measure = () => setOverflowing(element.scrollWidth > element.clientWidth)
    const stops = [observeResize(element, measure), observeResize(element.firstElementChild!, measure)]
    return () => stops.forEach((stop) => stop())
  }, [])
  return <span {...props} ref={scrollerRef} tabIndex={overflowing ? 0 : undefined} role={overflowing ? 'region' : undefined} aria-label={accessibleName} className={`overflow-x-auto ${overflowing ? 'pointer-events-auto' : ''} ${className}`}><span className="inline-block">{children}</span></span>
}

function PersonalTokens({ parts, expanded, accessibleName, lineHeight }: Readonly<{ parts: string[]; expanded: boolean; accessibleName: string; lineHeight: CSSProperties['lineHeight'] }>) {
  return parts.map((part, index) => /^\s+$/u.test(part)
    ? <Fragment key={index}>{part}</Fragment>
    : expanded ? <ScrollableToken key={index} accessibleName={accessibleName} className="inline-block max-w-full align-bottom whitespace-nowrap" style={{ lineHeight }}>{part}</ScrollableToken>
    : <span key={index} className="inline-block max-w-full align-bottom whitespace-nowrap overflow-hidden text-ellipsis pb-1 -mb-1">{part}</span>)
}

function drawnLeading(typography: PersonalTextTypography, readable: boolean): PersonalTextTypography['leading'] {
  if (typography.leading) return typography.leading
  const roleLeading = typography.role ? (typeRoles[typography.role] as TypeRole).lineHeight : undefined
  return readable && (roleLeading === undefined || roleLeading < 1.4) ? 'readable' : undefined
}

function readsLines(singleToken: boolean, leading: PersonalTextTypography['leading']) {
  return !singleToken && leading !== 'title'
}

function isSingleLine({ singleToken, lineLimit, expanded, wrapLongWords }: Readonly<{ singleToken: boolean; lineLimit: 1 | 2; expanded: boolean; wrapLongWords: boolean }>) {
  if (wrapLongWords) return false
  return singleToken || lineLimit === 1 && !expanded
}

export function PersonalText({ children, lines: lineLimit = 2, expanded = false, unclamped = false, wrapLongWords = false, flush = false, fill = false, onClampedChange, role, size, weight, tone, leading, ...props }: Readonly<PersonalTextProps>) {
  const parts = children.split(/(\s+)/u)
  const singleToken = parts.filter((part) => part.trim()).length <= 1
  const singleLine = isSingleLine({ singleToken, lineLimit, expanded, wrapLongWords })
  const declared = [role, size, weight, leading].some((value) => value !== undefined)
  const textRef = useRef<HTMLSpanElement>(null)
  useClampedText(textRef, children, lineLimit, expanded, onClampedChange)
  const readableLineHeight = useReadableLineHeight(textRef, children, undefined, readsLines(singleToken, leading))
  const typography = { role, size, weight, tone, leading: declared ? drawnLeading({ role, leading }, readableLineHeight !== undefined) : undefined }
  const lineHeight = declared ? undefined : readableLineHeight ?? (expanded ? 1.4 : undefined)
  const legacyStyle = { whiteSpace: singleLine ? 'nowrap' : 'normal', overflowWrap: wrapLongWords ? 'anywhere' : 'normal', wordBreak: 'normal', hyphens: 'none', ...(lineHeight === undefined ? {} : { lineHeight }) } as const
  if (expanded && singleToken && !wrapLongWords) return <Text {...typography} fit="prose" inset={!flush} legacyStyle={legacyStyle}>
    <ScrollableToken {...props} data-personal-text="" data-personal-text-expanded="" accessibleName={children} className="block min-w-0 max-w-full">{children}</ScrollableToken>
  </Text>
  return <Text {...typography} ref={textRef} aria-label={children} {...props} data-personal-text="" data-personal-text-unclamped={unclamped ? '' : undefined} data-personal-text-expanded={expanded ? '' : undefined}
    fit={wrapLongWords || !singleLine && (expanded || unclamped) ? 'prose' : 'user'} lines={singleLine ? 1 : 2} fill={fill} inset={expanded && !flush} legacyStyle={legacyStyle}>
    {singleLine || wrapLongWords ? children : <PersonalTokens parts={parts} expanded={expanded} accessibleName={children} lineHeight={lineHeight} />}
  </Text>
}
