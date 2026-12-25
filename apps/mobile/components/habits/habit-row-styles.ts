import { SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { StyleSheet } from 'react-native'

export const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    position: 'relative',
    overflow: 'hidden',
  },
  structuralColumn: {
    width: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    borderRadius: 999,
    overflow: 'hidden',
  },
  selection: {
    marginLeft: -SPACING.s12,
  },
  bodyButton: {
    flex: 1,
    minWidth: 0,
    minHeight: TOUCH_TARGET_MIN,
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 20,
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  meta: {
    fontFamily: 'Geist_400Regular',
    fontSize: 13,
    lineHeight: 19,
  },
  trailing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.s8,
  },
  trailingSlot: {
    minHeight: 48,
  },
  parentRingButton: {
    width: 48,
    minHeight: 48,
    borderRadius: 12,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuButton: {
    width: 48,
    minHeight: 48,
    borderRadius: 999,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: TOUCH_TARGET_MIN,
    gap: 8,
    paddingHorizontal: SPACING.s12,
    paddingVertical: SPACING.s12,
    borderRadius: 12,
    overflow: 'hidden',
  },
  menuItemLabel: {
    fontFamily: 'Geist_400Regular',
    fontSize: 14,
  },
  menuDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: SPACING.s4,
    marginHorizontal: SPACING.s8,
  },
})
