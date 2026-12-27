import {
  PROPOSED_RADIUS,
  type ProposedProps,
} from '@orbit/shared/contracts/blocks'
import {
  createTintProposedChildren,
  type ProposedTintAdapter,
  type ProposedTintElementProps,
} from '@orbit/shared/utils'
import { Children, cloneElement, Fragment, isValidElement, type CSSProperties, type ReactElement, type ReactNode } from 'react'

type WebProposedElement = ReactElement<ProposedTintElementProps<ReactNode>>
type WebProposedTintAdapter = ProposedTintAdapter<ReactNode, WebProposedElement>

const tintProposedChildren = createTintProposedChildren<ReactNode, WebProposedElement>({
  isElement: isValidElement,
  mapChildren: (nested, visit) => Children.map(nested, visit),
  cloneWithChildren: (child, nested) => cloneElement(child, { children: nested }),
})

const proposedColorClass = 'text-[var(--fg-3)]'
const tailwindThemeColorKeys = new Set([
  'bg',
  'bg-card',
  'bg-elev',
  'bg-elev-2',
  'bg-field',
  'bg-sheet',
  'bg-sunk',
  'bg-well',
  'black',
  'fg-1',
  'fg-2',
  'fg-3',
  'fg-4',
  'fg-on-primary',
  'hairline',
  'hairline-strong',
  'primary',
  'primary-pressed',
  'primary-soft',
  'status-bad',
  'status-bad-text',
  'status-done',
  'status-empty',
  'status-overdue',
  'status-overdue-text',
  'status-skip',
  'white',
])
const tailwindThemeColorFamilies = new Set([
  'amber',
  'blue',
  'cyan',
  'emerald',
  'fuchsia',
  'gray',
  'green',
  'indigo',
  'lime',
  'mauve',
  'mist',
  'neutral',
  'olive',
  'orange',
  'pink',
  'purple',
  'red',
  'rose',
  'sky',
  'slate',
  'stone',
  'taupe',
  'teal',
  'violet',
  'yellow',
  'zinc',
])
const tailwindThemeColorShades = new Set([
  '50',
  '100',
  '200',
  '300',
  '400',
  '500',
  '600',
  '700',
  '800',
  '900',
  '950',
])
const textBearingElements = new Set([
  'a',
  'button',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'input',
  'label',
  'li',
  'p',
  'span',
  'td',
  'textarea',
  'th',
])

function isTailwindThemeColor(colorName: string): boolean {
  if (tailwindThemeColorKeys.has(colorName)) return true
  const separator = colorName.lastIndexOf('-')
  if (separator < 0) return false
  return tailwindThemeColorFamilies.has(colorName.slice(0, separator))
    && tailwindThemeColorShades.has(colorName.slice(separator + 1))
}

export function hasExplicitTextColorClass(className: unknown): boolean {
  if (typeof className !== 'string') return false

  return className.split(/\s+/).some((classToken) => {
    if (classToken.includes(':')) return false
    const utility = classToken.replace(/^!/, '')
    if (!utility.startsWith('text-')) return false
    const [value] = utility.slice('text-'.length).split('/')
    if (value == null) return false
    if (/^\[(?:var\(--[^)]+\)|#[\da-f]{3,8}|rgba?\(.+\))\]$/i.test(value)) return true
    return isTailwindThemeColor(value)
  })
}

const tintAdapter: WebProposedTintAdapter = {
  wrapText(child) {
    return <span className={proposedColorClass}>{child}</span>
  },
  visitElement(child) {
    if (child.type === Fragment) return { kind: 'recurse' }
    if (typeof child.type !== 'string') return { kind: 'keep' }
    const style = child.props.style as CSSProperties | undefined
    if (style?.color != null || hasExplicitTextColorClass(child.props.className)) {
      return { kind: 'keep' }
    }
    if (!textBearingElements.has(child.type)) return { kind: 'recurse' }
    const className = child.props.className as string | undefined
    return {
      kind: 'replace',
      child: cloneElement(child, {
        className: className ? `${className} ${proposedColorClass}` : proposedColorClass,
      }),
    }
  },
}

const mountedAdapter: WebProposedTintAdapter = {
  wrapText: (child) => child,
  visitElement: (child) => (tintAdapter.visitElement(child).kind === 'recurse' ? { kind: 'recurse' } : { kind: 'keep' }),
}

export function Proposed({ proposed, scope, label, children, inset = false, keepMounted = false, appearance }: Readonly<ProposedProps>) {
  if (!proposed && !keepMounted) return children

  return (
    <fieldset
      role={proposed ? undefined : 'presentation'}
      aria-label={proposed ? label : undefined}
      className={appearance === 'plain' || !proposed ? 'm-0 min-w-0 border-0 p-0' : inset ? "relative m-0 min-w-0 border-0 p-0 after:pointer-events-none after:absolute after:-inset-x-3 after:inset-y-0 after:rounded-[inherit] after:content-[''] after:outline after:outline-1 after:outline-dashed after:outline-[var(--hairline-strong)] after:-outline-offset-1 has-[input:focus-visible]:after:outline-none has-[textarea:focus-visible]:after:outline-none forced-colors:after:outline-none" : "m-0 min-w-0 p-0 border border-dashed border-[var(--hairline-strong)]"}
      data-proposed={proposed ? '' : undefined}
      style={proposed ? { borderRadius: PROPOSED_RADIUS[scope] } : undefined}
    >
      {tintProposedChildren(children, proposed ? tintAdapter : mountedAdapter)}
    </fieldset>
  )
}
