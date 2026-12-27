import { createVerificationCodeDigits, normalizeVerificationCodeInput, VERIFICATION_CODE_LENGTH } from '../utils/auth-login'
import type { StateSetter } from './state-adapter'

export interface LoginCodeEntryAdapters {
  useCallback: <Fn extends (...args: never[]) => unknown>(fn: Fn, dependencies: readonly unknown[]) => Fn
  useEffect: (effect: () => void | (() => void), dependencies: readonly unknown[]) => void
  useRef: <Value>(initial: Value) => { current: Value }
  useState: <Value>(initial: Value | (() => Value)) => [Value, StateSetter<Value>]
}

export interface LoginCodeEntryState {
  codeDigits: string[]
  setCodeDigits: StateSetter<string[]>
  canResend: boolean
  resendCountdown: number
  startResendCountdown: () => void
  resetCodeDigits: () => void
  onCodeChange: (value: string, newAttempt?: boolean) => void
}

export function createUseLoginCodeEntry(adapters: LoginCodeEntryAdapters) {
  return function useLoginCodeEntry(onCompleteCode?: (code: string) => void): LoginCodeEntryState {
    const [codeDigits, setCodeDigits] = adapters.useState(() => createVerificationCodeDigits())
    const [resendCountdown, setResendCountdown] = adapters.useState(0)
    const resendTimer = adapters.useRef<ReturnType<typeof setInterval> | null>(null)
    const submittedCode = adapters.useRef<string | null>(null)

    const clearResendTimer = adapters.useCallback(() => {
      if (resendTimer.current !== null) clearInterval(resendTimer.current)
      resendTimer.current = null
    }, [])

    adapters.useEffect(() => clearResendTimer, [clearResendTimer])

    const startResendCountdown = adapters.useCallback(() => {
      clearResendTimer()
      const expiresAt = Date.now() + 60_000
      setResendCountdown(60)
      resendTimer.current = setInterval(() => {
        const seconds = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000))
        setResendCountdown(seconds)
        if (!seconds) clearResendTimer()
      }, 1000)
    }, [clearResendTimer])

    const resetCodeDigits = adapters.useCallback(() => {
      submittedCode.current = null
      setCodeDigits(createVerificationCodeDigits())
    }, [])

    function onCodeChange(value: string, newAttempt = false) {
      if (newAttempt) submittedCode.current = null
      const code = normalizeVerificationCodeInput(value).slice(0, VERIFICATION_CODE_LENGTH)
      setCodeDigits(Array.from({ length: VERIFICATION_CODE_LENGTH }, (_, index) => code[index] ?? ''))
      if (code.length !== VERIFICATION_CODE_LENGTH) {
        submittedCode.current = null
      } else if (submittedCode.current !== code) {
        submittedCode.current = code
        onCompleteCode?.(code)
      }
    }

    return {
      codeDigits,
      setCodeDigits,
      canResend: resendCountdown === 0,
      resendCountdown,
      startResendCountdown,
      resetCodeDigits,
      onCodeChange,
    }
  }
}
