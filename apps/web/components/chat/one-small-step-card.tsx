'use client'

import { useState } from 'react'
import { createUseOneSmallStepActions, type AnswerBlockProps, type SendOneSmallStepMessage } from '@orbit/shared/chat'
import type { OneSmallStepCard as StartingStepCard } from '@orbit/shared/contracts/blocks'
import { BlockFrame } from './block-frame'
import { PersonalTextDetails } from '@/components/ui/personal-text-details'
import { ToolPill } from '@/components/kit/tool-pill'
import { OrbitMascotIcon } from '@/components/ui/orbit-mascot'

const useOneSmallStepActions = createUseOneSmallStepActions({ useState })

export function OneSmallStepCard({ card, onSendMessage, interaction }: Readonly<{
  card: StartingStepCard
  onSendMessage?: SendOneSmallStepMessage
  interaction?: AnswerBlockProps['interaction']
}>) {
  const actions = useOneSmallStepActions(onSendMessage, interaction)
  return <BlockFrame title={card.suggestion.goal} titleMode="typed" count={null} state={actions.sending ? 'acting' : 'resting'} items={[]}
    body={<PersonalTextDetails outset typography={{ role: 'h2', tone: 'fg1' }}>{card.suggestion.step}</PersonalTextDetails>}
    actions={card.actions.map(action => <ToolPill key={action.id} name={action.label} icon={OrbitMascotIcon} disabled={actions.disabled} onPress={() => void actions.submit(action)}>{action.label}</ToolPill>)} />
}
