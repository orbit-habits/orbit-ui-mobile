import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { MomentScreen } from '@/components/kit/screens'
import { PillButton } from '@/components/ui/pill-button'

export default function NotFoundScreen() {
  const { t } = useTranslation()
  const router = useRouter()
  return (
    <MomentScreen
      bar={false}
      title={t('notFoundPage.title')}
      line={t('notFoundPage.description')}
      scene={{ act: 'search', options: { target: 'sky' } }}
      // eslint-disable-next-line local/max-button-words -- the drawing words this action "View today's habits"
      ways={<PillButton onClick={() => router.replace('/')}>{t('notFoundPage.action')}</PillButton>}
    />
  )
}
