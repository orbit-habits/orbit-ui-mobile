// The label check judges a text 1.5 seconds after its last layout (`apps/mobile/lib/label-watch.tsx`), so the flow stays on the page a little longer. Maestro has no sleep.
const until = Date.now() + 2500
while (Date.now() < until) { /* waiting */ }
