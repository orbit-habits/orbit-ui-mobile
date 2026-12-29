'use client'

import { createContext, useContext, type ReactNode } from 'react'

// WHY: null means no server render said whether the browser holds a session cookie, so a reader outside the root layout keeps asking the API: https://github.com/orbit-habits/orbit-tickets/issues/3237
const SessionCookieContext = createContext<boolean | null>(null)

export function SessionCookieProvider({ hasSessionCookie, children }: Readonly<{
  hasSessionCookie: boolean
  children: ReactNode
}>) {
  return <SessionCookieContext.Provider value={hasSessionCookie}>{children}</SessionCookieContext.Provider>
}

export function useHasSessionCookie() {
  return useContext(SessionCookieContext) === true
}

/** True only when the server render saw no session cookie in this browser. */
export function useHasNoSessionCookie() {
  return useContext(SessionCookieContext) === false
}
