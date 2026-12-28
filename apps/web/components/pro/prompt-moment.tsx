'use client'

import { onDemand } from '@/lib/on-demand'
import type { PromptMomentProps } from './prompt-moment-page'

const { useModule: usePageModule } = onDemand(() => import('./prompt-moment-page'))

/** One question over the day. Its page loads the first time that a question opens. */
export function PromptMoment(props: Readonly<PromptMomentProps>) {
  const { module } = usePageModule(true)
  return module ? <module.PromptMomentPage {...props} /> : null
}
