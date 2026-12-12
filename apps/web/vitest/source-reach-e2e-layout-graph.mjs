// WHY: a test that lists e2e/layout reads each file there from disk. This lazy glob is never called; it gives the graph an edge to each file, so `vitest --changed` selects the test. https://github.com/thomasluizon/orbit-tickets/issues/2654
export const e2eLayoutReach = import.meta.glob('../e2e/layout/*.{ts,mjs}')
