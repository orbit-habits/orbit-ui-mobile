'use client'

import { PageName } from './big-title'
import { useEffect, type CSSProperties, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import type { PageSkeletonProps, SceneSpec } from '@orbit/shared/contracts/kit'
import { dialPlaces, dialRingPath } from '@orbit/shared/utils'
import { useOneBeat } from '@/components/ui/use-one-beat'
import { useIsWideDesktop } from '@/hooks/use-is-desktop'
import { SceneSlot } from './scene-slot'
import { TopBar } from './top-bar'

const bone = (width: string, order: number, more?: CSSProperties) => ({ '--w': width, '--k': order, ...more }) as CSSProperties
const DAY = [120, 90, 150, 100, 130]
const round = (value: number) => Math.round(value * 10) / 10
const LINES = [46, 34, 58, 40, 52, 30, 44, 38]

function Top({ shape, top }: Readonly<{ shape: PageSkeletonProps['shape']; top: ReactNode }>) {
  const router = useRouter()
  const t = useTranslations()
  if (top !== undefined) return <>{top}</>
  return shape === 'habit' ? <TopBar onBack={() => router.back()} backLabel={t('common.back')} /> : <TopBar />
}

function Title({ order = 0 }: Readonly<{ order?: number }>) {
  return <div className="k-load-title"><i style={bone('56%', order, { height: 28 })} /><i style={bone('72%', order + 1, { height: 28 })} /></div>
}

function Lines({ rows, check = false }: Readonly<{ rows: number; check?: boolean }>) {
  return <div className="k-load-lines">{Array.from({ length: rows }, (_, index) => (
    <div key={index} className="k-load-line">
      {check ? <i data-round="" style={bone('22px', index)} /> : null}
      <span><i style={bone(`${LINES[index % LINES.length]}%`, index)} /></span>
      <i data-round={check ? '' : undefined} style={bone(check ? '24px' : '44px', index)} />
    </div>
  ))}</div>
}

const DIALS = [{ layout: 'phone', top: '46%', front: '46px', moon: '22px' }, { layout: 'small', top: '46%', front: '46px', moon: '22px' }, { layout: 'wide', top: '45%', front: '72px', moon: '28px' }] as const

function Day() {
  return <><span className="k-load-hub" data-scene="hub" aria-hidden="true" />{DIALS.map(({ layout, top, front, moon }) => (
    <div key={layout} className="k-load-day" data-for={layout}>
      <svg className="k-way" width="1" height="1" aria-hidden="true" style={{ top }}><path d={dialRingPath(layout)} /></svg>
      {dialPlaces(DAY.map(() => false), 2, layout).map((place, index) => (
        <div key={place.y} className="k-load-moon" style={{ left: place.x, top: `calc(${top} + ${place.y}px)` }}>
          <i data-round="" style={bone(index === 2 ? front : moon, Math.abs(index - 2))} />
          <i style={bone(`${DAY[index]}px`, Math.abs(index - 2), { height: index === 2 ? 20 : 12 })} />
        </div>
      ))}
    </div>
  ))}</>
}

function Month({ weekdays }: Readonly<{ weekdays?: readonly string[] }>) {
  return <>
    <div className="k-load-main">
      <div className="k-load-title"><i style={bone('42%', 0, { height: 28 })} /></div>
      {weekdays ? <div className="k-load-week" aria-hidden="true">{weekdays.map((letter, index) => <small key={`${letter}-${index}`}>{letter}</small>)}</div> : null}
      <div className="k-load-month">{Array.from({ length: 35 }, (_, index) => <i key={index} data-round="" style={bone(`${8 + ((index * 7) % 14)}px`, Math.floor(index / 7) + (index % 7) / 2)} />)}</div>
    </div>
    <div className="k-load-side"><Lines rows={5} check /></div>
  </>
}

function Sun() {
  return <>
    <svg className="k-load-sun" viewBox="0 0 300 300" aria-hidden="true">
      {Array.from({ length: 30 }, (_, index) => {
        const angle = (index / 30) * Math.PI * 2 - Math.PI / 2
        const end = 96 + ((index * 13) % 40)
        return <path key={index} style={{ '--k': index / 3 } as CSSProperties} d={`M${round(150 + 70 * Math.cos(angle))} ${round(150 + 70 * Math.sin(angle))}L${round(150 + end * Math.cos(angle))} ${round(150 + end * Math.sin(angle))}`} />
      })}
    </svg>
    <Title order={2} />
  </>
}

function Habit() {
  return <>
    <svg className="k-load-sun" viewBox="0 0 300 300" aria-hidden="true">
      {Array.from({ length: 30 }, (_, index) => {
        const angle = (index / 30) * Math.PI * 2 - Math.PI / 2
        return <circle key={index} style={{ '--k': index / 3 } as CSSProperties} cx={round(150 + 116 * Math.cos(angle))} cy={round(150 + 116 * Math.sin(angle))} r="6.5" />
      })}
    </svg>
    <div><Title order={2} /><Lines rows={3} /></div>
  </>
}

function FlowShape() {
  return <>
    <div className="k-sky k-grow k-load-part"><i data-round="" className="k-load-orbit" style={bone('132px', 0)} /></div>
    <div className="k-mid"><div role="progressbar" aria-busy="true" className="k-ask k-load-part"><i style={bone('66%', 1, { height: 30 })} /><i style={bone('88%', 2, { height: 30 })} /></div></div>
    <section data-paper="flip" className="k-desk k-load-part">
      <i style={bone('58%', 3, { height: 12 })} />
      <div className="k-load-row" style={{ minHeight: 48 }}><i style={bone('72%', 4, { height: 20 })} /></div>
      <div className="k-load-row">{[64, 44, 52, 48].map((width, index) => <i key={width} style={bone(`${width}px`, 5 + index, { height: 14 })} />)}</div>
      <i data-pill="" style={bone('132px', 9, { height: 48 })} />
    </section>
  </>
}

function Talk() {
  return <><span className="k-gap" /><div className="k-load-lines"><i style={bone('62%', 0, { height: 26 })} /><i style={bone('88%', 1)} /><i style={bone('74%', 2)} /><i style={bone('40%', 3)} /></div></>
}

const SHAPES = {
  day: () => <Day />,
  list: (rows = 8) => <><Lines rows={rows} check /></>,
  month: (_rows, weekdays) => <Month weekdays={weekdays} />,
  sun: () => <Sun />,
  habit: () => <Habit />,
  settings: (rows = 7) => <><Title /><Lines rows={rows} /></>,
  talk: () => <Talk />,
  words: (rows = 4) => <><Title /><Lines rows={rows} /></>,
  plans: () => <><span className="k-gap" /><Title /><Lines rows={4} check /></>,
} satisfies Record<Exclude<PageSkeletonProps['shape'], 'flow'>, (rows?: number, weekdays?: readonly string[]) => React.ReactElement>

/** The app has shown its first page, so a later waiting shape never blanks the bar or the rail again. */
export function markBooted() {
  if (!document.querySelector('[data-page-skeleton]')) document.documentElement.dataset.booted = ''
}

const WAITING_DAY = [null, null, null, null, null]

function waitingScene(shape: PageSkeletonProps['shape'], wide: boolean, scene: SceneSpec | null | undefined): SceneSpec | undefined {
  if (scene !== undefined) return scene ?? undefined
  return shape === 'day' ? { act: 'dial', options: wide ? { size: 2.7, thing: 1.7 } : undefined, front: 2, objects: WAITING_DAY } : undefined
}

/** The top line and the bar are real at once. Only the content waits, as one shape that beats as one. */
export function PageSkeleton({ name, shape, label, rows, top, weekdays, scene }: Readonly<PageSkeletonProps>) {
  useOneBeat()
  const spec = waitingScene(shape, useIsWideDesktop(), scene)
  useEffect(() => () => { requestAnimationFrame(markBooted) }, [])
  if (shape === 'flow') return <div data-screen="loading" data-page-skeleton="flow" aria-busy="true" aria-label={label} className="k-screen"><Top shape={shape} top={top} /><FlowShape /></div>
  return (
    <div data-screen="loading" data-page-skeleton={shape} className="k-screen">
      <PageName>{name}</PageName>
      <Top shape={shape} top={top} />
      <div role="progressbar" aria-busy="true" aria-label={label} className="k-load">{SHAPES[shape](rows, weekdays)}</div>
      <SceneSlot scene={spec} />
    </div>
  )
}

/** The month while its data waits, in the places of the ready month: the same grid and letters, a dot for each day. The frame around it is the real page, so the top line stays. */
export function MonthLoading({ label, weekdays }: Readonly<{ label: string; weekdays: readonly string[] }>) {
  useOneBeat()
  useEffect(() => () => { requestAnimationFrame(markBooted) }, [])
  return (
    <div role="progressbar" aria-busy="true" aria-label={label} data-page-skeleton="month" className="k-month">
      {weekdays.map((letter, index) => <small key={`${letter}-${index}`} aria-hidden="true">{letter}</small>)}
      {Array.from({ length: 35 }, (_, index) => (
        <span key={index} className="k-day" aria-hidden="true"><i style={{ '--s': `${8 + ((index * 7) % 14)}px`, '--k': Math.floor(index / 7) + (index % 7) / 2 } as CSSProperties} /></span>
      ))}
    </div>
  )
}

/** The name of the period while it waits: a bone of the size of the name, and the places of the two arrows. */
export function TurnLoading() {
  return (
    <div className="k-turn" aria-hidden="true">
      <span className="k-big k-turn-wait"><i /></span>
      <span className="k-gap" />
      <span className="k-ib" />
      <span className="k-ib" />
    </div>
  )
}

/** The day panel of a wide window while it waits. */
export function SideLoading() {
  return <div className="k-load" style={{ minHeight: 0 }} aria-hidden="true"><div className="k-load-side"><Lines rows={5} check /></div></div>
}
