import type { useTranslations } from 'next-intl'
import { PillLink } from '@/components/ui/pill-button'

/** The stay free action: a ghost pill that links to the place the person came from. A plain press runs `onStayFree`, and a modified press keeps the link. */
export function StayFreeLink({ href, disabled, onStayFree, t }: Readonly<{ href: string; disabled: boolean; onStayFree: () => void; t: ReturnType<typeof useTranslations> }>) {
  return (
    <PillLink
      href={href}
      variant="ghost"
      disabled={disabled}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
        event.preventDefault()
        onStayFree()
      }}
    >
      {t('upgrade.convert.stayFree')}
    </PillLink>
  )
}
