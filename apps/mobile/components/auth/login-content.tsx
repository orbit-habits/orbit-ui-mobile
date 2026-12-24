import type { AuthCallbackState } from '@orbit/shared/utils/auth-callback-failure'
import { GuidedLoginContent } from './guided-login'

export interface LoginCallback {
  provider?: 'apple' | 'google'
  state: AuthCallbackState
  /** The text key of a failed callback, when the API named the cause. */
  errorKey?: string
  onContinue: () => void
  loading?: boolean
}

/** Every sign-in surface of the phone: the invite, the email, the code, the wait and the account that came back. */
export function LoginContent({ callback }: Readonly<{ callback?: LoginCallback }>) {
  return <GuidedLoginContent callback={callback} />
}
