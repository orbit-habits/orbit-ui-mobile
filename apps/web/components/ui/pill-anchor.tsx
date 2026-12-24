import type { ReactNode } from 'react'
import { actionClasses, actionStyle } from './pill-action-style'

export function PillAnchor({ href, children, leadingIcon }: Readonly<{ href: string; children: string; leadingIcon?: ReactNode }>) {
  return <a href={href} referrerPolicy="no-referrer" data-variant="primary" data-size="md"
    className={actionClasses('primary', 'md', 'link')} style={actionStyle('md', 'primary')}>
    {leadingIcon ? <span aria-hidden="true" style={{ display: 'inline-flex', flexShrink: 0 }}>{leadingIcon}</span> : null}
    <span>{children}</span>
  </a>
}
