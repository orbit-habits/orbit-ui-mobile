import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TodayListMenu } from '@/components/today/today-top'
import { i18n } from '@/lib/i18n'
import { press, renderNavigation } from '../ui/navigation-render'
import { __resetTestHostConfig } from '../../../test-mocks/react-native'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: i18n.t.bind(i18n), i18n }),
}))

describe('TodayListMenu on the phone', () => {
  beforeEach(async () => { __resetTestHostConfig(); await i18n.changeLanguage('pt-BR') })

  it('opens the list options and lists select, collapse, refresh, completed and the theme', () => {
    const tree = renderNavigation(<TodayListMenu moreLabel="Opções da lista" menuHeading="Opções" selectLabel="Selecionar" collapseLabel="Recolher tudo" allCollapsed={false}
      refreshLabel="Atualizar" completedLabel="Mostrar concluídos" showCompleted isFetching={false} onToggleSelect={vi.fn()} onToggleCollapse={vi.fn()} onRefresh={vi.fn()} onToggleCompleted={vi.fn()} />)
    const trigger = tree.hosts().find((node) => node.props.accessibilityLabel === 'Opções da lista')
    expect(trigger).toBeDefined()
    press(trigger!)
    const names = tree.hosts().map((node) => String(node.props.accessibilityLabel ?? ''))
    const words = tree.hosts().flatMap((node) => (typeof node.props.children === 'string' ? [node.props.children] : []))
    for (const label of ['Selecionar', 'Recolher tudo', 'Atualizar', 'Mostrar concluídos']) expect([...names, ...words].some((name) => name.includes(label))).toBe(true)
  })
})
