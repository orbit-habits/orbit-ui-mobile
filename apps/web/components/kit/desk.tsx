import { Children } from 'react'
import type { DeskProps } from '@orbit/shared/contracts/kit'
import { Caption } from './words'
import { Ways } from './ways'

/** The desk holds the answers on the opposite paper. Ways with no answer stand on the page, under the words. */
export function Desk({ note, ways, children }: Readonly<DeskProps>) {
  if (!note && Children.toArray(children).length === 0) return ways ? <Ways>{ways}</Ways> : null
  return (
    <section data-paper="flip" data-scene="desk" className="k-desk">
      {note ? <Caption>{note}</Caption> : null}
      {children}
      {ways ? <Ways>{ways}</Ways> : null}
    </section>
  )
}
