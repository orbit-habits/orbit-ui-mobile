import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StyleSheet, View } from 'react-native'
import { Resvg } from '@resvg/resvg-js'
import { CalendarSyncBoundary } from '@/app/(tabs)/calendar/_components/calendar-sync-boundary'
import { i18n } from '@/lib/i18n'
import { measureProfileRow } from '@/__tests__/support/profile-row-geometry'

vi.unmock('react-i18next')
vi.unmock('@/components/ui/sheet')
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@lodev09/react-native-true-sheet', () => ({
  TrueSheet: class TrueSheet extends React.Component<{ children?: React.ReactNode; header?: React.ReactNode; footer?: React.ReactNode }> {
    present = vi.fn(async () => {})
    dismiss = vi.fn(async () => {})
    render() { return <>{this.props.header}{this.props.children}{this.props.footer}</> }
  },
}))
const TestRenderer = require('react-test-renderer')
afterEach(async () => { await i18n.changeLanguage('en') })

function renderBoundary() {
  let tree!: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(
    <CalendarSyncBoundary isConnected hasProAccess autoSyncState={undefined} onAutoSyncChange={async () => {}} onSyncNow={async () => {}}
      locale={i18n.language} t={i18n.t} render={({ tool, rows, notes }) => <View>{tool}{rows}{notes}</View>} />) })
  return tree
}

function textWidth(text: string, fontSize: number) {
  const font = require.resolve('@expo-google-fonts/geist/400Regular/Geist_400Regular.ttf')
  const bounds = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="100"><text y="50" font-family="Geist" font-size="${fontSize}">${text}</text></svg>`, { font: { fontFiles: [font], loadSystemFonts: false } }).getBBox()!
  return bounds.x + bounds.width
}

function measureBoundary(tree: ReturnType<typeof TestRenderer.create>, width: number) {
  return measureProfileRow(tree.toJSON(), width - 52, 1)
}

describe('Android Calendars sync boundary label geometry', () => {
  it.each([320, 360, 384, 412].flatMap((width) => ['en', 'pt-BR'].map((locale) => ({ width, locale }))))('fits the current sync controls at $width in $locale', async ({ width, locale }) => {
    await i18n.changeLanguage(locale)
    const tree = renderBoundary()
    try {
      const measured = measureBoundary(tree, width)
      for (const key of ['calendar.autoSync.automaticImport']) {
        const text = measured.texts.find((text) => text.label === i18n.t(key))!
        expect(text, key).toBeDefined()
        expect(text.lines, JSON.stringify(text)).toBe(1)
        expect(text.clipped).toBe(false)
      }
      const status = measured.texts.find((text) => text.label === i18n.t('calendar.autoSync.lastSyncedNever'))!
      expect(status, 'status line').toBeDefined()
      expect(status.clipped).toBe(false)
      expect(status.right).toBeLessThanOrEqual(width - 52)
      const sync = measured.controls.find((control) => control.accessibilityLabel === i18n.t('calendar.autoSync.syncNow'))!
      expect(sync.targetWidth).toBeGreaterThanOrEqual(44)
      expect(sync.targetHeight).toBeGreaterThanOrEqual(44)
      const title = measured.texts.find((text) => text.label === i18n.t('calendar.autoSync.automaticImport'))!
      const titleHost = tree.root.findAllByType('Text').find((node: { props: { children?: unknown } }) => node.props.children === title.label)!
      expect(textWidth(title.label, Number(StyleSheet.flatten(titleHost.props.style).fontSize))).toBeLessThanOrEqual(title.width)
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it('measures the former label against the current column row at compact width', async () => {
    await i18n.changeLanguage('pt-BR')
    const tree = renderBoundary()
    try {
      const title = measureBoundary(tree, 320).texts.find((text) => text.label === i18n.t('calendar.autoSync.automaticImport'))!
      const titleHost = tree.root.findAllByType('Text').find((node: { props: { children?: unknown } }) => node.props.children === title.label)!
      expect(textWidth('Sincronização automática', Number(StyleSheet.flatten(titleHost.props.style).fontSize))).toBeLessThanOrEqual(title.width)
    } finally { TestRenderer.act(() => tree.unmount()) }
  })
})
