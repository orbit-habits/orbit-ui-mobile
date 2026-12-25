interface ChoiceSave<T> {
  value: T
  previous: T
  save: (value: T) => Promise<unknown>
  onFail: (held: T, error: unknown) => void
}

/** Saves a choice that a person can change faster than the server answers. One request runs at a time, a choice that a newer one replaced is not sent, and the last choice wins. */
export function createLastChoiceSaver<T>(): (choice: ChoiceSave<T>) => void {
  const waiting: ChoiceSave<T>[] = []
  let running = false

  async function run(previous: T) {
    let held = previous
    running = true
    for (let choice = waiting.pop(); choice; choice = waiting.pop()) {
      waiting.length = 0
      try {
        await choice.save(choice.value)
        held = choice.value
      } catch (error: unknown) {
        if (waiting.length === 0) choice.onFail(held, error)
      }
    }
    running = false
  }

  return (choice) => {
    waiting.push(choice)
    if (!running) void run(choice.previous)
  }
}
