import type { AnchorHTMLAttributes } from 'react'

/** The layout fixture mounts no Next app router, so a link is a plain anchor. */
export default function Link({ href, prefetch: _prefetch, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; prefetch?: boolean }) {
  return <a href={href} {...rest} />
}
