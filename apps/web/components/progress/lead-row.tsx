import Link from 'next/link'

/** A row that names a place: its name is large, its value is small, and the whole line is the way in. With no place to open, the row only says its value. */
export function LeadRow({ href, title, value }: Readonly<{ href?: string; title: string; value?: string }>) {
  const words = <><span className="k-txt"><b>{title}</b></span>{value ? <span className="k-val">{value}</span> : null}</>
  if (!href) return <div data-scene="cell" className="k-cell k-lead1">{words}</div>
  return <Link href={href} data-scene="cell" className="k-cell k-lead1">{words}</Link>
}
