'use client'

import { Fragment, useLayoutEffect, useRef, useState, type ComponentProps, type CSSProperties, type RefObject } from 'react'
import { typeRoles, type TypeRole } from '@orbit/shared/theme'
import { Text } from '@/components/ui/text'

export type PersonalTextTypography = Pick<ComponentProps<typeof Text>, 'role' | 'size' | 'weight' | 'tone' | 'leading'>

type PersonalTextProps = Omit<ComponentProps<'span'>, 'children' | 'role' | 'color'> & PersonalTextTypography & {
  children: string
  lines?: 1 | 2
  expanded?: boolean
  unclamped?: boolean
  flush?: boolean
  fill?: boolean
  onClampedChange?: (clamped: boolean) => void
}

export function useReadableLineHeight(ref: RefObject<HTMLSpanElement | null>, text: string, style: CSSProperties | undefined, enabled = true) {
  const [long, setLong] = useState(false)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element || !enabled) return
    const measure = () => {
      const computed = getComputedStyle(element)
      const height = element.getBoundingClientRect().height - parseFloat(computed.paddingTop) - parseFloat(computed.paddingBottom)
      setLong(height > parseFloat(computed.lineHeight) + 0.5)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [text, enabled, ref])
  return enabled && long ? 'max(1.4em, ' + (typeof style?.lineHeight === 'number' ? `${style.lineHeight}em` : style?.lineHeight ?? '1.4em') + ')' : style?.lineHeight
}

function useClampedText(ref: RefObject<HTMLSpanElement | null>, text: string, lines: number, expanded: boolean, onClampedChange?: (clamped: boolean) => void) {
  useLayoutEffect(() => {
    const element = ref.current
    if (!element || expanded || !onClampedChange) return
    let active = true
    const measure = () => {
      if (!active) return
      const overflowingToken = [...element.querySelectorAll('span')].some((token) => token.scrollWidth > token.clientWidth)
      onClampedChange(element.scrollHeight > element.clientHeight + 1 || element.scrollWidth > element.clientWidth || overflowingToken)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    document.fonts.addEventListener('loadingdone', measure)
    void document.fonts.ready.then(measure)
    return () => {
      active = false
      observer.disconnect()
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
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    observer.observe(element.firstElementChild!)
    return () => observer.disconnect()
  }, [])
  return <span {...props} ref={scrollerRef} tabIndex={overflowing ? 0 : undefined} role={overflowing ? 'region' : undefined} aria-label={accessibleName} className={`overflow-x-auto ${overflowing ? 'pointer-events-auto' : ''} ${className}`}><span className="inline-block">{children}</span></span>
}

function PersonalTokens({ parts, expanded, accessibleName, lineHeight }: Readonly<{ parts: string[]; expanded: boolean; accessibleName: string; lineHeight: CSSProperties['lineHeight'] }>) {
  return parts.map((part, index) => /^\s+$/u.test(part)
    ? <Fragment key={index}>{part}</Fragment>
    : expanded ? <ScrollableToken key={index} accessibleName={accessibleName} className="inline-block max-w-full align-bottom whitespace-nowrap" style={{ lineHeight }}>{part}</ScrollableToken>
    : <span key={index} className="inline-block max-w-full align-bottom whitespace-nowrap overflow-hidden text-ellipsis">{part}</span>)
}

function drawnLeading(typography: PersonalTextTypography, expanded: boolean, long: boolean): PersonalTextTypography['leading'] {
  if (typography.leading) return typography.leading
  const roleLeading = typography.role ? (typeRoles[typography.role] as TypeRole).lineHeight : undefined
  return (expanded || long) && (roleLeading === undefined || roleLeading < 1.4) ? 'readable' : undefined
}

export function PersonalText({ children, lines: lineLimit = 2, expanded = false, unclamped = false, flush = false, fill = false, onClampedChange, role, size, weight, tone, leading, className = '', style, ...props }: Readonly<PersonalTextProps>) {
  const parts = children.split(/(\s+)/u)
  const singleToken = parts.filter((part) => part.trim()).length <= 1
  const singleLine = singleToken || lineLimit === 1 && !expanded
  const declared = [role, size, weight, leading].some((value) => value !== undefined)
  const textRef = useRef<HTMLSpanElement>(null)
  useClampedText(textRef, children, lineLimit, expanded, onClampedChange)
  const readableLineHeight = useReadableLineHeight(textRef, children, style, !singleToken)
  const typography = { role, size, weight, tone, leading: declared ? drawnLeading({ role, leading }, expanded, readableLineHeight !== style?.lineHeight) : undefined }
  const lineHeight = declared ? undefined : readableLineHeight ?? (expanded ? 1.4 : undefined)
  const legacyStyle = { ...style, whiteSpace: singleLine ? 'nowrap' : 'normal', overflowWrap: 'normal', wordBreak: 'normal', hyphens: 'none', lineHeight } as const
  if (expanded && singleToken) return <Text {...typography} fit="prose" inset={!flush} legacyClassName={className} legacyStyle={legacyStyle}>
    <ScrollableToken {...props} data-personal-text="" data-personal-text-expanded="" accessibleName={children} className="block min-w-0 max-w-full">{children}</ScrollableToken>
  </Text>
  return <Text {...typography} ref={textRef} aria-label={children} {...props} data-personal-text="" data-personal-text-unclamped={unclamped ? '' : undefined} data-personal-text-expanded={expanded ? '' : undefined}
    fit={!singleLine && (expanded || unclamped) ? 'prose' : 'user'} lines={singleLine ? 1 : 2} fill={fill} inset={expanded && !flush} legacyClassName={className} legacyStyle={legacyStyle}>
    {singleLine ? children : <PersonalTokens parts={parts} expanded={expanded} accessibleName={children} lineHeight={lineHeight} />}
  </Text>
}
