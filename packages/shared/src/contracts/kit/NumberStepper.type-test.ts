import type { NumberStepperTyping } from './index'

type IsExactWidth<T, U> =
  (<TValue>() => TValue extends T ? 1 : 2) extends <TValue>() => TValue extends U ? 1 : 2
    ? (<TValue>() => TValue extends U ? 1 : 2) extends <TValue>() => TValue extends T ? 1 : 2
      ? true
      : false
    : false
type Assert<T extends true> = T

/** A typed number says what is wrong below itself and takes the focus, as an Input does, so a new screen has a place for its error. */
export type NumberStepperTypingContract = [
  Assert<IsExactWidth<NumberStepperTyping['error'], string | undefined>>,
  Assert<IsExactWidth<NumberStepperTyping['focusRequest'], number | undefined>>,
  Assert<IsExactWidth<NumberStepperTyping['enterKeyHint'], 'next' | 'done' | 'send' | 'go' | 'search' | undefined>>,
]
