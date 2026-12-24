import { usePaperTokens } from '@/components/kit/paper'
import { Platform, Text, View } from 'react-native'
import { CheckCircle, Clock, List, RotateCcw } from '@/components/ui/icons'
import {
  WIDGET_FEATURES,
  getWidgetCopy,
  type WidgetFeatureIconKey,
} from '@orbit/shared/utils/advanced-settings'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { PageScreen } from '@/components/kit/screens'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { TopBar } from '@/components/kit/top-bar'
import { FlowScreen } from '@/components/ui/flow-screen'
import { styles, type Tokens } from '@/app/advanced-styles'

type TranslationFn = (key: string, params?: Record<string, unknown>) => string

function WidgetSky() {
  const anchor = useSceneAnchor('sky')
  return <View ref={anchor} collapsable={false} pointerEvents="none" style={{ height: 170 }} />
}

function WidgetFeatureIcon({
  iconKey,
  color,
}: Readonly<{ iconKey: WidgetFeatureIconKey; color: string }>) {
  const iconProps = { size: 16, strokeWidth: 2, color }
  if (iconKey === 'checkCircle') return <CheckCircle {...iconProps} />
  if (iconKey === 'clock') return <Clock {...iconProps} />
  if (iconKey === 'list') return <List {...iconProps} />
  return <RotateCcw {...iconProps} />
}

export function WidgetInfoSheet({
  open,
  onClose,
  t,
}: Readonly<{
  open: boolean
  onClose: () => void
  t: TranslationFn
  tokens: Tokens
}>) {
  const sheetTokens = usePaperTokens()
  if (!open) return null
  const copy = getWidgetCopy(Platform.OS)

  return (
    <FlowScreen label={t('profile.widgetQuestion')} onDismiss={onClose} key="widget-info">
    <PageScreen top={<TopBar onBack={onClose} backLabel={t('common.back')} />} title={t('profile.widgetHow.title')} scene={PROFILE_SCENES.widget}>
      <View style={styles.widgetSheetContent}>
        <WidgetSky />
        <View style={styles.widgetList}>
          {copy.stepKeys.map((stepKey, index) => (
            <View key={stepKey} style={styles.widgetStepRow}>
              <Text style={[styles.widgetStepNumber, { color: sheetTokens.primaryText }]}>{`${index + 1}.`}</Text>
              <Text style={[styles.widgetItemText, { color: sheetTokens.fg2 }]}>{t(stepKey)}</Text>
            </View>
          ))}
        </View>
        <Text style={[styles.widgetHeading, { color: sheetTokens.fg1 }]}>
          {t('profile.widgetHow.featuresTitle')}
        </Text>
        <View style={styles.widgetList}>
          {WIDGET_FEATURES.map((feature) => (
            <View key={feature.textKey} style={styles.widgetFeatureRow}>
              <WidgetFeatureIcon iconKey={feature.iconKey} color={sheetTokens.fg3} />
              <Text style={[styles.widgetItemText, { color: sheetTokens.fg2 }]}>{t(feature.textKey)}</Text>
            </View>
          ))}
        </View>
      </View>
    </PageScreen>
    </FlowScreen>
  )
}
