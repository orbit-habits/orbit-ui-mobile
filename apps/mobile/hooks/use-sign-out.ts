import { useCallback, useRef, useState } from 'react'
import { useLogout } from '@/hooks/use-logout'
import { sendBeforeSignOut } from '@/lib/offline-sign-out'

interface SignOut {
  busy: boolean
  unsent: number
  request: () => Promise<void>
  confirm: () => void
  stay: () => void
}

/**
 * The sign-out that the person asks for. It first sends the changes that wait on this device, and is `busy` meanwhile.
 * `unsent` counts the changes that a sign-out would still lose, and the question is open while it is above 0. With
 * nothing waiting, one press signs out (#3164). An ended session and the
 * sign-out after an account deletion call `useLogout` directly, because they ask nothing.
 */
export function useSignOut(): SignOut {
  const logout = useLogout()
  const [busy, setBusy] = useState(false)
  const [unsent, setUnsent] = useState(0)
  const running = useRef(false)

  const request = useCallback(async () => {
    if (running.current) return
    running.current = true
    setBusy(true)
    try {
      const left = await sendBeforeSignOut()
      if (left > 0) setUnsent(left)
      else await logout()
    } finally {
      running.current = false
      setBusy(false)
    }
  }, [logout])

  const confirm = useCallback(() => {
    setUnsent(0)
    void logout()
  }, [logout])

  const stay = useCallback(() => setUnsent(0), [])

  return { busy, unsent, request, confirm, stay }
}
