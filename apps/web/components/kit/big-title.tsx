import { Fragment, type CSSProperties } from 'react'
import type { BigTitleProps } from '@orbit/shared/contracts/kit'
import { splitTitle, titleLineRatio, TITLE_SIZE } from '@orbit/shared/utils'

/** The name of a root page, for a screen reader and for the focus after a change of page. Its large title is then the second heading. */
export function PageName({ children }: Readonly<{ children?: string }>) {
  return children ? <h1 className="sr-only" tabIndex={-1}>{children}</h1> : null
}

/** A line wider than this many times its size does not fit a phone of 360 at the smallest size, so it takes more lines. */
export const ONE_LINE = 15

/** The room of the parent sets the size, so the server and the browser draw the same title. */
export function BigTitle({ children, max = TITLE_SIZE.max, level = 1, plain = false, subtitle }: Readonly<BigTitleProps & { subtitle?: string }>) {
  const lines = subtitle ? [children, subtitle] : splitTitle(children)
  const ratio = Math.max(...lines.map(titleLineRatio))
  const Heading = level === 1 ? 'h1' : 'h2'
  const style = { '--title-max': `${max}px`, '--title-ratio': ratio } as CSSProperties
  const long = ratio > ONE_LINE || undefined
  if (subtitle) return (
    <div data-scene="title" data-long={long} className="k-big" style={style}>
      <Heading tabIndex={-1} data-scene="title-line">{children}</Heading>
      <span data-scene="title-line">{subtitle}</span>
    </div>
  )
  return (
    <Heading data-scene="title" data-plain={plain || undefined} tabIndex={-1} data-long={long} className="k-big" style={style}>
      {lines.map((line, index) => <Fragment key={line}>{index > 0 ? ' ' : null}<span data-scene="title-line">{line}</span></Fragment>)}
    </Heading>
  )
}
