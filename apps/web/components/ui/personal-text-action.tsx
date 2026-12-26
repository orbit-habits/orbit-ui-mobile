'use client'

import { cloneElement, useCallback, type CSSProperties, type ReactElement, type ReactNode } from 'react'

function hideVisualCopies(content: HTMLElement, name: string) {
  const hidden = new Set<Element>()
  const protectedContent = 'button, a[href], input, select, textarea, [tabindex], [contenteditable="true"], [role]:not([role="none"]):not([role="presentation"]), img[alt]:not([alt=""])'
  const normalizedName = name.replace(/\s+/gu, ' ').trim()
  const findCopies = (element: Element, found: Set<Element>) => {
    if (element.getAttribute('aria-hidden') === 'true' && !hidden.has(element)) return
    if (element.matches(protectedContent) && element.getAttribute('role') !== 'region') return
    const text = element.textContent.replace(/\s+/gu, ' ').trim()
    if (text && normalizedName.includes(text) && !element.matches(protectedContent) && !element.querySelector(protectedContent)) {
      found.add(element)
      return
    }
    for (const child of element.children) findCopies(child, found)
  }
  const show = (keep: ReadonlySet<Element>) => {
    for (const element of hidden) {
      if (keep.has(element)) continue
      element.removeAttribute('aria-hidden')
      element.removeAttribute('data-personal-text-visual-copy')
      hidden.delete(element)
    }
  }
  // WHY: each write makes the browser compute the styles of the row again, so a copy that stays hidden is not written again. https://web.dev/articles/reduce-the-scope-and-complexity-of-style-calculations
  const update = () => {
    const copies = new Set<Element>()
    findCopies(content, copies)
    show(copies)
    for (const element of copies) {
      if (hidden.has(element)) continue
      element.setAttribute('aria-hidden', 'true')
      element.setAttribute('data-personal-text-visual-copy', '')
      hidden.add(element)
    }
  }
  update()
  const observer = new MutationObserver(update)
  observer.observe(content, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['tabindex', 'role', 'aria-label', 'aria-labelledby', 'alt', 'href', 'contenteditable'] })
  return () => { observer.disconnect(); show(new Set()) }
}

export function usePersonalTextContentRef(name: string) {
  return useCallback((element: HTMLElement | null) => element ? hideVisualCopies(element, name) : undefined, [name])
}

export function PersonalTextAction({ control, label, className = '', contentClassName = '', contentStyle, contentId, controlDecoration }: Readonly<{
  control: ReactElement<{ children?: ReactNode; className?: string; 'aria-label'?: string; 'aria-labelledby'?: string }>
  label: string
  className?: string
  contentClassName?: string
  contentStyle?: CSSProperties
  contentId?: string
  controlDecoration?: ReactNode
}>) {
  const contentRef = usePersonalTextContentRef(label)
  return <span data-personal-text-action="" className={`group block relative min-w-0 hover:has-[>:is(button,a):not(:disabled)]:[--fg-3:var(--fg-2)] active:has-[>:is(button,a):not(:disabled)]:[--fg-3:var(--fg-2)] ${className}`}>
    {cloneElement(control, { 'aria-label': label, className: `${control.props.className ?? ''} absolute inset-0`, children: controlDecoration ?? null })}
    <span ref={contentRef} id={contentId} data-personal-text-content="" className={`block pointer-events-none [&_:is(button,a,input,select,textarea,[tabindex])]:pointer-events-auto relative min-w-0 ${contentClassName}`} style={contentStyle}>{control.props.children}</span>
  </span>
}
