import React from 'react'
import { act, create } from 'react-test-renderer'
import { describeCalendarEntryMutationLockSuite } from '@orbit/shared/test-support/calendar-entry-mutation-lock-suite'
import { useCalendarEntryMutationLock } from '@/hooks/use-calendar-entry-mutation-lock'

describeCalendarEntryMutationLockSuite({
  createElement: (type, props) => React.createElement(type, props),
  useLayoutEffect: React.useLayoutEffect,
  act,
  create,
  dispose: (renderer) => renderer.update(React.createElement(React.Fragment)),
  useCalendarEntryMutationLock,
})
