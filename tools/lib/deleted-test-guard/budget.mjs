/** The time budget of the guard, counted from its start. */

export const DEFAULT_BUDGET_MINUTES = 10

/** A run that ends with this much time or less left counts as over the budget. */
export const SETTLE_MS = 50

export class BudgetExceeded extends Error {}

/**
 * Starts the clock. `left(slack)` returns the milliseconds that remain and throws `BudgetExceeded` when `slack` or less remain.
 * A caller reads it before a run, to bound the run, and after the run with `SETTLE_MS`: a run that the bound killed ends at the deadline,
 * and a Node timer can fire up to one millisecond early, so a check with no slack could read a killed run as a run in time.
 */
export const startBudget = (budgetMs, now = () => performance.now()) => {
  const deadline = now() + budgetMs
  return {
    left: (slack = 0) => {
      const left = deadline - now()
      if (left <= slack) throw new BudgetExceeded("over the budget")
      return left
    },
  }
}

/** The review reason of a lost test that the guard did not judge in time. */
export const budgetReason = (budgetMs) => `over the ${Number((budgetMs / 60000).toFixed(2))} minute budget`
