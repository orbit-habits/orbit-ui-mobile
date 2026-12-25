import { SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { useMenuState } from '@/hooks/use-menu-state'
import { createContext, useContext, useEffect, useId, useMemo, useRef, type ReactNode, type ComponentProps } from 'react'
import { menuLayout, type MenuItem, type MenuLayout, type MenuProps } from '@orbit/shared/contracts/overlay'
import * as Primitive from '@rn-primitives/dropdown-menu'
import { useComposedRefs } from '@rn-primitives/hooks'
import { Dimensions, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { Check } from '@/components/ui/icons'
import { Icon } from '@/components/ui/icon'
import { Sheet, useSheetHost } from '@/components/ui/sheet'
import { SwitchTrack } from '@/components/ui/switch'
import { SIZES } from '@/components/kit/sizes'
import { useScreen } from '@/components/kit/use-screen'
import { PaperScope } from '@/components/kit/paper'
import { createTokensV2, KIT_FONT_SCALE, kitType } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { Easing, Keyframe, ReduceMotion } from 'react-native-reanimated'
import { EntranceView } from '@/components/ui/entrance'
import { PressScale } from '@/components/motion/press-scale'
import { usePressValue } from '@/components/motion/press-value'
import { MotionPressable } from '@/components/ui/motion-pressable'
import { useResolvedMotionPreset } from '@/lib/motion'
import { useUIStore } from '@/stores/ui-store'

const PANEL_WIDTH = 320
const MenuContext = createContext<ReturnType<typeof useMenuState> & { triggerRef: React.RefObject<Primitive.TriggerRef | null> } | null>(null)

function useMenu() {
  const context = useContext(MenuContext)
  if (!context) throw new Error('Menu parts require a Root')
  return context
}

export function Root({ open, onOpenChange, children }: Readonly<{ open?: boolean; onOpenChange?: (open: boolean) => void; children: ReactNode }>) {
  const state = useMenuState(open, onOpenChange)
  const triggerRef = useRef<Primitive.TriggerRef>(null)
  const context = useMemo(() => ({ ...state, triggerRef }), [state])
  return <MenuContext.Provider value={context}>
    <Primitive.Root onOpenChange={state.changeOpen} style={styles.root}>
      <ControlledRoot />{children}
    </Primitive.Root>
  </MenuContext.Provider>
}

function ControlledRoot() {
  const { open, triggerRef } = useMenu()
  const primitive = Primitive.useRootContext()
  useEffect(() => {
    if (primitive.open === open) return
    if (open) triggerRef.current?.open()
    else primitive.onOpenChange(false)
  }, [open, primitive, triggerRef])
  return null
}

export function Trigger({ ref, ...props }: ComponentProps<typeof Primitive.Trigger>) {
  const { triggerRef } = useMenu()
  const composedRef = useComposedRefs(triggerRef, ref)
  return <Primitive.Trigger ref={composedRef} {...props} />
}

export const Portal = Primitive.Portal

type ContentProps = Omit<MenuProps, 'open' | 'onClose' | 'anchorRef'> & {
  onItemPress?: (id: string) => void
}

export function Content({ items = [], onSelect, title, shortTitle, titleMode, presentation = 'auto', wideFrom = 900, align = 'end', onItemPress }: Readonly<ContentProps>) {
  const { open, close } = useMenu()
  const { width } = useWindowDimensions()
  const onClose = close
  const orderedItems = [...items.filter((item) => !item.destructive), ...items.filter((item) => item.destructive)]
  const sheet = presentation === 'sheet' || (presentation === 'auto' && width < wideFrom)
  if (!open || items.length === 0) return null
  if (sheet) return <MenuSheet items={orderedItems} onClose={onClose} onItemPress={onItemPress} onSelect={onSelect} title={title} shortTitle={shortTitle} titleMode={titleMode} />
  return <PaperScope tone="flip"><AnchoredContent items={orderedItems} title={title} align={align} onSelect={(id) => { onClose(); onSelect?.(id) }} /></PaperScope>
}

function AnchoredContent({ items, title, align, onSelect }: Readonly<{ items: readonly MenuItem[]; title?: string; align: 'start' | 'end'; onSelect: (id: string) => void }>) {
  'use no memo' // WHY: React Compiler would cache the screen size, so a rotation would keep the old one. https://react.dev/reference/react-compiler/directives/use-no-memo
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const { width, height } = useWindowDimensions()
  const screen = Dimensions.get('screen')
  const preset = useResolvedMotionPreset('menu')
  const entrance = preset.reducedMotionEnabled ? undefined : { shiftY: -preset.shift, scaleFrom: preset.scaleFrom, duration: preset.enterDuration, easing: preset.enterEasing }
  const exiting = useMemo(() => new Keyframe({
    0: { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] },
    100: { opacity: 0, transform: [{ translateY: -preset.shift }, { scale: preset.scaleFrom }], easing: Easing.bezier(...preset.exitEasing) },
  }).duration(preset.exitDuration).reduceMotion(ReduceMotion.System), [preset])
  const overlayId = `menu:${useId()}`
  const register = useUIStore((state) => state.registerOpenOverlay)
  const unregister = useUIStore((state) => state.unregisterOpenOverlay)
  useEffect(() => { register(overlayId); return () => unregister(overlayId) }, [overlayId, register, unregister])
  return <Portal><View key={overlayId} collapsable={false} style={StyleSheet.absoluteFill} pointerEvents="box-none" accessibilityViewIsModal>
    <Primitive.Overlay accessibilityElementsHidden importantForAccessibility="no" style={[StyleSheet.absoluteFill, styles.catcher]} />
    <Primitive.Content accessibilityLabel={title} accessibilityRole="menu" align={align} sideOffset={8} insets={{ top: 8, bottom: Math.max(0, screen.height - height) + 8, left: 8, right: Math.max(0, screen.width - width) + 8 }} style={{ width: Math.min(PANEL_WIDTH, width - 16) }}>
      <EntranceView motion={entrance} exiting={exiting} style={[styles.panel, { backgroundColor: tokens.bg }]}>
        <ScrollView style={{ maxHeight: Math.max(0, height - 32), flexGrow: 0 }} keyboardShouldPersistTaps="handled">
          <MenuItems items={items} sheetPresentation={false} onActivate={onSelect} />
        </ScrollView>
      </EntranceView>
    </Primitive.Content>
  </View></Portal>
}

function MenuSheet({ items, onItemPress, onSelect, onClose, title, shortTitle, titleMode }: Readonly<ContentProps & { onClose: () => void }>) {
  const { sheetRef, closeSheet } = useSheetHost()
  return <Sheet ref={sheetRef} open title={titleMode === 'typed' ? title : shortTitle ?? title} titleMode={titleMode} accessibleTitle={title} onClose={onClose}>
    <View accessibilityRole="menu" accessibilityLabel={title}>
      <MenuItems items={items ?? []} sheetPresentation onActivate={(id) => { onItemPress?.(id); closeSheet(() => { onClose(); onSelect?.(id) }) }} />
    </View>
  </Sheet>
}

interface MenuItemsProps { items: readonly MenuItem[]; sheetPresentation: boolean; onActivate: (id: string) => void }

function MenuItems({ items, sheetPresentation, onActivate }: Readonly<MenuItemsProps>) {
  const { width, left, right, fontScale } = useScreen()
  const layout = menuLayout(items, { width: width - left - right, fontScale })
  const rows = items.map((item) => <Item key={item.id} item={item} layout={layout} sheetPresentation={sheetPresentation} onActivate={onActivate} />)
  if (!sheetPresentation || layout === 'rows') return rows
  return <View style={layout === 'grid' ? styles.grid : styles.words}>{rows}</View>
}

function ItemMark({ checked, choice }: Readonly<{ checked?: boolean; choice: boolean }>) {
  const tokens = useMenuTokens()
  const { fontScale } = useWindowDimensions()
  if (checked === undefined) return null
  if (!choice) return <SwitchTrack checked={checked} />
  return checked ? <View style={{ height: 20 * fontScale, justifyContent: 'center' }}><Check size={20} color={tokens.fg1} strokeWidth={2} /></View> : null
}

function useMenuTokens() {
  const { currentScheme, currentTheme } = useAppTheme()
  return createTokensV2(currentScheme, currentTheme)
}

function ItemFace({ item, layout, sheetPresentation }: Readonly<{ item: MenuItem; layout: MenuLayout; sheetPresentation: boolean }>) {
  const tokens = useMenuTokens()
  const { fontScale } = useWindowDimensions()
  const cell = sheetPresentation && layout === 'grid'
  const color = item.destructive ? tokens.statusBadText : tokens.fg1
  if (sheetPresentation && layout === 'words') {
    return <Text style={[kitType.pill, { color: item.checked ? tokens.bg : color }]}>{item.label}</Text>
  }
  return <>
    {item.icon ? <Icon color={item.destructive ? tokens.statusBadText : tokens.fg2} name={item.icon} size={20} strokeWidth={2} /> : null}
    <Text numberOfLines={fontScale > KIT_FONT_SCALE || cell ? undefined : 1} style={[styles.label, cell ? styles.cellLabel : null, { color }]}>{item.label}</Text>
    <ItemMark checked={item.checked} choice={layout === 'words'} />
    {item.badge ? <Text style={[kitType.note, { color: tokens.fg3 }]}>{item.badge}</Text> : null}
  </>
}

const SHEET_ITEM_STYLES = { rows: 'sheetItem', grid: 'cell', words: 'word' } as const

export function Item({ item, layout, sheetPresentation, onActivate }: Readonly<{ item: MenuItem; layout: MenuLayout; sheetPresentation: boolean; onActivate: (id: string) => void }>) {
  const { fontScale } = useWindowDimensions()
  const press = usePressValue()
  const tokens = useMenuTokens()
  const disabled = item.disabled === true && !item.badge
  const pill = sheetPresentation && layout === 'words' ? { backgroundColor: item.checked ? tokens.fg1 : tokens.bgElev2 } : null
  const large = fontScale > KIT_FONT_SCALE ? styles.large : null
  const content = (
    <MotionPressable
      static
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      accessibilityRole={item.checked === undefined ? 'menuitem' : 'checkbox'}
      accessibilityState={{ disabled, checked: item.checked }}
      disabled={disabled}
      style={[styles.item, large, sheetPresentation ? styles[SHEET_ITEM_STYLES[layout]] : null, pill, disabled ? styles.disabled : null]}
    >
      <PressScale pressed={press.pressed} disabled={disabled} style={[styles.itemContent, large]}>
        <ItemFace item={item} layout={layout} sheetPresentation={sheetPresentation} />
      </PressScale>
    </MotionPressable>
  )

  return item.checked === undefined
    ? <Primitive.Item asChild disabled={disabled} textValue={item.label} closeOnPress={false} onPress={() => onActivate(item.id)}>{content}</Primitive.Item>
    : <Primitive.CheckboxItem asChild disabled={disabled} textValue={item.label} closeOnPress={false} checked={item.checked} onCheckedChange={() => onActivate(item.id)}>{content}</Primitive.CheckboxItem>
}

const styles = StyleSheet.create({
  root: { display: 'contents' },
  overlay: {
    flex: 1,
  },
  catcher: {
    backgroundColor: 'transparent',
  },
  panel: { borderRadius: 22, padding: SPACING.s8 },
  item: { alignItems: 'center', flexDirection: 'row', minHeight: TOUCH_TARGET_MIN, paddingHorizontal: SPACING.s12, paddingVertical: SPACING.s8 },
  sheetItem: { minHeight: 52, paddingHorizontal: SPACING.s0 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: SPACING.s16 },
  cell: { width: '47%', minHeight: 52, paddingHorizontal: SPACING.s0 },
  cellLabel: { fontSize: 15, lineHeight: 18 },
  words: { flexDirection: 'row', flexWrap: 'wrap', gap: SIZES.answer.gap },
  word: { minWidth: TOUCH_TARGET_MIN, minHeight: SIZES.answer.height, paddingVertical: SPACING.s4, paddingHorizontal: SIZES.answer.side, borderRadius: SIZES.answer.height / 2 },
  large: { alignItems: 'flex-start' },
  itemContent: {
    alignItems: 'center',
    flexGrow: 1,
    flexShrink: 1,
    flexDirection: 'row',
    gap: 12,
  },
  label: { ...kitType.row, flex: 1 },
  disabled: {
    opacity: 0.4,
  },
})
