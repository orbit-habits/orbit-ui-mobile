import { IconButton } from '@/components/ui/icon-button'
import { ArrowUp } from '@/components/ui/icons'
import { View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { radius } from '@/lib/theme'
import { useThemeTokens } from '@/hooks/use-theme-tokens'

interface ScrollToTopButtonProps {
  onPress: () => void
}

export function ScrollToTopButton({ onPress }: Readonly<ScrollToTopButtonProps>) {
  const { t } = useTranslation()
  const tokens = useThemeTokens()

  return (
    <View style={{ borderRadius: radius.full, backgroundColor: tokens.bgElev }}>
      <IconButton label={t('common.backToTop')} onClick={onPress}><ArrowUp size={20} strokeWidth={1.5} accessible={false} /></IconButton>
    </View>
  )
}
