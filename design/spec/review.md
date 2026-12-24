# Design review
Read this file before you shape, build or review a surface of the app. The landing page has a different anchor: read `### The landing page` in `DESIGN.md`.

## Working model

1. **Context:** state the job of the screen in one sentence.
2. **Anchor:** it is already chosen. The anchor is **open paper, Orbit on the screen, a sentence for each choice and one orange that acts**. Do not pick it again.
3. **Focal element:** name the one element that wins this view, and how it wins. Demote everything else on purpose.
4. **Differentiator:** name the one act of Orbit on this screen. It shows what the screen is for, never a decoration.
5. **System:** use the tokens of `DESIGN.md`. Add no colour, font family, radius or spacing value.
6. **Implementation:** outline the structure, then build it. Then run the three tests below.

**When you review, slow the interface down.** Replay motion at 10% speed and walk every state: hover, focus, active, loading and empty. What feels wrong at 10% is subtly wrong at full speed.

### AI-slop test

`## Bans` in `DESIGN.md` applies first. Before you ship, also find and delete these signs:

- a card, a border or a background behind a row;
- connector lines or tree lines in a hierarchy;
- a hole in the middle of a phone, with the title at the top and the button at the bottom;
- a button that fills the width, or a word that names a place of the app;
- grey text on a coloured background, or a rounded-square icon tile above a heading;
- a title in the middle, or a title of three lines;
- the hero-metric template used as decoration;
- a fade-and-rise scroll reveal of a whole section, or any page-load choreography;
- an animation with no purpose from the closed list;
- a heading and the intro below it that say the same thing;
- **a subtitle that restates its heading, label, card or settings row;**
- an eyebrow that enumerates and does not label.

### Squint test

Blur the surface. The hierarchy and the section boundaries must still read, and nothing may jump out harshly. This test finds flatness and harsh lines, which the AI-slop test does not find.

### Scene-sentence test

Describe the rendered screen in one sentence as if narrating a film scene. If it reads like every other SaaS app, the design is generic. It must name the character of Orbit: open paper with air, one mascot that looks at the next press, words that are buttons, and one orange for the next step.

## Enforcement
Tests, the lint configs and the check scripts in `tools/` hold the mechanical rules. A `local/*` rule ships at `error`, never at `warn`.

### Reviewer judgment

A reviewer checks the other rules, and specifically: the 65ch measure, the 2x gap rhythm, concentric radii, optical alignment, one focal element per view, the 4-option ceiling, blur restraint, the frequency gate and the closed purpose list, the motion remediation order, the delight budget, the loading/empty/error triad, the full nine-state set, the listing thresholds, the overlay sizing and scroll-ownership rules, copy naming, "say it once", the supporting-copy ban, error content and placement, confirmation-dialog warrant, the list treatment, the shape of the plans, flow-shape parity, colour-as-only-signal, the 3:1 non-text floor, focus management in overlays, the contrast setting of the system, and all three shipping tests.
