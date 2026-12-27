import { watchLabels } from './label-watch'

/** Only a development build of the app runs the label check: a release build has NODE_ENV production, and a test run has NODE_ENV test. */
export const LABEL_CHECK_RUNS = process.env.NODE_ENV === 'development'

if (LABEL_CHECK_RUNS) watchLabels()
