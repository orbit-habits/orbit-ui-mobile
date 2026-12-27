'use client'

import { ConversationReveal } from '@/components/chat/conversation-motion'

import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight } from '@/components/ui/icons'
import { useTranslations } from 'next-intl'
import { useChatNavigation } from '@/hooks/use-chat-navigation'
import type { MessageBubbleProps } from '@orbit/shared/chat'
import { getMessageBubbleView, getMessageBubbleOperations, isLongRequest } from '@orbit/shared/chat'

import { useChatStore } from '@/stores/chat-store'
import { LocalImage } from '@/components/ui/local-image'
import { Markdown } from '@/components/ui/markdown'
import { ActionChips } from './action-chips'
import { BreakdownSuggestion } from './breakdown-suggestion'
import { ClarificationCard } from './clarification-card'
import { PendingOperationCard } from './pending-operation-card'
import { OperationOutcomes } from './operation-outcomes'
import { ChatBlock } from './block-registry'

function PersonRequest({ text }: Readonly<{ text: string }>) {
  const t = useTranslations()
  const words = useRef<HTMLParagraphElement>(null)
  const [open, setOpen] = useState(false)
  const [closes, setCloses] = useState(false)
  const long = isLongRequest(text)
  useLayoutEffect(() => {
    const node = words.current
    if (!node || !long || open) return
    const measure = () => setCloses(node.scrollHeight > node.clientHeight + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [long, open, text])
  if (!text.trim()) return null
  return <>
    <div className="cv-bubble"><p ref={words} className="cv-me" data-closed={(long && !open) || undefined}>{text}</p></div>
    {closes ? <button type="button" className="cv-me-all" aria-expanded={open} onClick={() => setOpen(!open)}>{t(open ? 'chat.request.showLess' : 'chat.request.showAll')}</button> : null}
  </>
}


export function MessageBubble(props: Readonly<MessageBubbleProps & { senderLabelId?: string }>) {
  const { message, blockAnswerInteraction, animateEntry, onBreakdownConfirmed, onActionChipClick, senderLabelId } = props
  const t = useTranslations()
  const navigate = useChatNavigation()
  const { isUser, parts, showUnreadableReply, showOperationUpdate, relatedSurfaces, nonSuggestionActions, suggestions, outcomes } = getMessageBubbleView(props)
  const operations = getMessageBubbleOperations(props, useChatStore.getState().transitionMessage)
  const operationOffset = parts.length
  const operationCount = suggestions.length + operations.clarifications.length + operations.pendingOperations.length + (outcomes.length > 0 ? 1 : 0)
  const [mountedStreaming] = useState(props.isStreaming === true)
  const animateProse = animateEntry && (props.isStreaming === true || !mountedStreaming)


  const operationContent = <>
        {!isUser && nonSuggestionActions.length > 0 && (
          <ActionChips actions={nonSuggestionActions} onChipClick={onActionChipClick} />
        )}

        {!isUser && suggestions.length > 0 && (
          <div className="cv-turn">
            {suggestions.map(({ key, ...suggestion }, index) => <ConversationReveal key={key} animate={animateEntry} index={operationOffset + index}><BreakdownSuggestion {...suggestion}
              onConfirmed={() => onBreakdownConfirmed?.()} /></ConversationReveal>)}
          </div>
        )}

        {!isUser && operations.clarifications.length > 0 && (
          <div className="cv-turn">
            {operations.clarifications.map(({ key, ...clarification }, index) => <ConversationReveal key={key} animate={animateEntry} index={operationOffset + suggestions.length + index}><ClarificationCard {...clarification} /></ConversationReveal>)}
          </div>
        )}

        {!isUser && operations.pendingOperations.length > 0 && (
          <div className="cv-turn">
            {operations.pendingOperations.map(({ key, ...operation }, index) => <ConversationReveal key={key} animate={animateEntry} index={operationOffset + suggestions.length + operations.clarifications.length + index}><PendingOperationCard {...operation} onSendMessage={props.onSendMessage} interaction={blockAnswerInteraction} /></ConversationReveal>)}
          </div>
        )}

        {!isUser && outcomes.length > 0 && (
          <div className="cv-turn">
            <ConversationReveal animate={animateEntry} index={operationOffset + operationCount - 1} className="cv-turn"><OperationOutcomes outcomes={outcomes} /></ConversationReveal>
          </div>
        )}
  </>

  return (
    <ConversationReveal animate={isUser && animateEntry} className="cv-turn">
      <span id={senderLabelId} className="sr-only">
        {isUser ? t('chat.senderYou') : t('chat.senderOrbit')}
      </span>

      {showOperationUpdate ? <p className="cv-sub">{t('chat.operationUpdated')}</p> : null}
      {showUnreadableReply ? <p className="cv-sub">{t('chat.unreadableReply')}</p> : null}
      {parts.map(part => {
        if (part.type === 'block') return <ConversationReveal key={part.key} animate={animateEntry} index={part.key}><ChatBlock part={part.part} message={message} savedAnswers={message.blockAnswers} interaction={blockAnswerInteraction} onSendMessage={props.onSendMessage} expired={part.expired} onActionChipClick={onActionChipClick} /></ConversationReveal>
        const picture = part.showImage && message.imageUrl ? <LocalImage
          src={message.imageUrl}
          alt={t('chat.attachmentPreview')}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="cv-pic"
        /> : null
        const prose = isUser
          ? <div key={part.key} data-bubble-role="user" className="select-text cv-mine">{picture}<PersonRequest text={part.text} /></div>
          : <div key={part.key} data-bubble-role="ai" className="select-text cv-it">{picture}<Markdown copyableBlocks className="thread-prose" content={part.text} /></div>
        return isUser ? prose : <ConversationReveal key={part.key} animate={animateProse} index={part.key}>{prose}</ConversationReveal>
      })}

      {operationContent}

      {!isUser && relatedSurfaces.length > 0 && (
        <fieldset className="min-w-0 cv-strip" aria-label={t('chat.related.title')}>
          {relatedSurfaces.map((surface) => (
            <button key={surface.id} type="button" onClick={() => navigate(surface.webRoute)} className="cv-link">
              {t(surface.labelKey)}
              <ArrowUpRight size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          ))}
        </fieldset>
      )}
    </ConversationReveal>
  )
}
