'use client'

import type { BandProps } from '@orbit/shared/contracts/kit'

export function Band({ note, title, before, children, ways, onPress }: Readonly<BandProps>) {
  const inner = <>
    {note ? <small>{note}</small> : null}
    {before ? <s>{before}</s> : null}
    {title ? <strong>{title}</strong> : null}
    {children}
    {ways ? <span className="k-ways">{ways}</span> : null}
  </>
  if (onPress) return <button type="button" data-paper="moment" data-scene="band" className="k-band" onClick={onPress}>{inner}</button>
  return <section data-paper="moment" data-scene="band" className="k-band">{inner}</section>
}
