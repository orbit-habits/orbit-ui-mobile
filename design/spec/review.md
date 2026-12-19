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

Describe the rendered screen in one sentence, as if you narrate a film scene. If it reads like every other SaaS app, the design is generic. The sentence must name the character of Orbit:

- a near-black canvas with real air around everything;
- quiet tonal panels;
- one rationed accent for what is next, never for what is finished;
- the orbital ring language that carries the identity.

If only a description of decoration makes the sentence specific, the design has failed.

## Enforcement

The lint configs and the check scripts in `tools/` hold the mechanical rules. A `local/*` rule ships at `error` over the changed files, with no suppression baseline and no `warn` tier. A review holds every other rule.

### Reviewer judgment

Judge these for each diff:

- **Layout:** the 65ch measure, the 2x gap rhythm, concentric radii, optical alignment, "a card is not a layout primitive", one focal element for each view, the 4-option ceiling and blur restraint.
- **Motion:** the frequency gate and the closed purpose list, the motion remediation order and the delight budget.
- **States:** the loading, empty and error triad, the full nine-state set and the listing thresholds.
- **Overlays:** the sizing and scroll-ownership rules, confirmation-dialog warrant and focus management.
- **Copy:** copy naming, "say it once", the supporting-copy ban, error content and placement, and eyebrow rationing.
- **Surfaces:** the habit-list treatment, the paywall shape and flow-shape parity.
- **Access:** colour as the only signal, the 3:1 floor for non-text, and reduced transparency and reduced contrast.
- **All three tests above.**
