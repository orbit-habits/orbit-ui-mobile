export interface HabitViewSearchState {
  view: string
  text: string
  query: string
  focusRequest?: number
}

export type HabitViewSearchAction = { type: 'clear' }
  | { type: 'text'; text: string }
  | { type: 'flush'; view: string }

export function createHabitViewSearchState(view: string): HabitViewSearchState {
  return { view, text: '', query: '' }
}

export function updateHabitViewSearch(state: HabitViewSearchState, action: HabitViewSearchAction): HabitViewSearchState {
  switch (action.type) {
    case 'clear': return { ...state, text: '', query: '' }
    case 'text': return { ...state, text: action.text }
    case 'flush': return state.view === action.view ? { ...state, query: state.text.trim() } : state
  }
}

/** A person filters the list: the field has text, or the local filter still shows matches. The list then holds only the habits that match, so no screen may judge the day or the account from it. */
export function isHabitViewFiltering(search: Readonly<Pick<HabitViewSearchState, 'text' | 'query'>>): boolean {
  return search.text.trim() !== '' || search.query !== ''
}

const SEARCH_DELAY = 300

interface SearchStore {
  getState: () => HabitViewSearchState
  getInitialState: () => HabitViewSearchState
  setState: (update: (state: HabitViewSearchState) => HabitViewSearchState) => void
  subscribe: (listener: (state: HabitViewSearchState, previous: HabitViewSearchState) => void) => () => void
}

export interface HabitViewSearchField {
  store: SearchStore
  changeText: (text: string) => void
  clear: () => void
  stop: () => void
  requestFocus: () => void
}

/** The filter field of one list view, outside React: each letter changes the text at once, and the query follows when the typing rests. */
export function createHabitViewSearchField(view: string, createStore: (initial: () => HabitViewSearchState) => SearchStore): HabitViewSearchField {
  const store = createStore(() => createHabitViewSearchState(view))
  let timer: ReturnType<typeof setTimeout> | undefined
  const send = (action: HabitViewSearchAction) => store.setState((state) => updateHabitViewSearch(state, action))
  const stop = () => clearTimeout(timer)
  return {
    store,
    stop,
    requestFocus: () => store.setState((state) => ({ ...state, focusRequest: (state.focusRequest ?? 0) + 1 })),
    changeText: (text) => {
      stop()
      send({ type: 'text', text })
      timer = setTimeout(() => send({ type: 'flush', view }), SEARCH_DELAY)
    },
    clear: () => { stop(); send({ type: 'clear' }) },
  }
}
