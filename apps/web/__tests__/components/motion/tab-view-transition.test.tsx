import { readdirSync, readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import postcss from 'postcss'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { RouteTransitionShell } from '@/components/motion/route-transition-shell'
import { ShellWide } from '@/components/shell/shell-wide'
import { claimRouteTransitionIntent, getCurrentRouteTransitionIntent, resetRouteTransitionIntent, setRouteTransitionIntent } from '@/lib/motion/route-intent'

const navigation = vi.hoisted(() => ({ pathname: '/calendar' }))
vi.mock('next/navigation', () => ({ usePathname: () => navigation.pathname }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

const parsedStylesheet = postcss.parse(readFileSync(resolve(process.cwd(), 'app/globals.css'), 'utf8'))
const NON_PRODUCT_DIRECTORIES = new Set(['node_modules', '__tests__', 'e2e', 'test-support', 'vitest'])
const APP_ROOT = process.cwd()
const WEB_BUNDLE_ROOTS = [APP_ROOT, resolve(APP_ROOT, '../../packages/shared/src')]

function isProductPath(path: string) {
  return path.split(/[\\/]/).every((segment) => !segment.startsWith('.') && !NON_PRODUCT_DIRECTORIES.has(segment))
}

function productFiles(root: string) {
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => isProductPath(entry.name))
    .flatMap((entry) => entry.isDirectory()
      ? readdirSync(resolve(root, entry.name), { recursive: true, encoding: 'utf8' }).filter(isProductPath).map((path) => resolve(root, entry.name, path))
      : [resolve(root, entry.name)])
}

function webBundlePath(path: string) {
  return relative(APP_ROOT, path).replaceAll('\\', '/')
}

function viewTransitionSources() {
  return WEB_BUNDLE_ROOTS.flatMap(productFiles)
    .filter((path) => /\.[cm]?[jt]sx?$/.test(path))
    .filter((path) => /\bViewTransition\b|startViewTransition|@view-transition/.test(readFileSync(path, 'utf8')))
    .map(webBundlePath)
}

function webBundleStylesheets() {
  return WEB_BUNDLE_ROOTS.flatMap(productFiles).filter((path) => path.endsWith('.css'))
}

function crossDocumentViewTransitionRules() {
  return webBundleStylesheets().flatMap((path) => {
    const rules: string[] = []
    postcss.parse(readFileSync(path, 'utf8')).walkAtRules('view-transition', (rule) => { rules.push(`${webBundlePath(path)}: ${rule.toString()}`) })
    return rules
  })
}


function page(path: string) {
  return <RouteTransitionShell><main>{path}</main></RouteTransitionShell>
}

describe('primary tabs', () => {
  afterEach(() => {
    navigation.pathname = '/calendar'
    history.replaceState(null, '', '/')
    act(() => resetRouteTransitionIntent())
    vi.useRealTimers()
  })

  it('shows the destination in the first render on successive tab presses', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    history.replaceState(null, '', navigation.pathname)
    const view = render(page(navigation.pathname))
    for (const path of ['/', '/calendar', '/profile', '/progress']) {
      act(() => {
        setRouteTransitionIntent('tab')
        claimRouteTransitionIntent(path, 'push')
      })
      act(() => { vi.runOnlyPendingTimers() })
      expect(getCurrentRouteTransitionIntent()).toBe('tab')
      history.replaceState(null, '', path)
      navigation.pathname = path
      view.rerender(page(path))
      const main = screen.getByRole('main')
      expect(main).toHaveTextContent(path)
      expect(main.parentElement).toHaveStyle({ opacity: '1', transform: 'none' })
    }
    act(() => { vi.runOnlyPendingTimers() })
    expect(getCurrentRouteTransitionIntent()).toBe('neutral')
  })

  it('clears a route intent that is not a tab press after the commit that used it', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    navigation.pathname = '/calendar'
    const view = render(page('/calendar'))
    act(() => {
      setRouteTransitionIntent('forward')
      claimRouteTransitionIntent('/notifications', 'push')
    })
    navigation.pathname = '/notifications'
    view.rerender(page('/notifications'))
    expect(getCurrentRouteTransitionIntent()).toBe('forward')

    act(() => { vi.runOnlyPendingTimers() })
    expect(getCurrentRouteTransitionIntent()).toBe('neutral')
  })

  it('keeps the scroll control above the live page and outside the scroller', () => {
    render(
      <ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }} items={[]} activeId="hoje" navLabel="Main" scrollToTop={<button type="button">Top</button>}>
        <p>Today</p>
      </ShellWide>,
    )
    const scroller = screen.getByText('Today').closest('[data-shell-scroller]')!
    const overlay = screen.getByText('Top').closest('[data-shell-scroll-to-top]')!
    expect(overlay.parentElement).toBe(scroller.parentElement)
    expect(scroller.compareDocumentPosition(overlay) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(overlay).toHaveClass('z-sticky')
  })

  it('starts a view transition only for a change of theme', () => {
    expect(viewTransitionSources()).toEqual(['lib/theme-dom.ts'])
    expect(webBundleStylesheets().map(webBundlePath)).toContain('app/globals.css')
    expect(crossDocumentViewTransitionRules()).toEqual([])
    expect(parsedStylesheet.toString()).not.toContain('orbit-tab-page')
  })

  it('lets taps through the theme change and stops it under reduced motion', () => {
    const pointers: string[] = []
    parsedStylesheet.walkRules(':root:active-view-transition::view-transition', (rule) => {
      rule.walkDecls('pointer-events', (declaration) => { pointers.push(declaration.value) })
    })
    expect(pointers).toEqual(['none'])
    const resets: { selectors: string[]; durations: string[] }[] = []
    parsedStylesheet.walkAtRules('media', (media) => {
      if (media.params !== '(prefers-reduced-motion: reduce)') return
      media.walkRules((rule) => {
        if (!rule.selectors.includes('::view-transition-group(*)')) return
        const durations: string[] = []
        rule.walkDecls('animation-duration', (declaration) => {
          durations.push(`${declaration.value}${declaration.important ? ' !important' : ''}`)
        })
        resets.push({
          selectors: rule.selectors,
          durations,
        })
      })
    })
    expect(resets).toEqual([{
      selectors: ['::view-transition-group(*)', '::view-transition-old(*)', '::view-transition-new(*)'],
      durations: ['0s !important'],
    }])
  })
})
