import type { TextProps } from '@orbit/shared/contracts/kit'

/** The text of a screen, below its title. */
export function Lead({ children }: Readonly<TextProps>) {
  return <p className="k-lead">{children}</p>
}

/** A note of 13 pixels. */
export function Caption({ children }: Readonly<TextProps>) {
  return <p className="k-cap">{children}</p>
}

/** The name of a part of a page. */
export function SectionHeading({ children }: Readonly<TextProps>) {
  return <h2 className="k-h">{children}</h2>
}

export function ErrorText({ children }: Readonly<TextProps>) {
  return <p role="alert" className="k-err">{children}</p>
}
