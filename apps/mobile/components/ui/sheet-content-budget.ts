import { createContext, useContext } from 'react'

/** The height that the body of the open sheet leaves for its content at the 85% cap. The sheet provides it. */
export const SheetContentBudgetContext = createContext<number | null>(null)

/** The height that the content of a prompt sheet takes in the sheet body: its laid out height with its margins. The prompt sheet provides it. */
export const PromptContentHeightContext = createContext<number | null>(null)

/** The sheet content budget, or null outside a sheet. A block that scales itself to fit reads it. */
export function useSheetContentBudget(): number | null {
  return useContext(SheetContentBudgetContext)
}

/** The height of the prompt sheet content, or null before its first layout and outside a prompt sheet. */
export function usePromptContentHeight(): number | null {
  return useContext(PromptContentHeightContext)
}
