import { IconButton } from '@/components/ui/icon-button'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { useTranslation } from 'react-i18next'
import { ListRow } from '@/components/ui/list-row'

import { Share2 } from '@/components/ui/icons'
import { ShareCardSheet } from './share-card-sheet'

export function ShareCardEntryButton({ variant = 'row', onTitleWraps }: Readonly<{ variant?: 'row' | 'button'; onTitleWraps?: (wrapped: boolean) => void }>) {
  const { t } = useTranslation()
  const [open, setOpen] = useAccountScopedState(false)
  return <>
    {variant === 'row'
      ? <ListRow compact textMode="label" chevron={false} title={t('shareCard.entry')} onTitleWraps={onTitleWraps} onClick={() => setOpen(true)} />
      : <IconButton label={t('shareCard.entry')} onClick={() => setOpen(true)}><Share2 size={20} strokeWidth={1.5} accessible={false} /></IconButton>}
    {open ? <ShareCardSheet onClose={() => setOpen(false)} /> : null}
  </>
}
