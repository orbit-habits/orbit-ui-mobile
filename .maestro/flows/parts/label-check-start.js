// Keeps the time at which the flow began, for `assert-labels-fit.js`. The app opens fresh a moment before the flow, so the check looks two minutes back.
output.labelsSince = Date.now() - 120000
