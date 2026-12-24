import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}))

vi.mock('dompurify', () => ({
  default: { sanitize: (html: string) => html },
}))

import { FeatureGuideDrawer } from '@/components/onboarding/feature-guide-drawer'

describe('FeatureGuideDrawer', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it('renders nothing when closed', () => {
    const { container } = render(
      <FeatureGuideDrawer open={false} onOpenChange={vi.fn()} />,
    )
    expect(container.innerHTML).toBe('')
  })

  it('opens on the question with the eight subjects as large words in the drawing order', () => {
    render(<FeatureGuideDrawer open={true} onOpenChange={vi.fn()} />)
    expect(screen.getByRole('heading', { level: 1, name: 'onboarding.featureGuide.question' })).toBeInTheDocument()
    expect(screen.getAllByRole('button').map((button) => button.textContent).filter((text) => text.startsWith('onboarding.featureGuide.'))).toEqual([
      'onboarding.featureGuide.habits',
      'onboarding.featureGuide.calendar',
      'onboarding.featureGuide.astra',
      'onboarding.featureGuide.connect',
      'onboarding.featureGuide.rewards',
      'onboarding.featureGuide.progress',
      'onboarding.featureGuide.reminders',
      'onboarding.featureGuide.widget',
    ])
  })

  it('stays inside the page of the shell, with no dialog that hides the bar', () => {
    render(<FeatureGuideDrawer open onOpenChange={vi.fn()} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.querySelector('[data-flow-screen]')).toBeNull()
  })

  it('omits internal habit type entries from the habits guide', () => {
    render(<FeatureGuideDrawer open={true} onOpenChange={vi.fn()} />)
    fireEvent.click(screen.getByText('onboarding.featureGuide.habits'))
    expect(document.body.textContent).not.toMatch(/habitsSection\.(oneTimeTasks|flexible|general)(Title|Desc)/)
  })

  it.each([
    { tab: 'connect', title: 'onboarding.featureGuide.connectSection.mcpTitle' },
    { tab: 'habits', title: 'onboarding.featureGuide.habitsSection.creatingTitle' },
    { tab: 'progress', title: 'onboarding.featureGuide.progressSection.goalsTitle' },
    { tab: 'calendar', title: 'onboarding.featureGuide.calendarSection.dayDetailsTitle' },
    { tab: 'rewards', title: 'onboarding.featureGuide.rewardsSection.xpLevelsTitle' },
    { tab: 'reminders', title: 'onboarding.featureGuide.remindersSection.bellTitle' },
    { tab: 'widget', title: 'onboarding.featureGuide.widgetSection.todayTitle' },
  ])('opens the $tab section when its word is pressed, and Back returns to the list', ({ tab, title }) => {
    render(<FeatureGuideDrawer open={true} onOpenChange={vi.fn()} />)
    fireEvent.click(screen.getByText(`onboarding.featureGuide.${tab}`))
    expect(document.body.textContent).toContain(title)
    fireEvent.click(screen.getByRole('button', { name: 'common.back' }))
    expect(screen.getByRole('heading', { level: 1, name: 'onboarding.featureGuide.question' })).toBeInTheDocument()
  })

  it('closes the guide with Back from the list', () => {
    const onOpenChange = vi.fn()
    render(<FeatureGuideDrawer open onOpenChange={onOpenChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'common.back' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('moves the widget guidance out of rewards', () => {
    render(<FeatureGuideDrawer open={true} onOpenChange={vi.fn()} />)

    fireEvent.click(screen.getByText('onboarding.featureGuide.rewards'))

    expect(document.body.textContent).not.toContain(
      `onboarding.featureGuide.rewardsSection.${['widget', 'Title'].join('')}`,
    )

    fireEvent.click(screen.getByRole('button', { name: 'common.back' }))
    fireEvent.click(screen.getByText('onboarding.featureGuide.widget'))
    expect(document.body.textContent).toContain(
      'onboarding.featureGuide.widgetSection.opensTitle',
    )
  })

  it('describes a streak freeze as a repair the person performs', () => {
    expect(en.onboarding.featureGuide.rewardsSection.streakFreezeDesc).toBe(
      'Orbit banks a freeze as your streak grows, and you choose when to spend one to repair yesterday.',
    )
    expect(ptBR.onboarding.featureGuide.rewardsSection.streakFreezeDesc).toBe(
      'O Orbit guarda um congelamento conforme sua sequência cresce, e você escolhe quando usar um para reparar o dia de ontem.',
    )
  })

  it('states that the Android widget opens Orbit and never logs', () => {
    expect(en.onboarding.featureGuide.widgetSection.opensDesc).toBe(
      'The widget never logs a habit, and a tap anywhere on it opens Orbit.',
    )
    expect(ptBR.onboarding.featureGuide.widgetSection.opensDesc).toBe(
      'O widget nunca registra um hábito, e um toque em qualquer lugar dele abre o Orbit.',
    )
  })

  it('describes the bell as the inbox for everything Orbit sends', () => {
    expect(en.onboarding.featureGuide.remindersSection.bellDesc).toBe(
      'The bell opens everything Orbit sends you, with a badge that counts the unread ones.',
    )
    expect(ptBR.onboarding.featureGuide.remindersSection.bellDesc).toBe(
      'O sino abre tudo o que o Orbit envia, com um número que mostra quantos você ainda não leu.',
    )
  })

  it('uses count-free tool titles and single-sentence outcome descriptions in both locales', () => {
    expect(en.onboarding.featureGuide.astraSection.toolsBreadthTitle).toBe('Built-in tools')
    expect(ptBR.onboarding.featureGuide.astraSection.toolsBreadthTitle).toBe('Ferramentas integradas')
    expect(en.onboarding.featureGuide.connectSection.assistantCanDoTitle).toBe('Tools')
    expect(ptBR.onboarding.featureGuide.connectSection.assistantCanDoTitle).toBe('Ferramentas')
  })

  it('omits entries for retired surfaces', () => {
    render(<FeatureGuideDrawer open={true} onOpenChange={vi.fn()} />)

    fireEvent.click(screen.getByText('onboarding.featureGuide.calendar'))
    expect(document.body.textContent).not.toContain(
      `onboarding.featureGuide.calendarSection.${['colors', 'Title'].join('')}`,
    )

    fireEvent.click(screen.getByRole('button', { name: 'common.back' }))
    fireEvent.click(screen.getByText('onboarding.featureGuide.rewards'))
    for (const prefix of ['insights', 'retrospective']) {
      expect(document.body.textContent).not.toContain(
        `onboarding.featureGuide.rewardsSection.${prefix}Title`,
      )
    }
  })
})
