import Link from 'next/link'

/** A row that names a place: its name is large, its value is small, and the whole line is the way in. */
export function LeadRow({ href, title, value }: Readonly<{ href: string; title: string; value?: string }>) {
  return (
    <Link href={href} data-scene="cell" className="k-cell k-lead1">
      <span className="k-txt"><b>{title}</b></span>
      {value ? <span className="k-val">{value}</span> : null}
    </Link>
  )
}
