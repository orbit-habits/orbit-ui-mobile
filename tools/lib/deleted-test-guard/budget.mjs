/** The time budget of the guard, counted from its start. */

export const DEFAULT_BUDGET_MINUTES = 10

export class BudgetExceeded extends Error {}

/**
 * Starts the clock. `left()` returns the milliseconds that remain and throws `BudgetExceeded` when none remain.
 * A caller reads it before a run, to bound the run, and after the run: a run that the bound killed ends after the deadline.
 */
export const startBudget = (budgetMs, now = () => performance.now()) => {
  const deadline = now() + budgetMs
  return {
    left: () => {
      const left = deadline - now()
      if (left <= 0) throw new BudgetExceeded("over the budget")
      return left
    },
  }
}

/** The review reason of a lost test that the guard did not judge in time. */
export const budgetReason = (budgetMs) => `over the ${Number((budgetMs / 60000).toFixed(2))} minute budget`
