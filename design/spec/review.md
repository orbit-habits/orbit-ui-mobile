# Design review
Read this file before you shape, build or review a surface of the app. The landing page has a different anchor: read `### The landing page` in `DESIGN.md`.

## Working model

1. **Context:** state the job of the screen in one sentence.
2. **Anchor:** it is already chosen. The anchor is **spacious, near-black, one rationed accent, warmth in the mark**. Do not pick it again.
3. **Focal element:** name the one element that wins this view, and how it wins. Demote everything else on purpose.
4. **Differentiator:** name the one memorable move for this screen. It comes from the identity carriers, never from added decoration.
5. **System:** use the tokens of `DESIGN.md`. Add no colour, font family, radius or spacing value.
6. **Implementation:** outline the structure, then build it. Then run the three tests below.

**When you review, slow the interface down.** Replay motion at 10% speed and walk every state: hover, focus, active, loading and empty. What feels wrong at 10% is subtly wrong at full speed.

### AI-slop test

`## Bans` in `DESIGN.md` applies first. Before you ship, also find and delete these signs:

- cards in cards, and cards where space would group the content;
- connector lines or tree lines in a hierarchy;
- grey text on a coloured background, or a rounded-square icon tile above a heading;
- an oversized centred H1 outside a hero context (the step question of a one-question flow is a hero context);
- the hero-metric template used as decoration;
- a fade-and-rise scroll reveal of a whole section, or any page-load choreography;
- an animation with no purpose from the closed list;
- a heading and the intro below it that say the same thing;
- **a subtitle that restates its heading, label, card or settings row;**
- an eyebrow that enumerates and does not label.

### Squint test

Blur the surface. The hierarchy and the section boundaries must still read, and nothing may jump out harshly. This test finds flatness and harsh lines, which the AI-slop test does not find.

### Scene-sentence test

Describe the rendered screen in one sentence as if narrating a film scene. If it reads like every other SaaS app, the design is generic. It must name Orbit's character: a near-black canvas with real air around everything, quiet tonal panels, one rationed accent reserved for what is next and never for what is finished, and the orbital ring language carrying the identity. If the only way to make the sentence specific is by describing decoration, the design has failed.

## Enforcement
Tests, the lint configs and the check scripts in `tools/` hold the mechanical rules. A `local/*` rule ships at `error`, never at `warn`.

### Reviewer judgment

A reviewer checks the other rules, and specifically: the 65ch measure, the 2x gap rhythm, concentric radii, optical alignment, "a card is not a layout primitive", one focal element per view, the 4-option ceiling, blur restraint, the frequency gate and the closed purpose list, the motion remediation order, the delight budget, the loading/empty/error triad, the full nine-state set, the listing thresholds, the overlay sizing and scroll-ownership rules, copy naming, "say it once", the supporting-copy ban, error content and placement, confirmation-dialog warrant, eyebrow rationing, the habit-list treatment, the paywall shape, flow-shape parity, colour-as-only-signal, the 3:1 non-text floor, focus management in overlays, reduced-transparency and reduced-contrast handling, and all three shipping tests.
