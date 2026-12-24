const SLICE = 5;
const nextTask = () =>
  globalThis.scheduler?.yield
    ? globalThis.scheduler.yield()
    : new Promise((done) => {
        setTimeout(done);
      });
let since = 0;
/** Gives the thread back to the page when the work of this task took long enough, so that a build never blocks a scroll. */
export async function breathe() {
  if (performance.now() - since < SLICE) return;
  await nextTask();
  since = performance.now();
}
