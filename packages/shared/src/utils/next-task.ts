/**
 * Ends the current task, so the browser can answer a press and draw before the rest runs. It works in a tab that is not on the screen too.
 * https://web.dev/articles/optimize-long-tasks
 */
export const nextTask = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve) })
