import type { RetryWayProps, WaysProps } from '@orbit/shared/contracts/kit'
import { PillButton } from '@/components/ui/pill-button'

export function Ways({ children }: Readonly<WaysProps>) {
  return <div data-scene="ways" className="k-foot">{children}</div>
}

export function RetryWay({ label, onRetry, ...state }: Readonly<RetryWayProps>) {
  return <PillButton {...state} onClick={onRetry}>{label}</PillButton>
}
