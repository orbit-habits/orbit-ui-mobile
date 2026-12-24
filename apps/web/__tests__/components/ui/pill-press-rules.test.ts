import { readFileSync } from 'node:fs'
import postcss, { type Rule } from 'postcss'
import { describe, expect, it } from 'vitest'
import { motionDurations, motionEasings, type ButtonVariant } from '@orbit/shared/theme'
import { actionClasses } from '@/components/ui/pill-action-style'

const stylesheet = postcss.parse(readFileSync('app/globals.css', 'utf8'))

const pressFills: Record<ButtonVariant, true> = { primary: true, secondary: true, ghost: true, destructive: true, caution: true, ink: true }

function ruleWith(selector: string): Rule {
  const rules: Rule[] = []
  stylesheet.walkRules((rule) => { if (rule.selectors.includes(selector)) rules.push(rule) })
  expect(rules, selector).toHaveLength(1)
  return rules[0]!
}

function value(rule: Rule, property: string): string[] {
  const values: string[] = []
  rule.walkDecls(property, (declaration) => { values.push(declaration.value) })
  return values
}

function pressFillClasses(classes: string): string[] {
  return classes.split(' ').filter((name) => /(^|:)active:bg-\[/.test(name))
}

describe('web pill press feedback', () => {
  it('eases the press scale on the shared press duration and enter curve', () => {
    const [transition] = value(ruleWith('.orbit-pill-action'), 'transition')
    expect(transition).toContain('scale var(--dur-press) var(--ease-out)')
    expect(transition).toContain('opacity var(--dur-1) var(--ease-out)')
    const tokens: Record<string, string[]> = {}
    stylesheet.walkDecls(/^--(dur-press|ease-out)$/, (declaration) => { (tokens[declaration.prop] ??= []).push(declaration.value) })
    expect(tokens).toEqual({
      '--dur-press': [`${motionDurations.press}ms`],
      '--ease-out': [`cubic-bezier(${motionEasings.enter.join(', ')})`],
    })
  })

  it.each(['button', 'link'] as const)('gives every %s variant a press with no fill box: the pill scales through k-press and paints nothing behind its word', (element) => {
    for (const variant of Object.keys(pressFills) as ButtonVariant[]) {
      expect(actionClasses(variant, 'sm', element).split(' '), `${variant} ${element}`).toContain('k-press')
      expect(pressFillClasses(actionClasses(variant, 'sm', element)), `${variant} ${element}`).toEqual([])
      expect(pressFillClasses(actionClasses(variant, 'sm', element, true)), `${variant} ${element} loading`).toEqual([])
    }
  })

  it('paints no press fill behind the quiet ghost either', () => {
    expect(pressFillClasses(actionClasses('ghost', 'sm', 'button', false, true))).toEqual([])
  })

  it('scales a pressed chip only when the person allows motion', () => {
    const pressed = ruleWith('.chip:not(:disabled):active')
    expect(value(pressed, 'scale')).toEqual(['0.96'])
    expect(value(pressed, 'transform')).toEqual([])
    expect(pressed.parent?.type).toBe('atrule')
    expect((pressed.parent as { params?: string }).params).toBe('(prefers-reduced-motion: no-preference)')
  })

  it('lets the primary button and FAB press fill win over their pointer hover, also on touch', () => {
    const hover = ruleWith('button[data-variant="primary"]:enabled:hover')
    const pressed = ruleWith('button[data-variant="primary"]:enabled:not([data-loading]):active')
    expect(hover.selectors).toEqual(['button[data-variant="primary"]:enabled:hover', '[data-fab]:hover'])
    expect(pressed.selectors).toEqual(['button[data-variant="primary"]:enabled:not([data-loading]):active', '[data-fab]:active'])
    expect(value(hover, 'background')).toEqual(['var(--primary-hover)'])
    expect(value(pressed, 'background')).toEqual(['var(--primary-pressed)'])
    expect(pressed.parent?.type, 'unlayered and outside the hover query').toBe('root')
    expect(pressed.source!.start!.line).toBeGreaterThan(hover.source!.start!.line)
  })
})
