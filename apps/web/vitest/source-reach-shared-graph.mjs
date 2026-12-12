// WHY: a test that lists packages/shared/src reads each file there from disk. This lazy glob is never called; it gives the graph an edge to each file, so `vitest --changed` selects the test. https://github.com/thomasluizon/orbit-tickets/issues/2654
export const sharedSourceReach = import.meta.glob(['../../../packages/shared/src/**/*.{ts,tsx,css}', '!../../../packages/shared/src/__tests__/**'])
