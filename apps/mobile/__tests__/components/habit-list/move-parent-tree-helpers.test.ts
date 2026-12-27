import { describeMoveParentTreeHelpers } from '@orbit/shared/test-support/move-parent-suite'
import {
  buildMoveParentOptions,
  validateMoveTarget,
} from '@/components/habit-list/tree-helpers'

describeMoveParentTreeHelpers({ buildMoveParentOptions, validateMoveTarget })
