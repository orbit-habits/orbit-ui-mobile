import type { ComponentPropsWithRef } from 'react'
import type { PaperProps } from '@orbit/shared/contracts/kit'

/** Changes the paper of a part. The colors of each part inside follow it. */
export function Paper({ tone, children, className, ...props }: Readonly<PaperProps & Omit<ComponentPropsWithRef<'div'>, 'children'>>) {
  return <div {...props} data-paper={tone} className={className}>{children}</div>
}
