import { Suspense, type ReactNode } from 'react'

// WHY: React reads `then` one time to pick how it unwinds and one more time to find the boundary. The first read finds no thenable, so React keeps the last screen and schedules no retry. From the second read on it is a thenable that never settles. https://github.com/facebook/react/blob/v19.2.0/packages/react-reconciler/src/ReactFiberThrow.js
function stop(): object {
  let read = false
  return {
    get then() {
      if (read) return () => {}
      read = true
      return undefined
    },
  }
}

function Stopper({ freeze, children }: Readonly<{ freeze: boolean; children: ReactNode }>) {
  // WHY: react-freeze throws a plain thenable, and React then gives each frozen part a retry lane. Each commit wakes the lanes of the others, so one update in a frozen part made two or more of them render again without end. https://github.com/facebook/react/blob/v19.2.0/packages/react-reconciler/src/ReactFiberWorkLoop.js
  // eslint-disable-next-line @typescript-eslint/only-throw-error -- WHY: Suspense takes a thrown thenable, which is not an Error. https://github.com/software-mansion/react-freeze
  if (freeze) throw stop()
  return children
}

/** Stops the renders of its children and keeps their state, native views, passive effects and subscriptions. The children show their latest data when it ends. */
export function Freeze({ freeze, children }: Readonly<{ freeze: boolean; children: ReactNode }>) {
  return <Suspense fallback={null}><Stopper freeze={freeze}>{children}</Stopper></Suspense>
}
