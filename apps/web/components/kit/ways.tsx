import type { NextWayProps, RetryWayProps, WaysProps } from '@orbit/shared/contracts/kit'
import { ArrowRight } from '@/components/ui/icons'
import { PillButton } from '@/components/ui/pill-button'

const NEXT_SIZE = 56

export function Ways({ children }: Readonly<WaysProps>) {
  return <div data-scene="ways" className="k-foot">{children}</div>
}

export function RetryWay({ label, onRetry, ...state }: Readonly<RetryWayProps>) {
  return <PillButton {...state} onClick={onRetry}>{label}</PillButton>
}

/** The way to the next step of a flow: an arrow at the right, near the thumb. */
export function NextWay({ label, onNext, ...state }: Readonly<NextWayProps>) {
  return <span className="k-next"><PillButton {...state} focusableWhenLoading iconOnly label={label} minimumHeight={NEXT_SIZE} onClick={onNext}><ArrowRight size={24} strokeWidth={2} aria-hidden="true" /></PillButton></span>
}
