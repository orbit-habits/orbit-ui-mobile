export interface HabitViewSearchState {
  view: string
  text: string
  query: string
}

export type HabitViewSearchAction = { type: 'clear' }
  | { type: 'text'; text: string }
  | { type: 'flush'; view: string }

export function createHabitViewSearchState(view: string): HabitViewSearchState {
  return { view, text: '', query: '' }
}

export function updateHabitViewSearch(state: HabitViewSearchState, action: HabitViewSearchAction): HabitViewSearchState {
  switch (action.type) {
    case 'clear': return createHabitViewSearchState(state.view)
    case 'text': return { ...state, text: action.text }
    case 'flush': return state.view === action.view ? { ...state, query: state.text.trim() } : state
  }
}

/** A person filters the list: the text is typed, or its request still runs. The list then holds only the habits that match, so no screen may judge the day or the account from it. */
export function isHabitViewFiltering(search: Readonly<Pick<HabitViewSearchState, 'text' | 'query'>>): boolean {
  return search.text.trim() !== '' || search.query !== ''
}
