/** The time budget of the guard, counted from the start of its job or, with no job start time, from its own start. */

export const DEFAULT_BUDGET_MINUTES = 10

/** A run that ends with this much time or less left counts as over the budget. */
export const SETTLE_MS = 50

/**
 * The job time that a budget counted from the job start keeps after its deadline, for the parts of the job that the guard cannot time.
 * Run 49145797519 took 4 s from the job start to its first step, and 7 s from the end of the budget to the end of the job
 * (cleanup, summary, pull request comment and post steps). The other 9 s are a margin for a slower runner.
 */
export const JOB_OVERHEAD_MS = 20_000

export class BudgetExceeded extends Error {}

/**
 * Starts the clock. `startedAt` is the start of the job in epoch milliseconds: the time since then and `JOB_OVERHEAD_MS` come off the budget.
 * `left(slack)` returns the milliseconds that remain and throws `BudgetExceeded` when `slack` or less remain.
 * A caller reads it before a run, to bound the run, and after the run with `SETTLE_MS`: a run that the bound killed ends at the deadline,
 * and a Node timer can fire up to one millisecond early, so a check with no slack could read a killed run as a run in time.
 */
export const startBudget = (budgetMs, { startedAt, now = () => performance.now(), wallNow = Date.now } = {}) => {
  const spent = startedAt === undefined ? 0 : wallNow() - startedAt + JOB_OVERHEAD_MS
  const deadline = now() + budgetMs - spent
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
