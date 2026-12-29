'use client'

import * as SwitchPrimitive from '@radix-ui/react-switch'
import { useId, useState, type MouseEventHandler, type ReactNode } from 'react'
import Link from 'next/link'
import type { ListRowProps } from '@orbit/shared/contracts/lists'
import { ChevronDown } from '@/components/ui/icons'
import { Icon } from '@/components/ui/icon'
import { IconButton } from '@/components/ui/icon-button'
import { OrbitNameText } from '@/components/ui/orbit-name-text'
import { PersonalText } from '@/components/ui/personal-text'
import { SwitchTrack } from '@/components/ui/switch'

type WebListRowProps = Omit<ListRowProps, 'onClick'> & {
  onClick?: MouseEventHandler<HTMLElement>
  titleTranslate?: 'no'
  personalTextInsetStart?: boolean
  personalWrap?: boolean
}

function RowText({ title, textMode, titleTranslate, description, wrapDescription, personalExpanded, personalTextInsetStart, personalWrap }: Readonly<Pick<WebListRowProps, 'title' | 'textMode' | 'titleTranslate' | 'description' | 'wrapDescription' | 'personalExpanded' | 'personalTextInsetStart' | 'personalWrap'>>) {
  const personal = textMode === 'personal'
  const flush = personalTextInsetStart === false
  return (
    <span className="k-txt">
      <b data-slot={personal ? undefined : 'list-row-title'} translate={titleTranslate}>{personal ? <PersonalText data-slot="list-row-title" expanded={personalExpanded} wrapLongWords={personalWrap} flush={flush}>{title}</PersonalText> : titleTranslate ? title : <OrbitNameText text={title} />}</b>
      {description ? <>{' '}<small data-slot={personal && typeof description === 'string' ? undefined : 'list-row-description'}>{personal && typeof description === 'string' ? <PersonalText data-slot="list-row-description" expanded={personalExpanded} unclamped={wrapDescription} wrapLongWords={personalWrap} flush={flush}>{description}</PersonalText> : typeof description !== 'string' ? description : <OrbitNameText text={description} />}</small></> : null}
    </span>
  )
}

function RowEnd(props: Readonly<WebListRowProps>) {
  return <>
    {props.value ? <span data-slot="list-row-value" aria-hidden={props.valueHidden || undefined} style={{ visibility: props.valueHidden ? 'hidden' : undefined }} className="k-val min-w-0">{props.valueTextMode === 'personal' && typeof props.value === 'string' ? <PersonalText expanded={props.personalExpanded} wrapLongWords={props.personalWrap} flush>{props.value}</PersonalText> : props.value}</span> : null}
    {props.toggle ? <SwitchTrack checked={props.toggle.checked} pending={props.toggle.pending} /> : null}
    {props.trailing && !props.toggle ? <span data-slot="list-row-trailing" className="flex shrink-0 items-center">{props.trailing}</span> : null}
    {props.expanded !== undefined && props.chevron !== false ? <ChevronDown data-slot="list-row-chevron" className={`k-i${props.expanded ? ' rotate-180' : ''}`} aria-hidden="true" focusable="false" size={16} strokeWidth={2} /> : null}
  </>
}

function RowControl({ props, children }: Readonly<{ props: WebListRowProps; children: ReactNode }>) {
  const { readOnly, href, onClick, disabled, accessibilityLabel, expanded, controls, toggle } = props
  const interactive = Boolean(toggle || href || onClick) && !readOnly
  const className = `k-cell${interactive ? ' k-press' : ''}${props.danger ? ' k-red' : ''}`
  if (toggle) {
    return (
      <SwitchPrimitive.Root data-slot="list-row-body" checked={toggle.checked} onCheckedChange={(checked) => { if (!toggle.pending) toggle.onChange(checked) }} aria-label={accessibilityLabel ?? props.title} aria-busy={toggle.pending || undefined} disabled={disabled} aria-disabled={!disabled && toggle.pending || undefined} className={className}>{children}</SwitchPrimitive.Root>
    )
  }
  if (readOnly || (!href && !onClick)) {
    const Body = accessibilityLabel ? 'fieldset' : 'div'
    return <Body data-slot="list-row-body" aria-label={accessibilityLabel} className={accessibilityLabel ? `min-w-0 ${className}` : className}>{children}</Body>
  }
  if (href && !disabled) return <Link data-slot="list-row-body" href={href} aria-label={accessibilityLabel} aria-expanded={expanded} aria-controls={controls} onClick={onClick} className={className}>{children}</Link>
  return <button data-slot="list-row-body" type="button" aria-label={accessibilityLabel} aria-expanded={expanded} aria-controls={controls} onClick={onClick} disabled={disabled} className={className}>{children}</button>
}

function useRowDisclosure(original: Readonly<WebListRowProps>): Readonly<WebListRowProps> {
  const [disclosed, setDisclosed] = useState(false)
  const contentId = useId()
  const personal = original.textMode === 'personal' || original.valueTextMode === 'personal'
  if (!personal) return original
  if (original.href || original.onClick || original.readOnly || original.toggle) return { ...original, personalWrap: true }
  const value = typeof original.value === 'string' ? original.value : undefined
  return { ...original, accessibilityLabel: original.accessibilityLabel ?? [original.title, value].filter(Boolean).join(', '), expanded: disclosed, personalExpanded: disclosed, controls: contentId, onClick: () => setDisclosed(open => !open) }
}

/** One line of a list of settings: words on open paper, with its value or its switch at the right. */
export function ListRow(original: Readonly<WebListRowProps>) {
  const props = useRowDisclosure(original)
  const { icon, action } = props
  return (
    <div data-slot="list-row" data-text-mode={props.textMode} className="k-cell-line">
      <RowControl props={props}>
        {icon ? <span data-slot="list-row-icon" aria-hidden="true" className="k-ic flex shrink-0 items-center">{typeof icon === 'string' ? <Icon name={icon} size={20} color="currentColor" /> : icon}</span> : null}
        <RowText {...props} />
        <RowEnd {...props} />
      </RowControl>
      {action ? <IconButton label={action.label} onClick={action.onPress}><Icon name={action.icon} size={20} color={action.danger ? 'var(--status-bad-text)' : 'var(--fg-3)'} /></IconButton> : null}
    </div>
  )
}
