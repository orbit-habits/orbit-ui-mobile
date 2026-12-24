import React from 'react'
import { View } from 'react-native'
import { act, create } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { controlBoxes, controlProblems } from '@/__tests__/support/control-geometry'
import { __setWindowDimensions } from '@/test-mocks/react-native'
import { testI18n } from '@/__tests__/support/i18n'
import { DeleteAccountFlow } from '@/app/(tabs)/profile/_components/delete-account-flow'
import { FreshStartGuided } from '@/app/(tabs)/profile/_components/fresh-start-flow'
import { SupportFlow } from '@/components/support-flow'
import { ApiKeyCreateFlow } from '@/components/profile/api-key-create-flow'

const mocks = vi.hoisted(() => ({ language: 'pt-BR' }))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: testI18n.getFixedT(mocks.language), i18n: { language: mocks.language } }),
}))
vi.mock('@/lib/posthog', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/posthog')>(), captureGuidedFlowEvent: vi.fn() }))
vi.mock('@/components/ui/flow-screen', async () => {
  const { View: HostView } = await import('react-native')
  return { FlowScreen: ({ children }: { children: React.ReactNode }) => <HostView style={{ flex: 1 }}>{children}</HostView> }
})
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

const HEIGHT = 640
type Tree = ReturnType<typeof create>
let tree: Tree | null = null
afterEach(async () => { if (tree) await act(() => tree!.unmount()); tree = null })

function scrolledAway(problem: string, boxes: ReturnType<typeof controlBoxes>) {
  const [first, second] = problem.split(' covers ')
  return boxes.filter((box) => box.name === first || box.name === second).some((box) => box.clips.some((clip) => box.top < clip.top - 0.5 || box.bottom > clip.bottom + 0.5))
}

const noop = () => {}
const fresh = (step: 'info' | 'confirm') => <FreshStartGuided outcome={null} step={step} deletedItems={['Hábitos']} preservedItems={['Conta']} confirmText="" onConfirmTextChange={noop} loading={false} error="" onContinue={noop} onBack={noop} onClose={noop} onReset={noop} onOpenToday={noop} />
const flows: Record<string, React.ReactElement> = {
  'start over, lists': fresh('info'),
  'start over, confirmation': fresh('confirm'),
  'delete account': <DeleteAccountFlow warnings={['a', 'b', 'c']} offline={false} loading={false} error="" canSend onClose={noop} onSend={noop} />,
  'support, subject': <SupportFlow subjectFocusRequest={0} step="subject" email="ada@example.com" subject={null} message="" appVersion="1.3.154" messageMaxLength={4000} messageOverLimitHint={null} validationMessage={null} error={null} subjectError={null} messageError={null} isSending={false} isOnline disabledReason={null} messageFocusRequest={0} onSubjectSelect={noop} onMessageChange={noop} onMessageBlur={noop} onSend={noop} onEdit={noop} onBack={noop} onClose={noop} />,
  'API key, name': <ApiKeyCreateFlow scoped={false} busy={false} error={null} isReadOnly={false} onReadOnlyChange={noop} expiresAt="" onExpiryChange={noop} createdKey={null} onCreate={() => Promise.resolve(null)} onCreateGrantRequired={noop} onCreated={noop} onClose={noop} />,
}

describe.each([
  ['stays in the width of the screen', /outside the width/],
  ['is 44 points or more in each direction', /: target /],
  ['covers no other control', / covers /],
] as const)('every control of the Perfil question flows %s', (_rule, pattern) => {
  it.each([320, 360, 412])('at %i px', async (width) => {
    const found: string[] = []
    for (const fontScale of [1, 2]) {
      for (const [name, element] of Object.entries(flows)) {
        __setWindowDimensions({ width, height: HEIGHT, scale: 1, fontScale })
        await act(() => { tree = create(<View style={{ width, height: HEIGHT }}>{element}</View>) })
        const controls = controlBoxes(tree!.toJSON() as never, width, { fontScale }).map((control) => ({ ...control, clips: [] }))
        expect(controls.length, `${name} has controls`).toBeGreaterThan(0)
        const boxes = controlBoxes(tree!.toJSON() as never, width, { fontScale })
        const visible = (problem: string) => !(/ covers /.test(problem) && scrolledAway(problem, boxes))
        for (const line of controlProblems(controls, { width, top: -1e6, bottom: 1e6 }).filter((problem) => pattern.test(problem) && visible(problem))) found.push(`${name} x${fontScale}: ${line}`)
        await act(() => tree!.unmount()); tree = null
      }
    }
    expect(found, found.join('\n')).toEqual([])
  })
})
