import type { ReactTestInstance } from 'react-test-renderer'
import { EntranceView, type EntranceMotion } from '@/components/ui/entrance'

/** The entrance that a rendered part got when it mounted. */
export function entranceOf(host: object | undefined): EntranceMotion | undefined {
  let node = host as ReactTestInstance | null | undefined
  while (node && node.type !== EntranceView) node = node.parent
  return node?.props.motion as EntranceMotion | undefined
}
