import { describe, expect, it } from 'vitest'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'
import { DESTINATION_ICONS, SHELL_DESTINATION_IDS, getDestinationForCommand } from '../utils/destination-icons'
import { searchCommands } from '../utils/search-commands'

describe('Destination icon identity', () => {
  it('keeps the four roots, each with the icon of the bar', () => {
    expect(SHELL_DESTINATION_IDS).toEqual(['hoje', 'calendario', 'progresso', 'perfil'])
    expect(SHELL_DESTINATION_IDS.map((id) => DESTINATION_ICONS[id].icon)).toEqual(['CheckCircle', 'Calendar', 'BarChart3', 'User'])
  })
})
