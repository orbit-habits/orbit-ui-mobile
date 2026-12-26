import type { StateHook } from './state-adapter'

interface AfterDelayAdapters {
  useState: StateHook
  useEffect: (effect: () => void | (() => void), dependencies: readonly unknown[]) => void
}

/** The wait before a create shows its own screen, so a quick answer never flashes it. */
export const SHOW_CREATING_AFTER = 350

/** True only after a state stays on for `milliseconds`. */
export function createUseAfterDelay({ useState, useEffect }: AfterDelayAdapters) {
  return function useAfterDelay(on: boolean, milliseconds: number): boolean {
    const [late, setLate] = useState(false)
    useEffect(() => {
      if (!on) return
      const timer = setTimeout(() => setLate(true), milliseconds)
      return () => { clearTimeout(timer); setLate(false) }
    }, [on, milliseconds])
    return on && late
  }
}
