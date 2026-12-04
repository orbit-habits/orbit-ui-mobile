import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { PillButton, PillLink } from '@/components/ui/pill-button'
import { ProBadge } from '@/components/ui/pro-badge'

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { isTrialActive: false, hasProAccess: true } }) }))

const LOCALES = { en, 'pt-BR': ptBR } as Record<string, unknown>
const message = (locale: string, key: string) => key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], LOCALES[locale]) as string
const PILL_KEYS = ['common.save', 'common.cancel', 'common.delete', 'common.retry', 'common.continue', 'onboarding.flow.guided.remind.allow']

describe('PillButton and ProBadge labels', () => {
  it.each(Object.keys(LOCALES))('draws every pill label as one whole app label in %s', (locale) => {
    for (const key of PILL_KEYS) {
      const label = message(locale, key)
      const view = render(<><PillButton>{label}</PillButton><PillLink href="/x">{label}</PillLink></>)
      const shown = screen.getAllByText(label)
      expect(shown.map((node) => node.getAttribute('data-fit')), `${locale} ${key}`).toEqual(['label', 'label'])
      for (const node of shown) {
        expect(node.className).not.toContain('truncate')
        expect(node.className).not.toContain('line-clamp')
        expect(node.parentElement?.tagName).toMatch(/^(BUTTON|A)$/)
      }
      view.unmount()
    }
  })

  it.each(Object.keys(LOCALES))('draws the ProBadge label as one whole app label in %s', (locale) => {
    for (const variant of ['solid', 'outline'] as const) {
      const label = message(locale, 'trial.proBadge')
      const view = render(<ProBadge alwaysVisible label={label} variant={variant} />)
      expect(screen.getByText(label)).toHaveAttribute('data-fit', 'label')
      view.unmount()
    }
  })

  it('drops a style and a class that a caller forces in and keeps the props that a Radix Slot passes down', () => {
    const forced: object = { style: { marginLeft: 8 }, className: 'ml-4', 'data-state': 'open' }
    render(<PillButton {...forced}>Save</PillButton>)
    const button = screen.getByRole('button', { name: 'Save' })
    expect(button).toHaveAttribute('data-state', 'open')
    expect(button.className).not.toContain('ml-4')
    expect(button.style.marginLeft).toBe('')
  })

  it('draws no wrapper for a ProBadge class that a caller forces in', () => {
    const forced: object = { className: 'ml-auto' }
    const { container } = render(<ProBadge alwaysVisible label="Pro" {...forced} />)
    expect(container.querySelector('.ml-auto')).toBeNull()
  })
})
