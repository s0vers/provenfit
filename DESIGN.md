# Provenfit v2 design

The reference picture is [design/mockup-chat-first.html](design/mockup-chat-first.html), drawn at 1512 × 982. Open it
before building any screen. Its values are the starting tokens.

## The idea

The conversation is the product. The agent tells the user what it found and proved, the user answers in plain words,
and each answer changes what is known. Pages exist for the user who wants to see everything laid out, and they show the
same components the conversation does.

## Shell

Three zones on a tinted canvas with a 10px gutter:

| Zone        | Width | Holds                                                                            |
| ----------- | ----- | -------------------------------------------------------------------------------- |
| Rail        | 52px  | Logo, then Chat, Profile, Searches, Applications, Memory; Settings at the bottom |
| Main        | fills | The conversation by default. A page from the rail replaces it                    |
| Today panel | 392px | Kept rate, responses and spend; new matches by search; Needs you                 |

- The conversation is about whatever is selected in the Today panel, and its header names it. With nothing selected it
  is the general thread.
- The Today panel collapses, which leaves chat alone.
- The conversation reads in a 760px column with the composer aligned under it.
- On a narrow window the Today panel becomes a slide-over sheet. On a phone one zone shows at a time and the rail
  becomes a bottom bar.

## Colour

Colour carries meaning, and only two colours carry it.

| Token          | Value     | Means                                                               |
| -------------- | --------- | ------------------------------------------------------------------- |
| `--proof`      | `#0F4A3C` | Proven. Also the brand, the main action and the user's own messages |
| `--proof-wash` | `#DDEFE6` | Background of a proven tag                                          |
| `--open`       | `#F0B84A` | Open: no evidence yet, or waiting on the user                       |
| `--open-wash`  | `#FBEBCB` | Background of an open tag, with `#7A4A00` text                      |
| `--canvas`     | `#F1F0EC` | Behind the panes                                                    |
| `--pane`       | `#FFFFFF` | Panes and cards                                                     |
| `--ink`        | `#14211D` | Text                                                                |
| `--muted`      | `#5F6B66` | Secondary text                                                      |
| `--sunk`       | `#ECEBE6` | Secondary buttons and plain tags                                    |

Grey marks a missing requirement. Red is for destructive actions and errors only. Dark mode uses a charcoal canvas, not
black, and keeps the same two meanings.

## Signature components

- **Proof strip.** One segment per requirement: evergreen when proven, amber when open, grey when missing. It appears on
  every match card, in the conversation header and on written documents, beside the count ("5 of 5"). It replaces a
  bare score.
- **Evidence table.** One row per requirement: its tag, its name, and where the proof came from.
- **Agent message.** Plain text beside the round proof mark, with no bubble. Skill results sit inside it as cards, and
  the skills that make sense next appear as buttons under it.
- **User message.** A solid evergreen bubble, right-aligned.
- **Needs-you card.** A question or a proposed learning with its two answers as buttons. Answering never needs a form.
- **Composer.** A rounded field with a Skills button, an Add a job button and a round send button.

## Shape, depth and type

- Panes float on one raised shadow (an inset highlight, a hairline ring and a soft drop). Cards use a lighter one.
  Lines appear only as dividers inside a pane.
- Corners nest: 22px panes, 16px cards, 12px rail items. Buttons and tags are pills.
- Type is Instrument Sans at 14px, 15px in the conversation, 18px semibold for pane titles, 13px for secondary text.
  Numbers use tabular figures. Two weights in running text: 400 and 500.
- Motion is short and decelerating: about 150ms for presses, 200 to 250ms for panels. List rows stay still on hover.
  Every animation respects reduced motion.

## Words

"Proven", "open" and "missing" for requirements. "Needs you" for anything waiting on the user. No taglines, helper text
or secondary labels: if a screen needs them to make sense, fix the layout.

## Logo

The logo is the two-piece check from v1, in its own green (`#307c1b`, and `#a6e146` on dark). It is the brand and is
not a status, so it stays out of the two-colour rule and is never redrawn or recoloured. The round check beside an
agent message is a separate mark and is not the logo.

## Where the look comes from

The pane structure, raised shadow, nested corners and compact density follow `adventist-inbox-webapp`. The colours,
proof strip, agent message and wording are Provenfit's own. Do not borrow palettes from other projects.
