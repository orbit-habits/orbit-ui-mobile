# Identity, states and accent
Read this file before you make a visual change.

## Identity & anchor (locked)

Orbit is a **spacious, near-black habit tracker with exactly one accent**. Space buys hierarchy first, then size, weight and contrast. A surface step or a hairline is the last resort.

Identity comes from two things and nothing else:

1. **Orbit, the mascot.** Orbit is the logo, the app icon and the face of the AI.
2. **Progress rings and rounded-square habit checks.**

### The mascot

**Orbit is a filled planet with two vertical pill eyes, one orbital ring and one moon.** The planet and the ring are `--fg-1`. The eyes are `--bg`. The ring passes behind the planet at the top and in front of it at the bottom. Where the ring crosses in front of the planet, it has an outline in the colour of the surface behind the mascot. That outline is clipped to the planet disc, so the ring ends stay clean. The app draws it as a cut-out of the planet, not as a paint, so it always shows the real surface behind the mascot. No call site passes a surface colour. The moon has no outline. A filled planet is deliberately not the ProgressRing shape, so the logo cannot read as a completion percentage. **The moon carries `--primary`, and that is the only non-state use of the accent in the app.** Mood shows through the eyes only. Orbit has no mouth and no eyebrows. Orbit never shows a sad, angry or disappointed face.

**`design/brand/README.md` is authoritative for the assets.** This section describes how Orbit is used, not how the files are built.

**There is one mark.** No surface draws a hollow ring mark or a separate AI glyph.

### Sizes

**The sizes of the app are enumerated.** The size is the drawn width. The height follows the box of the drawing.

- The live mascot renders at 48, 96 and 128. It never renders below 40, because each eye needs at least 2px.
- 48 is a flow step, the Orbit line on a destination root and a shell notice.
- Progresso is the one destination root that draws the Orbit of its line at 96, or 128 at 1024 and above, centred above the line.
- 96 is an empty state and a full-surface error in the compact shell. 128 is the same surfaces at 1024 and above, and the result dialog at every width.
- 96 is also the Orbit of the prompt sheet at every width. A short window draws it at 48. When extra content shares the sheet on a short phone, that 48 sits in the header row.
- From 16 to 24 the mark is the small static face. Export sizes stay 16, 48, 128 and 512.
- On the landing page only, Orbit is large and takes its size from its scene. The small static face stays in the lockup and in the phone screens.

**One drawing per tier.** `OrbitMascot` draws the live rig at 48, 96 and 128, and the small face at 16, 20 and 24, on web and Android. One geometry module in `packages/shared` owns the paths. The small face moves only as the read motion of an Orbit read that its control started (`orbitSmallFaceFrame`). Consumers centre the drawing in their row, chip, button or header, without local offsets. The completed-day state of Hoje shows Orbit in Feliz at the empty-state size. The Orbit line on Hoje, for the AI summary and for the proactive line, draws the live rig at 48. The streak notice shows Orbit at 48 in Feliz, still, because the figure owns the motion there.

### The wordmark and the lockup

**The wordmark** is Space Grotesk 600 in natural case, `-0.02em`, `--fg-1`, carrying `translate="no"`. The horizontal lockup is the small static face as a 28px mark, a 12px gap and a 22px wordmark. **The 28 measures the mark and the 12 separates ink from ink, never bounding boxes.** The viewBox of the lockup asset is its ink, so the consumer adds the clear space.

### Warmth

**In the app, warmth has exactly one source: Orbit.** There is no warm palette, no texture and no illustration set. Orbit is one character in five states. It has no props, no costumes, no scenes and no second character. If a surface feels cold, the answer is space, type and Orbit's line.

**On the landing page only, warmth has three sources: Orbit, the orange and six objects.** The objects are the shoe, the clock, the medicine bottle, the plant, the glass and the book. They stand for the habits of the person. Orbit acts with them in one scene for each section. Orbit still has no costume, and no object has a face, so there is no second character. `DESIGN.md` (`### The landing page`) holds the rules of the page.

## Orbit's states

Orbit shows one state at a time. The state is exposed as `data-orbit-state`.

| State | Eyes | Fires when | Ends when |
|---|---|---|---|
| Parado | pills, with a blink | default | another state fires |
| Olhando | pills, moved toward a control | a field has focus, the person types, or a pointer or keyboard focus is on an option | blur, or pointer exit |
| Pensando | pills, raised | a model call runs, or a local read runs for more than 300ms | the answer arrives or fails |
| Feliz | two upward arcs | something was created or finished: the result dialog, the four celebration triggers, the prompt sheet of a milestone, the completed day | the surface closes |
| Descansando | two closed lines | the AI is unavailable on an AI surface: offline, or at the message limit | the AI returns |

Priority when two apply: Descansando, Pensando, Feliz, Olhando, Parado.
Orbit is never Descansando on a surface that still works without the AI. Orbit is never Feliz after a miss, on an error, on a destructive confirmation or on a paywall. After a miss Orbit is Parado.
Orbit does not appear inside a destructive confirmation or a step-up.
The eyes widen through the ring turn. That is not a state.

**"Design" means UX and accessibility, not appearance.** Do not read the design system as a skin.

**Finish it or delete it. Nothing stays at 60%.**

**Wire names.** Old clients and the API read these names, and a person never sees them. They keep their spelling: `proactiveAstraEnabled`, `hasTriedAstra`, the route /api/profile/proactive-astra, `ASTRA_BLOCK_*`, the `setProactiveAstra` offline mutation, `IssuedAstraBlocks`, the `astra_*` flags, the `astra_proactive_item_*` events, `aggregate:astra_ai`, the `set_proactive_astra` MCP tool, and the design files `design/canvas/Orbit Astra Conversation.dc.html` and `design/canvas/Orbit Astra Ideas.md`.

## The accent: warm orange `#C4530F`

**The accent is warm orange `#C4530F`, hue 45.** There is one accent and no shortlist. Rose and emerald are excluded, and emerald would bind the brand to a success verdict, not to a state.

**One fill treatment: a dark fill with white on it**, in both modes. `--fg-on-primary` is always `#FFFFFF`, and it clears 4.5 on `--primary`.

**Four roles of the tokens, each with its floor:**

| token | role | floor |
|---|---|---|
| `--primary` | **fill and graphic only, and only for what is NEXT**: CTA background, FAB, progress toward an unfinished goal, level bar, active tab, active nav | `--fg-on-primary` on it >= 4.5 **and** it on canvas >= 3.0 |
| `--primary-soft` | **accent text only**: an accent-coloured word, link, or numeral on the canvas | it on canvas >= 4.5 |
| `--primary-text` | **rationed accent text on raised surfaces** | it on every reachable raised surface >= 4.5 |
| `--fg-on-primary` | whatever sits on the fill | 4.5 on the fill |

- **`--primary` is never small text on the canvas.** Use `--primary-soft` for an accent word.
- **A selected state may carry the accent on its glyph and label**, because selection is a live position rather than a finished one. **Completion is not selection**: a done row never takes the accent.
- A future accent change measures all four floors again. It never estimates them.

**Accent rationing.** This limit holds in the app. The landing page follows `DESIGN.md` (`### The landing page`). The accent takes exactly **four roles**, and nothing outside them. The list states roles, not components, because a component list reads as complete and then contradicts the primitives table.

| role | where it lands |
|---|---|
| **The next action** | the primary CTA, the FAB, an empty state's one filled action |
| **Current position** | the active tab, active nav, a selected card or option including its tint and ring, a focused field's ring |
| **Progress toward something unfinished** | a progress bar or ring that has not completed |
| **Identity** | Orbit's moon, and only there |

**It never marks completion.** A progress ring at 100% goes neutral and a done row is neutral. A streak total is normally a record rather than a next action. The Android home-screen widget is the explicit exception: its one rationed accent use is the streak figure, and `--primary-text` keeps that numeral legible on the raised card. The accent is **never** decorative on a card, a row, a border, a heading, a static badge or chip, or an icon that is not communicating state. **Fill exactly one action per view.** Put the colour on the background, not the label: a filled button reads as primary, and accent-coloured text on a neutral button reads as a link.

**One colour, one meaning, in both directions.** Treat two hues within 15 degrees as the same colour. A status hue inside that band of the accent must move or be retired. Equally, an interactive element rendered neutral is as misleading as a static element rendered in the accent.

**To fix a failing contrast ratio, move the OKLCH L channel only.** Chroma has a negligible effect on contrast, so hold C and H and the colour stays recognisably itself. Measure again after every change. Never assume that a fix landed.
