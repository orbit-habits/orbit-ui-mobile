import { Fragment } from 'react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToReadableStream } from 'react-dom/server.edge'
import { createTranslator } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { Lockup } from '@/components/ui/lockup'
import { OrbitMascotDrawing } from '@/components/ui/orbit-mascot-drawing'
import { PillAnchor } from '@/components/ui/pill-anchor'
import { ArrowUpRight } from '@/components/ui/icons'
import { neutralColors } from '@orbit/shared/theme'
import { splitTitle } from '@orbit/shared/utils'
import { buildThemeBootstrapScript } from '@/lib/theme-bootstrap'
import { resolveWebThemeVariables } from '@/lib/theme-dom'

const fonts = `
@font-face { font-family:Geist; font-weight:400 600; src:url(data:font/woff2;base64,${readFileSync(join(process.cwd(), 'fonts/geist-latin.woff2')).toString('base64')}) format('woff2'); }
@font-face { font-family:'Space Grotesk'; font-weight:500 600; src:url(data:font/woff2;base64,${readFileSync(join(process.cwd(), 'fonts/space-grotesk-latin.woff2')).toString('base64')}) format('woff2'); }
`
const themeStyles = (['dark', 'light'] as const).map(mode =>
  `.${mode}{color-scheme:${mode};${Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value}`).join(';')}}`,
).join('')
const styles = `${fonts}${themeStyles}
:root { --font-sans:Geist,sans-serif; --font-display:'Space Grotesk',sans-serif; --r-card:20px; }
* { box-sizing:border-box; margin:0; }
html { font-synthesis:none; -webkit-font-smoothing:antialiased; -moz-osx-font-smoothing:grayscale; }
body { background:var(--bg); color:var(--fg-1); font-family:var(--font-sans); }
main { min-height:100dvh; display:grid; grid-template-columns:minmax(0,1fr); grid-template-rows:auto 1fr; align-items:center; padding:28px 26px 40px; }
.brand { display:flex; align-items:center; min-height:44px; }
.words { display:grid; gap:16px; justify-items:start; max-width:520px; }
.desktop-auth-art { display:none; }
.desktop-auth-orbit { position:relative; }
.desktop-auth-check { position:absolute; top:6%; right:4%; }
.desktop-auth-links { position:absolute; right:-14%; bottom:-6%; width:58%; height:auto; }
h1 { font-family:var(--font-display); font-size:clamp(34px,9vw,64px); font-weight:500; line-height:1.05; letter-spacing:-0.035em; text-wrap:balance; }
h1 span + span { color:var(--primary-soft); }
p { font-size:16px; line-height:1.55; color:var(--fg-2); overflow-wrap:anywhere; text-wrap:pretty; }
@media (min-width:1024px) { main { grid-template-columns:minmax(360px,5fr) 7fr; grid-template-rows:1fr; padding:0 0 0 60px; } .brand { position:absolute; left:44px; top:30px; } .desktop-auth-art { display:grid; place-items:center; height:100%; } .desktop-auth-orbit > svg:first-child { width:300px; height:auto; } h1 span { display:block; } }
.orbit-pill-action { display:inline-flex; align-items:center; justify-content:center; white-space:nowrap; position:relative; border-radius:999px; color:var(--fg-on-primary); background:var(--primary); text-decoration:none; font-weight:500; font-family:var(--font-sans); transition:background-color 240ms cubic-bezier(0.2,0,0,1); }
.orbit-pill-action::after { content:""; position:absolute; inset:-4px 0; }
.orbit-pill-action:focus-visible { outline:2px solid var(--fg-1); outline-offset:2px; }
.orbit-pill-action:active { background:var(--primary-pressed); }
@media (hover:hover) and (pointer:fine) { .orbit-pill-action:hover { background:var(--primary-hover); } }
@media (prefers-reduced-motion:reduce) { .orbit-pill-action { transition-duration:0.01ms; } }
`
const openAppScript = `window.addEventListener('load',function(){window.location.href=document.querySelector('a').href;},{once:true});`

export async function desktopAuthPage(destination: URL, locale: string, mode: 'light' | 'dark' | null, nonce: string | null = null) {
  const language = locale === 'pt-BR' ? 'pt-BR' : 'en'
  const t = createTranslator({ locale: language, messages: language === 'pt-BR' ? ptBR : en, namespace: 'auth.desktopCallback' })
  const failed = destination.searchParams.has('error')
  const title = t(failed ? 'failureTitle' : 'successTitle')
  const stream = await renderToReadableStream(
    <html lang={language} className={mode ?? 'dark'}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="referrer" content="no-referrer" />
        <meta name="theme-color" content={neutralColors[mode ?? 'dark'].bg} />
        {mode === null ? <script nonce={nonce ?? undefined} dangerouslySetInnerHTML={{ __html: buildThemeBootstrapScript(null) }} /> : null}
        <title>{`${title} | Orbit`}</title>
        <style>{styles}</style>
      </head>
      <body>
        <main>
          <div className="brand"><Lockup /></div>
          <section className="words">
            <h1>{splitTitle(title).map((line, at) => <Fragment key={line}>{at ? ' ' : null}<span>{line}</span></Fragment>)}</h1>
            <p>{t(failed ? 'failureBody' : 'successBody')}</p>
            <PillAnchor href={destination.toString()} leadingIcon={<ArrowUpRight size={20} />}>{t('openApp')}</PillAnchor>
          </section>
          <div className="desktop-auth-art"><div className="desktop-auth-orbit">
            <OrbitMascotDrawing size={128} state={failed ? 'parado' : 'feliz'} clipId="orbit-planet-desktop-auth" />
            {failed ? <svg className="desktop-auth-links" viewBox="0 0 200 100" fill="none" strokeWidth="13" aria-hidden="true"><rect x="14" y="28" width="86" height="44" rx="22" stroke="#f2b632" transform="rotate(20 57 50)" /><rect x="118" y="22" width="70" height="40" rx="20" stroke="#9b9ba3" transform="rotate(-32 153 42)" /></svg> : <svg className="desktop-auth-check" width="48" height="48" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="24" fill="var(--status-good-text, #3fae6a)" /><path d="M14 25l7 7 13-15" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></svg>}
          </div></div>
        </main>
        {nonce ? <script nonce={nonce}>{openAppScript}</script> : null}
      </body>
    </html>,
  )
  await stream.allReady
  return { body: stream, headers: {
    'Content-Type': 'text/html; charset=utf-8',
  } }
}
