import { describeMoveParentTreeHelpers } from '@orbit/shared/test-support/move-parent-suite'
import {
  buildMoveParentOptions,
  validateMoveTarget,
} from '@orbit/shared/utils/move-parent'

describeMoveParentTreeHelpers({ buildMoveParentOptions, validateMoveTarget })
