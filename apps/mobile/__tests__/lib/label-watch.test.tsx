import { describe, expect, it } from 'vitest'
import { labelFault } from '@/lib/label-watch'

const line = (text: string) => ({ text })

describe('labelFault', () => {
  it('refuses an app label of a control that takes a second line', () => {
    expect(labelFault({ children: 'Compartilhar progresso' }, true, [line('Compartilhar '), line('progresso')], 1)).toBe('the label "Compartilhar progresso" takes 2 lines')
  })

  it('refuses a header and a `fit="label"` text that wraps, also outside a control', () => {
    expect(labelFault({ children: 'Notificações', accessibilityRole: 'header' }, false, [line('Notifica'), line('ções')], 1)).toContain('takes 2 lines')
    expect(labelFault({ children: 'Perfil', 'data-fit': 'label' }, false, [line('Per'), line('fil')], 1)).toContain('takes 2 lines')
  })

  it('lets a sentence wrap, in a control too when it is marked as prose', () => {
    expect(labelFault({ children: 'Your habits will show here once you add one.' }, false, [line('Your habits will show here '), line('once you add one.')], 1)).toBeUndefined()
    expect(labelFault({ children: 'Quando estiver pronto, o próximo passo é ler.', 'data-fit': 'prose' }, true, [line('Quando estiver pronto, o próximo '), line('passo é ler.')], 1)).toBeUndefined()
  })

  it('lets a label wrap above the font scale of 1.3', () => {
    expect(labelFault({ children: 'Sincronizar calendário' }, true, [line('Sincronizar '), line('calendário')], 1.5)).toBeUndefined()
  })

  it('refuses an app text that ends in an ellipsis, and the nested parts count as its text', () => {
    expect(labelFault({ children: 'Notifications', numberOfLines: 1 }, false, [line('Notificati…')], 1)).toBe('"Notifications" ends in an ellipsis')
    expect(labelFault({ children: ['March ', <TextPart key="year">2027</TextPart>], numberOfLines: 1 }, false, [line('March 20')], 1)).toBe('"March 2027" ends in an ellipsis')
    expect(labelFault({ children: ['March ', <TextPart key="year">2027</TextPart>], numberOfLines: 1 }, false, [line('March 2027')], 1)).toBeUndefined()
  })

  it('lets a text that the person typed end in an ellipsis', () => {
    expect(labelFault({ children: 'Read a longer book chapter before the evening walk', 'data-fit': 'user', numberOfLines: 1 }, true, [line('Read a longer book…')], 1)).toBeUndefined()
    expect(labelFault({ children: 'Read a longer book chapter', 'data-measure': true }, true, [line('Read a longer '), line('book chapter')], 1)).toBeUndefined()
  })
})

function TextPart({ children }: Readonly<{ children: string }>) {
  return children
}
