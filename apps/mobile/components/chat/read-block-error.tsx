import { useTranslation } from 'react-i18next'
import type { BlockFrameProps } from '@orbit/shared/contracts/blocks'
import { InlineLoadError } from '@/components/ui/inline-load-error'

/** The failure of the live read of a card, with its retry. A frame in the `stale` state says it itself, so this one stays silent. */
export function ReadBlockError({ query, state }: Readonly<{ query: { isError: boolean; refetch: () => unknown }; state: BlockFrameProps['state'] }>) {
  const { t } = useTranslation()
  if (!query.isError || state === 'stale') return null
  return <InlineLoadError message={t('chat.liveBlock.error')} onRetry={() => void query.refetch()} />
}
