import { createContext, use, type ReactNode } from 'react'

/** Whether the sign-in surfaces show the one-question flow. Off outside the provider. */
export const GuidedSignInContext = createContext(false)

/** Every sign-in surface shows the one-question flow. */
export function GuidedSignInProvider({ children }: Readonly<{ children: ReactNode }>) {
  return <GuidedSignInContext value>{children}</GuidedSignInContext>
}

export function useGuidedSignIn(): boolean {
  return use(GuidedSignInContext)
}
