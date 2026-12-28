import { useEffect, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { LONG_WAIT_MS } from '@orbit/shared/utils/load-module'
import { usePaperTokens } from './paper'

interface LongWaitProps {
  left: number
  right: number
  inline?: boolean
}

function LongWaitWords({ left, right, inline }: Readonly<LongWaitProps>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  return (
    <View pointerEvents="none" style={[inline ? styles.inline : styles.words, { backgroundColor: tokens.bg, paddingLeft: left, paddingRight: right }]}>
      <Text accessibilityLiveRegion="polite" style={[styles.text, { color: tokens.fg2 }]}>{t('common.longWait')}</Text>
    </View>
  )
}

/** The words of a page that waits for the server much longer than usual. They stand over the end of the skeleton, so nothing moves when they come. */
export function LongWait(props: Readonly<LongWaitProps>) {
  const [late, setLate] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), LONG_WAIT_MS)
    return () => clearTimeout(timer)
  }, [])
  return late ? <LongWaitWords {...props} /> : null
}

const styles = StyleSheet.create({
  words: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingVertical: 16 },
  inline: { paddingVertical: 16 },
  text: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 20 },
})
