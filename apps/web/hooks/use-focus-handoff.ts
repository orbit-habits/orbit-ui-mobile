import { useLayoutEffect, type RefObject } from 'react'

const HANDOFF = 'focusHandoff'

function leaveFocus(label: string, value: string) {
  document.body.dataset[HANDOFF] = `${label}\n${value}`
  queueMicrotask(() => { delete document.body.dataset[HANDOFF] })
}

const valueOf = (choice: HTMLButtonElement) => choice.dataset.value ?? choice.value

/** Gives the focus of a choice to the same choice of the group that takes its place, so a page that changes around the group never drops the keyboard of the person. */
export function useFocusHandoff(group: RefObject<HTMLElement | null>, label: string) {
  useLayoutEffect(() => {
    const element = group.current!
    const [left, value] = (document.body.dataset[HANDOFF] ?? '').split('\n')
    delete document.body.dataset[HANDOFF]
    if (left === label && !element.contains(document.activeElement)) [...element.querySelectorAll('button')].find((choice) => valueOf(choice) === value)?.focus()
    return () => {
      const active = document.activeElement
      if (active instanceof HTMLButtonElement && element.contains(active)) leaveFocus(label, valueOf(active))
    }
  }, [group, label])
}
