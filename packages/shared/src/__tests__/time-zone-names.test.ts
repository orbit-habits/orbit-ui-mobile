import { describe, expect, it } from 'vitest'
import { filterTimeZones } from '../utils/profile-preferences'
import { suggestedTimeZones, timeZoneCityName, timeZoneClock, timeZoneMatchesQuery } from '../utils/time-zone-names'

const ZONES = ['America/Sao_Paulo', 'America/Manaus', 'Europe/Lisbon', 'Europe/London', 'America/New_York']

describe('time zone names', () => {
  it('says the city with its accents, and with the Portuguese name in Portuguese', () => {
    expect(timeZoneCityName('America/Sao_Paulo', 'pt-BR')).toBe('São Paulo')
    expect(timeZoneCityName('Europe/Lisbon', 'pt-BR')).toBe('Lisboa')
    expect(timeZoneCityName('America/Sao_Paulo', 'en')).toBe('São Paulo')
    expect(timeZoneCityName('America/Argentina/Buenos_Aires', 'pt-BR')).toBe('Buenos Aires')
  })

  it('finds a zone by the name of its city and by its raw id', () => {
    expect(filterTimeZones(ZONES, 'lisboa', 'pt-BR')).toEqual(['Europe/Lisbon'])
    expect(filterTimeZones(ZONES, 'são paulo', 'pt-BR')).toEqual(['America/Sao_Paulo'])
    expect(filterTimeZones(ZONES, 'Europe/Lis', 'pt-BR')).toEqual(['Europe/Lisbon'])
    expect(filterTimeZones(ZONES, 'nova york', 'pt-BR')).toEqual(['America/New_York'])
    expect(timeZoneMatchesQuery('America/Manaus', 'manaus', 'en')).toBe(true)
    expect(timeZoneMatchesQuery('America/Manaus', 'lisboa', 'pt-BR')).toBe(false)
  })

  it('shows the time on the wall of the zone in the clock format of the person', () => {
    const noon = new Date('2026-01-01T12:00:00Z')
    expect(timeZoneClock('America/Sao_Paulo', 'pt-BR', true, noon)).toBe('09:00')
    expect(timeZoneClock('Europe/Lisbon', 'en', false, noon)).toMatch(/^12:00\s?PM$/)
  })

  it('suggests places of the language before any search', () => {
    expect(suggestedTimeZones('pt-BR')[0]).toBe('America/Sao_Paulo')
    expect(suggestedTimeZones('en')[0]).toBe('America/New_York')
  })
})
