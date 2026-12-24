import { createTimeDisplay } from './locale-format'

const PT_CITY_NAMES: Readonly<Record<string, string>> = {
  Sao_Paulo: 'São Paulo', Belem: 'Belém', Cuiaba: 'Cuiabá', Maceio: 'Maceió', Noronha: 'Fernando de Noronha', Araguaina: 'Araguaína',
  Santarem: 'Santarém', Eirunepe: 'Eirunepé', Lisbon: 'Lisboa', Azores: 'Açores', Mexico_City: 'Cidade do México', New_York: 'Nova York',
  Bogota: 'Bogotá', Asuncion: 'Assunção', Montevideo: 'Montevidéu', Panama: 'Panamá', Havana: 'Havana', London: 'Londres', Rome: 'Roma',
  Berlin: 'Berlim', Vienna: 'Viena', Brussels: 'Bruxelas', Copenhagen: 'Copenhague', Prague: 'Praga', Warsaw: 'Varsóvia', Athens: 'Atenas',
  Moscow: 'Moscou', Istanbul: 'Istambul', Johannesburg: 'Joanesburgo', Tokyo: 'Tóquio', Seoul: 'Seul', Shanghai: 'Xangai', Singapore: 'Singapura',
  Kolkata: 'Calcutá', Bangkok: 'Bangcoc', Jakarta: 'Jacarta', Zurich: 'Zurique', Geneva: 'Genebra', Stockholm: 'Estocolmo', Kiev: 'Kiev',
  Kyiv: 'Kiev', Jerusalem: 'Jerusalém', Tel_Aviv: 'Tel Aviv', Algiers: 'Argel', Cape_Verde: 'Cabo Verde', Sao_Tome: 'São Tomé', Reykjavik: 'Reykjavik',
  Edmonton: 'Edmonton', Anchorage: 'Anchorage', Phoenix: 'Phoenix', Cairo: 'Cairo', Casablanca: 'Casablanca', Nairobi: 'Nairóbi', Lagos: 'Lagos',
  Kathmandu: 'Katmandu', Tehran: 'Teerã', Baghdad: 'Bagdá', Riyadh: 'Riade', Kuwait: 'Kuwait', Dubai: 'Dubai', Karachi: 'Carachi', Dhaka: 'Daca',
  Hong_Kong: 'Hong Kong', Taipei: 'Taipé', Manila: 'Manila', Kuala_Lumpur: 'Kuala Lumpur', Ho_Chi_Minh: 'Ho Chi Minh', Sydney: 'Sydney', Melbourne: 'Melbourne',
  Auckland: 'Auckland', Honolulu: 'Honolulu', Costa_Rica: 'Costa Rica', El_Salvador: 'El Salvador', Puerto_Rico: 'Porto Rico', Port_of_Spain: 'Port of Spain',
  Santo_Domingo: 'Santo Domingo', Buenos_Aires: 'Buenos Aires', Porto_Velho: 'Porto Velho', Boa_Vista: 'Boa Vista', Campo_Grande: 'Campo Grande', Rio_Branco: 'Rio Branco',
  Dublin: 'Dublin', Amsterdam: 'Amsterdã', Belgrade: 'Belgrado', Bucharest: 'Bucareste', Budapest: 'Budapeste', Luxembourg: 'Luxemburgo', Monaco: 'Mônaco',
  Sofia: 'Sófia', Tallinn: 'Tallinn', Vilnius: 'Vilnius', Zagreb: 'Zagrebe', Bratislava: 'Bratislava', Ljubljana: 'Liubliana',
}

const ACCENTED_CITY_NAMES: Readonly<Record<string, string>> = {
  Sao_Paulo: 'São Paulo', Belem: 'Belém', Cuiaba: 'Cuiabá', Maceio: 'Maceió', Araguaina: 'Araguaína', Santarem: 'Santarém', Eirunepe: 'Eirunepé',
  Sao_Tome: 'São Tomé', Bogota: 'Bogotá', Asuncion: 'Asunción', Cancun: 'Cancún', Merida: 'Mérida', Mazatlan: 'Mazatlán', Curacao: 'Curaçao',
  Ciudad_Juarez: 'Ciudad Juárez', Bahia_Banderas: 'Bahía Banderas',
}

const SUGGESTED_BY_LANGUAGE: Readonly<Record<string, readonly string[]>> = {
  'pt-BR': ['America/Sao_Paulo', 'America/Manaus', 'America/Rio_Branco', 'Europe/Lisbon'],
  en: ['America/New_York', 'America/Chicago', 'America/Los_Angeles', 'Europe/London'],
}

function cityKey(timeZone: string): string {
  return timeZone.split('/').pop() ?? ''
}

function fold(text: string): string {
  return text.normalize('NFD').replaceAll(/\p{M}/gu, '').toLocaleLowerCase()
}

/** The city of a time zone as a person says it in the language: "America/Sao_Paulo" is "São Paulo" in each language, with its accent. */
export function timeZoneCityName(timeZone: string | null | undefined, locale?: string | null): string {
  if (!timeZone) return ''
  const key = cityKey(timeZone)
  const named = locale === 'pt-BR' ? PT_CITY_NAMES[key] ?? ACCENTED_CITY_NAMES[key] : ACCENTED_CITY_NAMES[key]
  return named ?? key.replaceAll('_', ' ')
}

/** The time zones that the list shows before a search: a few places of the language that a person is likely to choose. */
export function suggestedTimeZones(locale?: string | null): readonly string[] {
  return SUGGESTED_BY_LANGUAGE[locale === 'pt-BR' ? 'pt-BR' : 'en']!
}

/** The time on the wall of a time zone now, in the clock format of the person. */
export function timeZoneClock(timeZone: string, locale: string, uses24HourClock: boolean | undefined, now: Date = new Date()): string {
  try {
    return createTimeDisplay(locale, uses24HourClock, timeZone).displayClock(now)
  } catch {
    return ''
  }
}

/** True when the words of the person name the city of the zone in the language, or appear in its raw name. Accents fold away. */
export function timeZoneMatchesQuery(timeZone: string, query: string, locale?: string | null): boolean {
  const words = fold(query.trim())
  if (!words) return true
  const raw = fold(timeZone)
  return raw.includes(words.replaceAll(/\s+/g, '_')) || fold(timeZoneCityName(timeZone, locale)).includes(words)
}
