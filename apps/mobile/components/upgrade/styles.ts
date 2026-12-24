import { SPACING, TOUCH_TARGET_MIN, SMALL_PILL_VISIBLE_MIN } from '@orbit/shared/theme'
import { StyleSheet } from 'react-native'
import { radius } from '@/lib/theme'

export const styles = StyleSheet.create({
  billingStack: { width: '100%', gap: 24 },
  billingWell: { borderRadius: 12, padding: SPACING.s16, gap: 12 },
  billingBody: { fontFamily: 'Geist_400Regular', fontSize: 16, lineHeight: 25 },
  billingSecondary: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 22 },
  billingSectionHeading: { fontFamily: 'Geist_500Medium', fontSize: 14, lineHeight: 22 },
  billingMeta: { fontFamily: 'Geist_400Regular', fontSize: 12, lineHeight: 17, fontVariant: ['tabular-nums'] },
  billingHeading: { fontFamily: 'SpaceGrotesk_500Medium', fontSize: 22, lineHeight: 27, letterSpacing: -0.44, flexShrink: 0 },
  pricingSections: {
    alignSelf: 'flex-start',
    width: '100%',
    gap: 32,
  },
  purchaseGroup: {
    gap: 16,
  },
  purchaseActions: {
    gap: 24,
  },
  allowanceSection: {
    gap: 12,
    paddingHorizontal: SPACING.s16,
  },
  allowanceCard: {
    alignItems: 'stretch',
    borderRadius: 20,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 16,
    padding: SPACING.s16,
  },
  allowanceColumn: {
    flex: 1,
    gap: 4,
    minWidth: 0,
  },
  allowanceDivider: {
    width: 1,
  },
  allowanceLabel: {
    fontFamily: 'Geist_400Regular',
    fontSize: 12,
    letterSpacing: 0.48,
  },
  allowancePerDay: {
    fontFamily: 'Geist_400Regular',
    fontSize: 14,
    lineHeight: 20,
  },
  allowanceNote: {
    fontFamily: 'Geist_400Regular',
    fontSize: 14,
    lineHeight: 22,
  },
  outcomes: {
    gap: 12,
    paddingVertical: SPACING.s8,
  },
  outcomeRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: 12,
  },
  outcomeBody: {
    flex: 1,
    fontFamily: 'Geist_400Regular',
    fontSize: 14,
    lineHeight: 21,
  },
  planState: {
    gap: 16,
    paddingHorizontal: SPACING.s16,
  },
  planChoices: {
    gap: 12,
  },
  planChoicesRow: {
    flexDirection: 'row',
  },
  planChoicesHug: {
    alignItems: 'flex-start',
  },
  planChoiceColumn: {
    flex: 1,
    minWidth: 0,
  },
  intervalCapped: {
    width: '100%',
    maxWidth: 320,
  },
  convertHeader: {
    gap: 8,
    paddingHorizontal: SPACING.s16,
  },
  convertEyebrow: {
    fontFamily: 'Geist_400Regular',
    fontSize: 12,
    letterSpacing: 0.48,
    lineHeight: 17,
  },
  convertPromise: {
    fontFamily: 'Geist_400Regular',
    fontSize: 16,
    lineHeight: 25,
  },
  convertTrust: {
    fontFamily: 'Geist_400Regular',
    fontSize: 14,
    lineHeight: 22,
  },
  freeLink: {
    alignSelf: 'flex-start',
    justifyContent: 'center',
    minHeight: TOUCH_TARGET_MIN,
  },
  freeLinkText: {
    fontFamily: 'Geist_400Regular',
    fontSize: 16,
    lineHeight: 24,
    textDecorationLine: 'underline',
  },
  planGroup: {
    paddingHorizontal: SPACING.s16,
    gap: 16,
  },
  tierCard: {
    borderRadius: 20,
    gap: 8,
    padding: SPACING.s24,
  },
  tierHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  tierName: {
    flex: 1,
    fontFamily: 'Geist_500Medium',
    fontSize: 17,
    lineHeight: 22,
    minWidth: 0,
  },
  tierPrice: {
    fontFamily: 'SpaceGrotesk_600SemiBold',
    fontSize: 28,
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.56,
    lineHeight: 32,
  },
  tierPeriod: {
    fontFamily: 'Geist_400Regular',
    fontSize: 16,
  },
  tierHero: {
    fontFamily: 'Geist_400Regular',
    fontSize: 14,
    lineHeight: 20,
  },
  tierSecond: {
    fontFamily: 'Geist_400Regular',
    fontSize: 12,
    fontVariant: ['tabular-nums'],
    lineHeight: 18,
  },
  tierCoupon: {
    fontFamily: 'Geist_400Regular',
    fontSize: 14,
    lineHeight: 20,
  },
  tierAction: {
    alignItems: 'flex-start',
    paddingTop: SPACING.s8,
    paddingBottom: (TOUCH_TARGET_MIN - SMALL_PILL_VISIBLE_MIN) / 2,
    marginBottom: -(TOUCH_TARGET_MIN - SMALL_PILL_VISIBLE_MIN) / 2,
    paddingHorizontal: (TOUCH_TARGET_MIN - SMALL_PILL_VISIBLE_MIN) / 2,
    marginHorizontal: -(TOUCH_TARGET_MIN - SMALL_PILL_VISIBLE_MIN) / 2,
  },
  renewalNote: {
    fontFamily: 'Geist_400Regular',
    fontSize: 14,
    lineHeight: 22,
  },
  handoffNote: {
    fontFamily: 'Geist_400Regular',
    fontSize: 14,
    lineHeight: 22,
  },
  reassurance: {
    alignItems: 'flex-start',
    gap: 16,
    paddingHorizontal: SPACING.s16,
  },
  reassuranceCopy: {
    alignItems: 'flex-start',
    gap: 8,
  },
  reassurancePrimary: {
    fontFamily: 'Geist_400Regular',
    fontSize: 14,
    lineHeight: 22,
  },
  restoreLink: {
    fontFamily: 'Geist_500Medium',
    fontSize: 14,
  },
  restoreAction: {
    alignSelf: 'center',
    justifyContent: 'center',
    minHeight: TOUCH_TARGET_MIN,
    paddingHorizontal: SPACING.s12,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  disabledAction: {
    opacity: 0.4,
  },
  errorText: {
    fontFamily: 'Geist_400Regular',
    fontSize: 14,
    lineHeight: 22,
    textAlign: 'left',
  },
})
