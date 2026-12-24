import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Desk } from '@/components/kit/desk'
import { usePaperTokens } from '@/components/kit/paper'
import { useScreen } from '@/components/kit/use-screen'
import { IconButton } from '@/components/ui/icon-button'
import { ArrowLeft } from '@/components/ui/icons'
import { kitType } from '@/lib/theme'

type AskStore = { get: () => ReactNode; set: (node: ReactNode) => void; subscribe: (listener: () => void) => () => void }

function createAskStore(): AskStore {
  let node: ReactNode = null
  const listeners = new Set<() => void>()
  return {
    get: () => node,
    set: (next) => { node = next; listeners.forEach((listener) => listener()) },
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } },
  }
}

const AskHost = createContext<AskStore | null>(null)

/** The conversation owns the place where an open question stands. A block that has no such place draws itself where it is. */
export function useAskHost() {
  const [store] = useState(createAskStore)
  const open = useSyncExternalStore(store.subscribe, () => store.get() !== null, () => false)
  return { store, open, Provider: AskHost.Provider }
}

/** The place of the open question. Only this part draws again when a block publishes, so a block that publishes on each render does not loop through its parent. */
export function AskSlot() {
  const store = useContext(AskHost)
  const node = useSyncExternalStore(store ? store.subscribe : noSubscribe, store ? store.get : noNode, noNode)
  return <>{node}</>
}

const noSubscribe = () => () => {}
const noNode = (): ReactNode => null

export function useAskPublish(node: ReactNode, open: boolean): boolean {
  const store = useContext(AskHost)
  useEffect(() => {
    if (!store || !open) return
    store.set(node)
  })
  useEffect(() => () => { store?.set(null) }, [store])
  useEffect(() => { if (store && !open) store.set(null) }, [store, open])
  return store !== null
}

type AskStageProps = Readonly<{
  heading: string
  headingRef?: (node: Text | null) => void
  caption?: string
  lead?: string
  back?: { label: string; onPress: () => void }
  ways: ReactNode
  status?: ReactNode
  children: ReactNode
}>

/** Orbit's question is the large sentence. The answers stand on the desk below it. */
export function AskStage({ heading, headingRef, caption, lead, back, ways, status, children }: AskStageProps) {
  const { left, right } = useScreen()
  const tokens = usePaperTokens()
  return <>
    <View style={[styles.top, { paddingLeft: left, paddingRight: right }]}>
      {back ? <IconButton label={back.label} onClick={back.onPress}><ArrowLeft size={20} accessible={false} /></IconButton> : null}
      {caption ? <Text accessibilityLiveRegion="polite" style={[kitType.note, { color: tokens.fg3 }]}>{caption}</Text> : null}
    </View>
    <View style={{ paddingLeft: left, paddingRight: right, paddingBottom: 16, gap: 8 }}>
      <Text ref={headingRef} accessibilityRole="header" style={[kitType.number, styles.heading, { color: tokens.fg1 }]}>{heading}</Text>
      {lead ? <Text style={[kitType.lead, { color: tokens.fg2 }]}>{lead}</Text> : null}
    </View>
    <Desk ways={ways}>
      {children}
      {status}
    </Desk>
  </>
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48 },
  heading: { fontSize: 32, lineHeight: 35, letterSpacing: -1.4 },
})
