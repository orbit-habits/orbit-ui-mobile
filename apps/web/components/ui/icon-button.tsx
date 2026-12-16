'use client'

import type { ComponentProps } from 'react'
import { SMALL_PILL_VISIBLE_MIN } from '@orbit/shared/theme'
import { PillButton as Button } from '@/components/ui/pill-button'

type IconButtonProps = Omit<ComponentProps<typeof Button>, 'children' | 'iconOnly' | 'size' | 'minimumHeight' | 'variant' | 'leadingIcon' | 'accessibleName' | 'label' | 'brand' | 'signInAction'> & {
  label: string
  children: React.ReactElement
}

export function IconButton({ label, children, borderless = true, ...props }: Readonly<IconButtonProps>) {
  return <Button {...props} iconOnly label={label} title={label} variant="ghost" size="sm" minimumHeight={SMALL_PILL_VISIBLE_MIN} borderless={borderless}>{children}</Button>
}
