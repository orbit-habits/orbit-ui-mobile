import React from 'react'
import { act, create } from 'react-test-renderer'
import { describePendingOperationCardStateSuite } from '@orbit/shared/test-support/pending-operation-card-state-suite'
import {
  usePendingOperationCardState,
  usePendingOperationStepUpVerification,
} from '@/hooks/use-pending-operation-card-state'

describePendingOperationCardStateSuite({
  createElement: (type) => React.createElement(type),
  act,
  create,
  dispose: (renderer) => renderer.update(React.createElement(React.Fragment)),
  usePendingOperationCardState,
  usePendingOperationStepUpVerification,
})
