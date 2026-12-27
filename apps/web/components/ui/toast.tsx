'use client'

import * as Primitive from '@radix-ui/react-toast'
import { resolveMotionPreset, SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'

import { AnimatePresence, motion, useIsPresent } from 'motion/react'
import { useViewportMatch } from '@/hooks/use-viewport-match'
import { useCallback, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useToastLifecycle } from '@/hooks/use-toast-lifecycle'
import type { ToastProps } from '@orbit/shared/contracts/feedback'
import { IconButton } from '@/components/ui/icon-button'
import { Check, X, RefreshCw } from '@/components/ui/icons'

export function WorkingMark() {
  return (
    <span className="flex items-center gap-1 text-[var(--fg-2)]" data-working-mark aria-hidden="true">
      <span className="size-1 rounded-full bg-current" />
      <span className="size-1 rounded-full bg-current" />
      <span className="size-1 rounded-full bg-current" />
    </span>
  )
}

function DoneMark() {
  return (
    <span
      className="grid size-6 shrink-0 place-items-center rounded-full bg-[var(--fg-1)] text-[var(--bg)]"
      data-done-mark
      aria-hidden="true"
    >
      <Check size={16} strokeWidth={2.5} />
    </span>
  )
}

type ToastSurfaceProps = Readonly<ToastProps & { onDismiss?: () => void }>

export function Toast(props: ToastSurfaceProps) {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const { dismissed, dismiss } = useToastLifecycle(props, hovered || focused, props.onDismiss)
  return <AnimatePresence propagate>{!dismissed ? <ToastSurface key={`${props.kind}:${props.message}`} props={props} dismiss={dismiss} setHovered={setHovered} setFocused={setFocused} /> : null}</AnimatePresence>
}

function ToastSurface({ props, dismiss, setHovered, setFocused }: Readonly<{
  props: ToastSurfaceProps
  dismiss: () => void
  setHovered: (value: boolean) => void
  setFocused: (value: boolean) => void
}>) {
  const t = useTranslations()
  const outsideEscape = useRef(false)
  const [viewport, setViewport] = useState<HTMLOListElement | null>(null)
  const present = useIsPresent()
  const reducedMotion = useViewportMatch('(prefers-reduced-motion: reduce)')
  const preset = resolveMotionPreset('toast', Boolean(reducedMotion))
  const spatialTransition = reducedMotion ? { y: { duration: 0 }, scale: { duration: 0 } } : {}
  const handleBlur = useCallback((event: React.FocusEvent<HTMLLIElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false)
  }, [setFocused])

  return (
    <motion.div data-toast-motion="" inert={!present} aria-hidden={!present || undefined}
      initial={reducedMotion ? false : { opacity: 0, y: preset.shift, scale: preset.scaleFrom }}
      animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: preset.enterDuration / 1000, ease: preset.enterEasing, ...spatialTransition } }}
      exit={{ opacity: 0, y: preset.shift, scale: preset.scaleFrom, transition: { duration: preset.exitDuration / 1000, ease: preset.exitEasing, ...spatialTransition } }}>
    <Primitive.Provider announcerContainer={viewport?.parentElement ?? undefined} label={t('notifications.title')}><Primitive.Root
      key={`${props.kind}:${props.message}`}
      open
      onOpenChange={(open) => { if (!open && !outsideEscape.current) dismiss() }}
      onEscapeKeyDown={(event) => {
        outsideEscape.current = !viewport?.contains(event.target as Node)
        queueMicrotask(() => { outsideEscape.current = false })
      }}
      duration={Infinity}
      type={props.kind === 'lost' ? 'foreground' : 'background'}
      role="group"
      aria-label={props.message}
      data-kind={props.kind}
      tabIndex={-1}
      data-paper="flip"
      className="k-note"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={handleBlur}
    >
      {props.kind === 'working' ? <WorkingMark /> : null}
      {props.kind === 'done' ? <DoneMark /> : null}
      {(props.kind === 'neutral' || props.kind === 'lost') && props.icon ? (
        <span className="shrink-0 text-[var(--fg-2)]" aria-hidden="true">
          {props.icon}
        </span>
      ) : null}

      <span className="k-note-words flex min-w-0 flex-auto flex-col gap-1">
        <span data-toast-message className="text-[0.9375rem] leading-[22px]">
          {props.message}
        </span>
        {props.kind === 'lost' ? (
          <span className="k-cap">
            {props.detail}
          </span>
        ) : null}
      </span>

      <ToastControls props={props} present={present} dismiss={dismiss} setFocused={setFocused} />
    </Primitive.Root><Primitive.Viewport ref={setViewport} hotkey={[]} label={t('notifications.title')} className="m-0 list-none p-0" /></Primitive.Provider></motion.div>
  )
}

function ToastControls({ props, present, dismiss, setFocused }: Readonly<{
  props: ToastProps
  present: boolean
  dismiss: () => void
  setFocused: (value: boolean) => void
}>) {
  const t = useTranslations()
  return (
      <div className="ms-auto flex shrink-0 items-center gap-3">
        {props.actionLabel ? props.actionIcon ? (
          <Primitive.Action altText={props.actionLabel} asChild>
            <IconButton disabled={!present} label={props.actionLabel} onFocus={() => setFocused(true)} onClickCapture={(event) => event.preventDefault()} onClick={() => props.onAction()}>
              <RefreshCw size={20} aria-hidden="true" />
            </IconButton>
          </Primitive.Action>
        ) : (
          <Primitive.Action altText={props.actionLabel}
            disabled={!present}
            className="orbit-press-content inline-flex cursor-pointer items-center justify-center whitespace-nowrap border-0 bg-transparent p-3 text-[0.9375rem] leading-[22px] font-semibold"
            style={{ fontFamily: 'var(--font-sans)', minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN, margin: -SPACING.s4 }}
            onFocus={() => setFocused(true)}
            onClick={(event) => { event.preventDefault(); props.onAction() }}
          >
            <span>{props.actionLabel}</span>
          </Primitive.Action>
        ) : null}
        <Primitive.Close asChild>
          <IconButton disabled={!present} label={t('common.close')} onClick={dismiss}>
            <X size={16} aria-hidden="true" />
          </IconButton>
        </Primitive.Close>
      </div>
  )
}
