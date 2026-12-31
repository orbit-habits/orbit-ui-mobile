'use client'

import { ListRow } from '@/components/ui/list-row'
import { ShareCardButton, ShareCardEntry } from './share-card-button'

export function ShareCardEntryButton({ variant = 'row' }: Readonly<{ variant?: 'row' | 'button' }>) {
  if (variant === 'button') return <ShareCardButton />
  return <ShareCardEntry trigger={(open, label) => <ListRow compact textMode="label" chevron={false} title={label} onClick={(event) => open(event.currentTarget)} />} />
}
