# Identity, states and accent
Read this file before you make a visual change.

## Identity & anchor (locked)

Orbit is **open paper with one mascot and one orange**. Space and size set the order. There is no card, no border and no background behind a row.

Identity comes from three things and nothing else:

1. **Orbit, the mascot.** Orbit is the logo, the app icon and the face of the AI, and it lives on each screen.
2. **The orbit.** What a person does turns round Orbit: the day, the last 30 turns of a habit, the month.
3. **The sentence.** What a person chooses is a sentence, and each word that can change is a button.

### The mascot

**Orbit is one planet with two eyes, one ring and one orange moon.** It is a solid with one plain color and one darker tone: near-white on the dark paper and near-black on the light paper. The ring passes behind the planet at the top and in front of it at the bottom. The moon is `--primary`. Orbit has no mouth and is never sad.

`packages/scene` draws the live Orbit on web and on the phone. From 16 to 32, and in an export, Orbit is the small still face. **`design/brand/README.md` is authoritative for the assets.**

**There is one mark.** No screen draws a hollow ring mark or a separate AI sign.

### Sizes

The scene sets the size of the live Orbit. A phone gives it the upper part of the screen, and a long sentence or a long list makes it smaller. Orbit never covers a text. When there is no room, it stands on the create button. Export sizes stay 16, 48, 128 and 512.

### The wordmark and the lockup

**The wordmark** is Space Grotesk 600 in natural case, `-0.02em`, `--fg-1`, carrying `translate="no"`. The horizontal lockup is the small still face as a 28px mark, a 12px gap and a 22px wordmark. **The 28 measures the mark and the 12 separates ink from ink, never bounding boxes.** The viewBox of the lockup asset is its ink, so the consumer adds the clear space.

### Warmth

Warmth has three sources: Orbit, the orange and the objects. The objects stand for the habits of a person: the shoe, the clock, the medicine bottle, the plant, the glass, the book and the house. An object has no face, because Orbit is the only character. A habit with no object shows its emoji, and a habit with no emoji shows its first letter. A moment may add one object, such as the flag, the trophy or the gift.

## Orbit's states

Orbit shows one state at a time.

| State | Eyes | When |
|---|---|---|
| Parado | pills, with a blink | nothing else happens |
| Olhando | pills, turned to one point | a word is in change, a field has focus, an answer is under the pointer, or a line has something to say |
| Pensando | pills, raised | the AI works, or a local read takes more than 300ms |
| Feliz | two arcs | something was created or finished |
| Descansando | two closed lines | the AI is not there: offline, or at the message limit |

Priority when two apply: Descansando, Pensando, Feliz, Olhando, Parado.

- Orbit is never Descansando on a screen that still works without the AI.
- Orbit is never Feliz after a miss, on an error, on a destructive confirmation or on a price. After a miss Orbit is Parado.
- Orbit has no act in a destructive confirmation.
- A tap on Orbit opens the conversation, except inside a flow, a sheet or a confirmation.

**"Design" means UX and accessibility, not appearance.**

**Finish it or delete it. Nothing stays at 60%.**

**Wire names.** Old clients and the API read these names, and a person never sees them. They keep their spelling: `proactiveAstraEnabled`, `hasTriedAstra`, the route /api/profile/proactive-astra, `ASTRA_BLOCK_*`, the `setProactiveAstra` offline mutation, `IssuedAstraBlocks`, the `astra_*` flags, the `astra_proactive_item_*` events, `aggregate:astra_ai` and the `set_proactive_astra` MCP tool.

## The accent: warm orange `#C4530F`

**The accent is warm orange `#C4530F`, hue 45.** There is one accent.

**One fill treatment: a dark fill with white on it**, in both themes. On the orange paper the fill is white with the ink `#33150A`.

| token | role | floor |
|---|---|---|
| `--primary` | a fill and a shape: the next step, the check of the habit in front, the current day | white on it 4.5, and it on the paper 3.0 |
| `--primary-soft` | a large accent word (20 or more), a point, a line | 4.5 on the paper |
| `--primary-text` | a small accent text | 4.5 on the paper and on `--bg-elev` |
| `--fg-on-primary` | what stands on the fill | 4.5 on the fill |

**Where the accent goes.** On a calm screen, solid orange is only the next step. The accent in a text marks the second line of a title, the words that can change, and a late habit. A point marks the current place. A band and a moment use the full orange paper, because they wait for the person.

**Done never takes the accent.** A done habit, a full day and a finished track are neutral. The widget is the one exception: its streak number is orange.

A new accent measures each floor again. It never estimates one.

**One colour, one meaning, in both directions.** Treat two hues within 15 degrees as the same colour. A status hue inside that band of the accent must move or be retired. Equally, an interactive element rendered neutral is as misleading as a static element rendered in the accent.

**To fix a failing contrast ratio, move the OKLCH L channel only.** Chroma has a negligible effect on contrast, so hold C and H and the colour stays recognisably itself. Measure again after every change. Never assume that a fix landed.
