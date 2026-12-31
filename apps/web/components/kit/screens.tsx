import type { ReactNode } from 'react'
import { PageScroll } from './page-scroll'
import type { MomentScreenProps, PageScreenProps, SentenceScreenProps } from '@orbit/shared/contracts/kit'
import { BigTitle, PageName } from './big-title'
import { Lead } from './words'
import { SceneSlot } from './scene-slot'
import { Ways } from './ways'
import { SentenceMid, SentenceScene } from './sentence-mid'
import { useBarOff } from './use-bar-off'

export function MomentScreen({ name, top, scene, figure, figureHidden, title, line, children, ways, side, paper = 'page', max, talk, announce, bar }: Readonly<MomentScreenProps>) {
  useBarOff(bar === false)
  return (
    <div data-screen="moment" data-paper={paper} className="k-screen">
      <PageName>{name}</PageName>
      {top}
      <div className="k-speech">
        <div className="k-told">
          {figure ? <div className="k-body"><strong className="k-huge k-figure" data-scene="huge" data-long={figure.length > 2 || undefined} aria-hidden={figureHidden || undefined}>{figure}</strong></div> : null}
          <div className="k-ask" role={announce}><BigTitle max={max} level={name ? 2 : 1}>{title}</BigTitle>{line ? <Lead>{line}</Lead> : null}</div>
          {children ? <div className="k-body">{children}</div> : null}
        </div>
        {ways ? <Ways>{ways}</Ways> : null}
      </div>
      <div data-scene="sky" className="k-sky k-grow" />
      {side ? <section className="k-moment-side">{side}</section> : null}
      <SceneSlot scene={scene} talk={talk} />
    </div>
  )
}

export function SentenceScreen({ name, top, scene, title, sentence, desk, talk, bar }: Readonly<SentenceScreenProps & { name?: string }>) {
  useBarOff(bar === false)
  return (
    <div data-screen="sentence" className="k-screen">
      <PageName>{name}</PageName>
      {top}
      <div data-scene="sky" className="k-sky k-grow" />
      <SentenceMid>
        {title ? <div className="k-ask"><BigTitle level={name ? 2 : 1}>{title}</BigTitle></div> : null}
        {sentence}
      </SentenceMid>
      {desk}
      <SentenceScene scene={scene} talk={talk} />
    </div>
  )
}

/** `sceneSlot` is a scene that follows its own state, so that a step of it does not render the page. */
export function PageScreen({ name, top, scene, sceneSlot, title, head, children, side, sideLabel, dock, talk, fill, scrollKey }: Readonly<PageScreenProps & { sceneSlot?: ReactNode; sideLabel?: string }>) {
  return (
    <div data-screen="page" data-side={side ? true : undefined} data-page-viewport={dock ? '' : undefined} className="k-screen">
      <PageName>{name}</PageName>
      {top}
      {title ? <div className="k-ask"><BigTitle level={name ? 2 : 1}>{title}</BigTitle></div> : null}
      {head}
      <div className="k-columns">
        {fill ? children : <PageScroll key={scrollKey}>{children}</PageScroll>}
        {side ? <section className="k-side" aria-label={sideLabel} tabIndex={sideLabel ? 0 : undefined}>{side}</section> : null}
      </div>
      {dock ? <div className="k-page-dock">{dock}</div> : null}
      {sceneSlot ?? <SceneSlot scene={scene} talk={talk} />}
    </div>
  )
}
