'use client'

import type { ReactNode } from 'react'
import { GuidedSignInContext } from './guided-sign-in'

/** Every sign-in surface shows the one-question flow. It lives apart from the reader, so a sign-in surface does not import the config. */
export function GuidedSignInProvider({ children }: Readonly<{ children: ReactNode }>) {
  return <GuidedSignInContext value>{children}</GuidedSignInContext>
}
