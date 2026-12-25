# Writing figures

Figures live in `db/figures/`, one JSON file each. Every `*.json` file in that
folder is loaded, checked and seeded by `npm run db:reset`. Adding, editing or
removing a figure means adding, editing or removing its file. There's no code
to change.

You describe the steps the way a dancer would: who moves, which way, how far,
on which count. The helper (`defineFigure` in `src/libs/dance/authoring.mts`)
works out the rest: which foot, weight, floor directions, timing and the end
pose. It then checks the result.

To add a figure:

1. Create `db/figures/<name>.json`. Copying an existing file is the quickest
   start.
2. Run `npm run db:reset` (with the API stopped), then reload the app.

## Editor help

Each figure file starts with:

```json
"$schema": "../figure.schema.json",
```

That line points your editor at `db/figure.schema.json`, which describes the
format. VS Code then autocompletes field names and directions as you type,
shows a short description when you hover over a field, and underlines
mistakes such as `"beats"` instead of `"beat"` or `"forwards"` instead of
`"forward"`. Keep the line when you copy a file. The app and the seed ignore
it.

The schema checks the file's shape only. Whether the steps make sense as
dancing (weight, timing, `expectEnd`) is checked when you run the reset.

If anything is wrong in any figure file, the reset stops before touching the
database and lists every problem, each with its file name and where in the
file it is. `npm test` runs the same checks.

To try out figures without changing `db/figures/`, put them in another folder
and run `FIGURES_DIR=path/to/folder npm run db:reset`.

## A complete example

```json
{
  "$schema": "../figure.schema.json",
  "name": "LF Closed Change",
  "style": "waltz",
  "time": "3/4",
  "notes": "Forward on the left foot, side on the right, close.",
  "steps": [
    { "both": "forward", "by": 0.5, "foot": "L", "beat": 1 },
    { "both": { "forward": 0.5, "right": 0.2 }, "beat": 2, "label": "side" },
    { "both": "close", "beat": 3 }
  ],
  "expectBeats": 3,
  "expectEnd": {
    "stance": "closed",
    "moved": { "forward": 0.5, "right": 0.2 },
    "leadStandingOn": "L"
  }
}
```

## The figure

| Field         | Meaning                                                                                                                                                                                                                                            |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`        | Shown in the library. Must be unique across the figure files.                                                                                                                                                                                      |
| `style`       | Free-form tag that groups the library: `"tango"`, `"waltz"`, `"cha-cha"`, …                                                                                                                                                                        |
| `syllabus`    | Optional: which technique books' version of the dance this is, such as `["ISTD"]`, `["舞"]`, or `["ISTD", "舞"]` where they agree. Groups the library within the style ("Tango (ISTD)"); nothing else reads it.                                    |
| `time`        | Time signature: `"3/4"` or `"4/4"`.                                                                                                                                                                                                                |
| `start`       | Starting stance: `"closed"` (the default), `"crossed promenade"`, `"promenade apart"`, `"tango promenade"`, `"narrow tango promenade"`, `"contra check"`, `"spin turn finish"`, `"wing finish"`, `"walking stride"` or `"cruzada"`. See "Stances". |
| `slow`        | Beats in an S when using `length`. Default 2 (so a Q is 1). Use `1` for tango-style counting.                                                                                                                                                      |
| `steps`       | The steps, in time order.                                                                                                                                                                                                                          |
| `expectEnd`   | Optional, but recommended: where the figure should finish. See below.                                                                                                                                                                              |
| `expectBeats` | Optional, but recommended: how many beats the figure lasts. See below.                                                                                                                                                                             |
| `skipChecks`  | Only for figures known to be wrong: checks to leave out until they're fixed. See "What gets checked".                                                                                                                                              |
| `notes`       | Optional, a few sentences for whoever edits the file next: source, what the owner confirmed, provisional choices, open questions. Not shown in the app. Change history goes in the PR, not here (see the root `AGENTS.md`).                        |

Closed stance: the lead stands at the origin facing line of dance, feet 20 cm
apart; the follow faces him 40 cm away.

## Steps

Each entry in `steps` is one moment. Write either:

- `"both": <action>`: the lead does it and the follow mirrors it, or
- `"lead": …` and/or `"follow": …`: each partner separately (for ochos,
  crosses, and anything else where they don't mirror).

**Mirroring** means the follow uses the other foot and travels the same way
across the floor, with the same distance, timing and turn. Facing each other,
the lead's forward is her back, his side left is her side right, and his
diagonal forward right is her diagonal back left.

On a step that turns, the partners keep their places in the hold, so the
couple turns together round a **turning centre**, and their steps differ:
whoever is on the outside of the turn travels further. The step you write is
the centre's step. Choose the centre with `"turnCentre"` on the row:

- `"lead"`: he takes the step as written, and she travels round him;
- `"follow"`: she takes the mirror of it (his 0.4 forward is her 0.4 back), and
  he travels round her;
- `"between"`: the point halfway between their moving feet takes it, and both
  travel round it, as in a pivot.

Left out, the centre is whoever the step sends backward, since the partner
going back is on the inside of an ordinary turn: the lead when he steps back,
the follow when he steps forward, and the point between them for a step
straight to the side. So on a forward turning step, write the follow's step
as the lead would describe it, and he swings round her:

```json
{
  "both": { "forward": 0.4, "right": 0.5 },
  "turn": { "right": "1/4" },
  "beat": 2
}
```

is Box Turn (forward half)'s count 2: she goes 0.4 back and 0.5 to her left,
and he lands 0.9 forward and 0.2 right of where his foot was.
`"turnCentre"` only goes with `both` and a `turn`.

Put a `both` turn on a travelling step, or on the close straight after one.
On a close, the bodies keep turning through it, as a chart's "1/8 between 2 and
3": the feet were already placed for the whole turn by the step before, so they
land exactly where they would with all the turn on that step, while each body
turns on its own count. For example, the book's box turn turns the bodies an
eighth on the side step and an eighth on the close:

```json
{ "both": { "forward": 0.4, "right": 0.5 }, "turn": { "right": "1/8" }, "pointing": { "follow": { "right": "1/8" } }, "beat": 2 },
{ "both": "close", "turn": { "right": "1/8" }, "beat": 3 }
```

A turn can also start earlier, spread over several mirrored steps (a chart's
"commence to turn" on count 1): the couple still ends exactly in hold. Starting
the turn on count 1 is what keeps the partner on the outside of a turn from
lunging round on count 2; see the backward halves of the box turns.

A turn on a `both` close needs a mirrored travelling step before it.

A turn on a `both` step on the spot turns the couple as one. The feet stay where
they are and the turn is made above them, in the knees and hips. In a pivot each
dancer turns on the ball of the pivot foot. In a weight change in place (a rock
with turn, such as the Rock Turn's "weight fwd to RF" with 1/8 to the right),
the step is a twist: the feet also keep pointing where they were. Each body
turns round the couple's centre (the point between the step's two feet, his foot
and her other one, or the row's `"turnCentre"`), off its feet, so the partners
end the step in hold. After a twist, on the next step the foot rocked onto turns
to the body's facing as the weight leaves it, and the other foot turns as it
travels. The next mirrored travelling step places the feet for the couple's new
facing:

```json
{ "both": "in place", "turn": { "right": "1/8" }, "length": "Q" }
```

A partner can be written as just an action (`"lead": "forward"`, using the
options on the row), or as an object with its own options:

```json
{ "follow": { "go": "pivot", "turn": { "left": "1/8" } }, "length": "Q" }
```

### Actions

| Action                                               | Meaning                                                                                               |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `"forward"`, `"back"`, `"side left"`, `"side right"` | Travel that way, relative to the dancer's own facing. Needs `by`.                                     |
| `"diagonal forward left"` and the other diagonals    | The same, at 45°.                                                                                     |
| a number, such as `10` or `-10`                      | Degrees clockwise from forward, for angles in between. Needs `by`.                                    |
| `{ "forward": 0.9, "right": 0.2 }`                   | Travel this far forward and right, in metres. No `by`. See below.                                     |
| `"close"`                                            | Bring the free foot beside the standing foot (stance width apart, or `by` apart), then change weight. |
| `"in place"`                                         | Change weight onto the free foot without moving it (a recover).                                       |
| `"pivot"`                                            | Turn on the standing foot without moving it. Needs `turn`.                                            |

The four diagonals are `"diagonal forward left"`, `"diagonal forward right"`,
`"diagonal back left"` and `"diagonal back right"`. Directions are measured
from the way the dancer faces **before** the step's turn.

On a **close**, the playback brings the foot in over the first two thirds of
the step and changes weight in the last third, the way a close is danced. Every
other step moves the weight evenly across the step. For a close that doesn't
change weight at all (a tango collect, say), add `"weight": false`.

An **offset** says where the moving foot goes: so many metres forward and so
many to the right of where it is now, with negative numbers for back and left.
Either part can be left out. It's the same step as a number of degrees with
`by`, but reads as the move you have in mind and avoids long decimals:

```json
{ "both": { "forward": 0.9, "right": 0.2 }, "beat": 2 }
```

is the same as `"both": 12.5288…, "by": 0.9220…`. Like the other directions, it's
measured from the facing before the step's turn. With `both`, the follow
mirrors it (his 0.9 forward is her 0.9 back). A partner can be written as an
offset directly (`"lead": { "right": -0.2 }`) or as `"go"` inside a partner
object with its own options. The default label describes the offset, such as
"0.9 forward, 0.2 right".

### Options

Write these on the row, where they apply to `both` and to a partner written as
just an action, or inside a partner object.

| Option                 | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `"by"`                 | Distance in metres.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `"turn"`               | `{ "right": "1/8" }` (clockwise, natural) or `{ "left": "3/8" }` (anticlockwise, reverse). A plain number such as `0.125` also works.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `"pointing"`           | How much further round than the body the moving foot points when it lands, written like `turn` and measured from the body's facing after the step's turn. A chart's "3/8 between 1 and 2, body turns less" is `"turn": { "right": "1/4" }` (the body) with `"pointing": { "right": "1/8" }` (the foot the rest of the way). On a row it can be one each: `{ "follow": { "right": "1/8" } }`. Default: the way the body faces. See "Foot direction" below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `"swivel"`             | `"ball"`, `"heel"` or `"middle"`: where a foot turning on the floor pivots during the step, so the middle of the foot moves round that point (`"middle"`: a flat turn, the foot stays put). See "Foot direction" below. Default: the ball.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `"standingSwivel"`     | `"ball"`, `"heel"` or `"middle"`: where the standing foot pivots as it swivels with the body during this step, where that differs from `"swivel"` (the heel of the LF in a twist turn on the ball of the RF). Default: `"swivel"`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `"bodyArc"`            | How the body travels on a step that turns and takes weight. Default: while the partner turns the same way, round an arc turning with the step, by up to an eighth of a turn; otherwise straight. `true`: the arc takes the step's whole `turn`. `false`: straight. See "Body path" below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `"steadyBody": false`  | The weight moves across at an even rate however the foot travels, so the body swings out with a curved `path`. See "Body path" below. Default: the weight waits while the foot curves out, keeping the body near the straight line.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `"earlySetOff": false` | The foot waits for this step's own count to set off. See "Timing" below. Default: a foot released by the step before sets off during that step's last quarter.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `"smooth": true`       | Not staccato: in tango the step moves evenly through its whole count. See "Timing" below. Default: tango steps act over the first part of the count and hold.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `"pointed": true`      | On a step that takes no weight: the foot ends in a full pointed extension, the toe on the floor and the heel well up, and stays pointed until its next step, which lowers it as the weight comes back (an Oversway's extended leg). Default: the foot rests flat.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `"settle": true`       | On an `"in place"` step that takes weight and doesn't turn: the foot may ease a few centimetres as the weight comes onto it, so a swivel still to come carries it onto its spot. For a foot standing since the figure began. See "Foot direction" below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `"chest"`              | How far the chest, shoulders and hold are turned from the hips at the end of the step, written like `turn`, at most a quarter either way. Only inside a partner object. See "Upper body" below. Default: square to the hips.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `"foot"`               | `"L"` or `"R"`. Usually left out; see below. With `both`, it's the lead's foot.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `"rise"`               | Rise at the end of the step, in metres (e.g. `0.05`). Default 0.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `"riseTiming"`         | `"late"`: the rise holds and changes at the end of the step, for a chart's "commence to rise at end of 1" or "lower at end of 3". Default `"even"`: it changes steadily across the step ("continue to rise on 2").                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `"bodyOffset"`         | Optional pelvis displacement in metres, e.g. `{ "forward": 0.05, "right": 0.03 }`, measured in each dancer's facing after the turn. Independent of foot mirroring, including on `both` rows. Interpolates linearly from the previous displacement; omission returns to zero. Feet and support weights are unchanged. Closed Promenade uses it to keep the hips close while the feet pass beneath them.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `"footwork"`           | The chart's footwork: letters for the parts of the foot that meet the floor, in order, H heel, T toe, B ball, F flat (`"HT"`, `"T"`, `"TH"`, `"BF"`). The first letter decides how the foot lands: heel first (toes up), toe or ball first (heel up), or flat. On a row it can be one each: `{ "lead": "HT", "follow": "TH" }`. Default: none, the foot travels flat.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `"weight"`             | `false` for no transfer, `true` (default) for full transfer, or a number from 0 to 1 for the end share.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `"duration": 0.5`      | Explicit length in beats with beat timing; see Timing below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `"air": true`          | An airborne action (boleo, gancho): the free leg goes out and back, carrying no weight.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `"pathSetOff"`         | Optional departure angle in degrees clockwise from this dancer's facing before the step. Requires `path`; overrides its preset departure while preserving the landing point. For example, Closed Promenade's third step uses -55 for the lead and 65 for the follow so the outer feet pass close round the standing feet.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `"cross": true`        | The step crosses the feet on purpose (a whisk's cross behind). Without it, a step may not put the left foot to the right of the right foot. See "What gets checked".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `"path"`               | The foot curves instead of going straight, and lands where the step says. `"around the front"`: it sets off the way the dancer faces (before the step's turn), for a foot that swings round in front of the body on a turning step. `"around the back"`: it sets off diagonally back towards the side it lands on, so it passes behind the standing foot; use it to uncross feet that crossed with this foot behind (the Open Natural Turn's count 2). The curve may turn at most 120° from the way it sets off. `"around the standing foot"`: on a turning step, the foot circles the standing foot the way the body turns, however far, so it keeps its side of the body through a big turn; it needs a `turn` and takes no `pathSetOff`. `"around the partner"`: on a turning step in hold, the foot goes round the arc the couple turns along, its direction turning with the step's whole `turn`, as a dancer walking round the partner does; the body goes round with it (`"bodyArc"` defaults to `true`); it needs a `turn` and takes no `pathSetOff` (see "Body path"). `"around the standing foot, then the partner"`: as `"around the partner"`, for a foot that starts on the wrong side of the standing foot (crossed behind it, say); it draws in to pass just clear of the standing foot's heel, goes round the ball the standing foot turns on the way the body turns, then curves round the partner to its landing spot, taking the shortest such route that keeps that far from the standing foot (see "Body path"). `"auto"`: straight if that keeps the foot clear of the standing feet, otherwise the gentlest curve that does (see "How a foot travels"); takes no `pathSetOff`. |
| `"hold"`               | The hold to check after this row instead of closed hold or promenade (see "What gets checked"); only that row is affected. `"opposed promenade"`: opposite-facing and side by side. `"closed, follow turned 1/8 right"`: closed hold with her facing 1/8 right of square, as the book charts the Natural Twist Turn's steps 3 and 4. `"pivot"`: closed hold with the partners half as far apart front to back, for a pivot, where the forward partner steps in between the other's feet. `"closed, mid"` and `"closed, near"`: closed hold with her three quarters or half as far in front, where she comes in close as she crosses in front of him. `"outside partner, left"`: facing him outside partner on his left, where `"wing finish"` puts her (the row that ends a Wing). `"transition"`: a moment between two holds within one beat, checked as lying between them.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `"label"`              | Text shown for the step. One string, or `{ "lead": …, "follow": … }`. Default: generated.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

### How a foot travels

A step written as a direction or an offset lands where it says, but the foot
doesn't slide there in a straight line. If it passes the standing foot on the
way (a walk forward or back, or a diagonal that goes past it), it curves in to
pass close beside it, about 10 cm centre to centre, as feet brush past each
other. It keeps a centimetre between the feet's outlines, so feet pointing
different ways pass a little wider. It comes in only as far as the partner's
feet allow, keeping a centimetre between its outline and theirs too, so a
lead's right foot walking between the follow's feet stays nearly straight. Side steps and
closes go straight. Use `"path"` for a foot that should go round the front or
the back instead, or `"around the standing foot"` when the dancer turns so far
on the step that the foot has to come round to the other side of the standing
foot on the floor (a straight or front/back route would cross the feet or clip
the standing foot). For example, a side step on the lead's left turning 150°
to the left:

```json
{
  "beat": 2,
  "lead": {
    "go": { "forward": -0.2, "right": 0.55 },
    "foot": "L",
    "turn": { "left": "150/360" },
    "path": "around the standing foot"
  }
}
```

The foot goes round a circle through where it sets off and where it lands,
centred as near the standing foot as such a circle can be (exactly on it
when both spots are the same distance from it). It stays at least about
12 cm from the standing foot's centre; a step that would pass closer is
refused.

Or let the step find its own route with `"path": "auto"`. The foot goes
straight if its outline stays half a centimetre clear of every standing foot: the
dancer's other foot and the partner's feet that aren't moving at the time.
Otherwise it takes the gentlest single curve to the same spot that does, bowing
out at most 12 cm from the straight line and at most 15% longer than it. If no
such curve clears, the figure is refused with how close the best one came:
usually the landing spot needs moving. Feet that are moving at the same time
aren't avoided; the ordinary checks cover them. For example, the lead's left
foot going back across behind his right in CBMP:

```json
{
  "beat": 3,
  "lead": {
    "go": { "forward": -0.35, "right": 0.45 },
    "cross": true,
    "path": "auto"
  }
}
```

On a row, `path` and `pathSetOff` can name partners separately, for example
`"path": { "lead": "around the back" }` and
`"pathSetOff": { "lead": -144 }`. An omitted partner keeps the ordinary route.
The angles use each dancer's facing before the step. This lets the lead in
Back Corté pass round the standing foot without changing the follow's route
or either landing point. A partner written as an object with `go` still uses
only its own options. These authoring options compile to existing movements;
there is no new database or snapshot field.

### Foot direction

`turn` turns the body; a foot points the way the body faces unless the step
says `pointing`. Ballroom charts give each partner's **amount of turn** for
the feet, and add "body turns less" where the body lags behind, so write the
body's turn as `turn` and the rest as `pointing`. The bodies stay in hold:
on a mirrored turning step both partners' bodies turn the same, while the
partner on the inside of the turn usually points the foot further round.

The other foot follows the body. While the body turns towards the way it
points it stays put (the body catches up, a chart's "body completes the
turn"); once the body faces the way it points, or turns away from it, it
swivels with the body.

A foot turning on the floor turns about its ball: the ball stays still and the
middle of the foot moves round it (the ball is about 6 cm in front of the
middle). It applies to the step's own foot when the step turns it on the spot
(`"in place"` or `"pivot"`, including a `both` pivot, but not a `both` weight
change, whose feet don't turn), and to the standing foot as it swivels with the
body during the step, until that foot moves off on a step of its own. A step
can say `"swivel": "heel"` (9 cm behind the middle) or `"middle"`, a flat turn
that keeps the foot where it is. Where the standing foot turns on a different
point from the step's own foot, `"standingSwivel"` names it: the book's twist
turn, on the ball of the RF and the heel of the LF, is `"swivel": "ball",
"standingSwivel": "heel"` on the step onto the RF.

Feet are still written where they come to rest: where the foot is when it next
moves off, or at the end of the figure. A foot is put down short of that place
by the swivels still to come, which carry it there. A foot standing from the
start of the figure can't be put down short, so its swivels move it off the
stance's spot. If an `"in place"` weight change onto it comes before the
swivel, `"settle": true` on that step lets the foot ease a few centimetres as
the weight comes onto it, so the swivel carries it onto its spot; otherwise a
figure that must end with it there turns it flat. While a foot
turns, the weight on it is over the ball or heel, so the body stays still over
it; the weight moves there gradually from when the step that puts the foot down
begins, and back to the middle of the foot by the time it moves off or the
figure ends. A heel turn, the standing foot turning on its heel as the other
closes:

```json
{
  "lead": { "go": "close", "turn": { "right": "3/8" }, "swivel": "heel" },
  "beat": 2
}
```

### Body path

The body is where the weighted feet put it at the start and end of each
step. On a turning step that takes weight, while the partner turns the same
way, the couple rotates about a shared centre, so in between the body goes
round an arc whose direction turns with the step, by up to an eighth of a
turn (a bigger turn's remainder is a pivot over the foot). Where the
partners turn opposite ways, opening into promenade say, or only one turns,
it goes straight. `"bodyArc": true` gives the arc the step's whole `turn`,
for a dancer walking round the partner (the follow round the lead in a
twist turn), and `"bodyArc": false` keeps the body straight. Either needs a
step that turns and takes weight. `"path": "around the partner"` sends the
foot round the same arc and makes `"bodyArc": true` the default, for a long
step round the partner (the lead's step 3 in the Natural Promenade Turn).
`"around the standing foot, then the partner"` does the same for a foot that
has to come round the back of the standing foot first: the foot draws in,
passes just clear of the standing foot's heel and then curves round the
partner,
with the body going round with the step:

```json
{
  "follow": {
    "go": { "forward": 0.5, "right": 0.3 },
    "turn": { "right": "3/8" },
    "bodyArc": true
  },
  "beat": 4
}
```

While a foot curves round the standing foot on a step taking weight (a
`path`), or passes close by it, the weight waits: it moves onto the foot
only as fast as keeps the body near where a straight step would put it,
since a real foot carries little weight until it lands. The body stays the
weighted average of the feet, and the weight still ends where the step puts
it. `"steadyBody": false` moves the weight across at an even rate instead,
so the body swings out with the foot by its share of the weight; it needs a
step that takes weight:

```json
{
  "follow": {
    "go": { "forward": 0.5, "right": 0.3 },
    "turn": { "right": "3/8" },
    "path": "around the standing foot",
    "steadyBody": false
  },
  "beat": 4
}
```

### Upper body

A dancer's facing (`turn`) is the way the hips and feet face. `"chest"` turns
the chest, shoulders and hold from the hips, for a dancer whose hips and feet
travel one way while the upper body stays with the partner: the follow
walking forward round the lead in a twist turn with her chest towards him.
It's written like `turn`, at most a quarter either way, and gives the turn at
the end of the step; it changes steadily over the step, and over the next
step that leaves it out the chest comes back square to the hips. It can go on
any step with the foot on the floor, with or without weight (the upper body
shapes into a promenade as the free foot is placed to the side), and goes
inside a partner object, not on a row. The
hold check and the 3D view take the hold with the upper bodies, and a figure
must end with every chest turned as the stance it ends in has it, since the
next figure starts from that stance. Stances are square to the hips unless
they say otherwise:

```json
{
  "follow": {
    "go": "forward",
    "by": 0.5,
    "turn": { "right": "1/4" },
    "chest": { "right": "1/4" }
  },
  "beat": 4
}
```

`"lean"` shapes the upper body from upright, in degrees: `forward` tips
everything above the hips towards the way the chest faces (negative leans
back), and `right` is sway, bending the upper body to the chest's right
(negative: left) half at the waist and half through the ribs while the hips
stay square over the legs. Each is at most 30 either way; a strong sway (the
Oversway, the follow in a contra check) is about 15. Like `"chest"` it
gives the lean at the end of the step, changes steadily over it, comes back
upright over the next step that leaves it out, and sits inside a partner
object; unlike the chest it needs a step that takes weight or an `"in place"`
step without weight, which holds the body. A figure must end leaning as the stance it ends in does (every stance
is upright). The follow leaning back as she steps into a check, then holding
it:

```json
{
  "follow": { "go": "back", "by": 0.4, "lean": { "forward": -12 } },
  "beat": 1
},
{
  "follow": {
    "go": "in place",
    "weight": false,
    "lean": { "forward": -12 }
  },
  "beat": 2
}
```

`"head"` turns the head from the chest and tips it on the neck: `turn` is
written like `turn` (`{ "left": "1/8" }` looks an eighth to the left), at
most a quarter either way, and `tilt` is in degrees forward (negative tips it
back), at most 30 either way. It follows the same rules as `"lean"`: the shape at the end of the step, changing steadily over it, back to
neutral over the next step that leaves it out, on a step that takes weight or
an `"in place"` step without weight, inside a partner object, and ending as
the end stance has it (every stance has the head neutral unless it says
otherwise). The follow looking over her left shoulder and tipping her head
back once her step has landed:

```json
{
  "follow": {
    "go": "in place",
    "weight": false,
    "head": { "turn": { "left": "1/8" }, "tilt": -10 }
  },
  "beat": 2
}
```

### Which foot

You rarely need `foot`. A travelling step, a close or an in-place step always
uses the **free** foot (the one without the weight), and a pivot uses the
**standing** foot. The starting weight is worked out from each partner's first
step: if the lead's first step is with his right foot, he must start standing
on his left. With no foot given at all, the lead starts standing on his right
and the follow on her left.

Give `foot` when the first step isn't the usual one (for example `"foot": "R"`
to start a figure on the lead's right), or just to be explicit. A fully loaded
foot cannot travel; a partly loaded explicit foot can continue a phased transfer.

### Timing

Use one style per figure:

- **`beat`**: when the step starts, counting from 1 (`1`, `2`, `3.5` for
  "3&"). Each step lasts until that partner's next step, and the last one
  until the end of the measure. Steps must be listed in beat order.
- **`length`**: `"S"` or `"Q"`. Steps follow one another, so S, Q, Q in 4/4
  runs 1–2, 3, 4.

In ballroom tango (`"style": "tango"`) a step's action is staccato on
playback: the foot lands and the turn finishes by half way through a slow
and three quarters of the way through a quick, the body settles a moment
later, and the step holds until the next count. Nothing in the figure
changes; write the counts as usual. `"smooth": true` on a step makes it
move evenly through its whole count instead (foot, weight, body and
turn), whatever the viewer's timing settings, so smooth steps in a row
join into one continuous movement, as for a twist turn's twist and the
partner's steps round it. Where a dancer's smooth steps in a row turn at
different rates, the body's turn speeds up or slows down gradually across
them rather than changing at each step; each step still reaches its own
facing at its end:

```json
{
  "beat": 4,
  "lead": { "go": "in place", "turn": { "right": "1/8" }, "smooth": true },
  "follow": { "go": "forward", "smooth": true }
}
```

For beat-timed rows, optional `duration` gives the action's length in beats;
it can be shared on the row or set per partner. Otherwise it lasts until
that partner's next row, as usual. `weight` may also be an end share between
0 and 1, so an explicit foot can continue through phases of a transfer. A
fully loaded foot can only turn in place.

A foot doesn't wait for its own count once the weight has left it. When a
step moves a foot that the dancer's step just before released (that step
took all the weight onto the other foot), the foot sets off during the last
quarter of that step: the front foot of a back step starts to draw in, the
back foot of a forward step to come through. It follows its own step's path
to the same landing; only its start is earlier, and the weight, turn and
rise keep the step's own count. The step before then has its own foot arrive
as the released foot sets off, so only one foot slides at a time; its weight
still takes over until the count. The checks count a foot as part of its
step from when it sets off: mark `"cross": true` on the step whose foot
crosses, even if it crosses before its count. A foot held where it is (an
`"in place"` step, a check) stays put. `"earlySetOff": false` on the step keeps the foot
waiting for the count (and the step before travelling until it):

```json
{ "lead": { "go": "forward", "by": 0.5, "earlySetOff": false }, "length": "Q" }
```

A `weight: false` path may overlap the other foot's supporting action:

```json
[
  {
    "beat": 1,
    "lead": { "go": "forward", "foot": "R", "by": 0.4, "duration": 1 }
  },
  {
    "beat": 1.5,
    "lead": { "go": "close", "foot": "L", "weight": false, "duration": 0.5 }
  }
]
```

The supporting action owns the frame, weight, rise and pelvis; the following
path controls only its foot. Its entire interval must be covered by supporting
actions on the other foot. Two body actions or two actions on the same foot
cannot overlap. Write the supporting row first when starts coincide.
Relative directions in the file use the preceding row's final
frame; arcs compile to their actual start-time frame. A free-foot arc matching
a stationary pivot follows the body's angular timing, including when playback
eases other foot travel. These paths draw trails but add no numbered placements;
contiguous supporting phases of one foot within a count share one footprint.

## Checking the end: `expectEnd`

The figure's end pose is calculated from the steps, so you never type it.
`expectEnd` is an independent statement of where it should finish. If the
steps don't get there (within 1 mm), the reset stops and lists the feet that
are off. That's what catches a mistranslated step.

Either a named stance, moved and turned as a whole (`moved`, `turned` and
`leadStandingOn` are optional, and `leadStandingOn` also checks the weight):

```json
"expectEnd": {
  "stance": "closed",
  "moved": { "forward": 0.4, "right": 0.3 },
  "turned": { "right": "1/4" },
  "leadStandingOn": "L"
}
```

or exact foot positions, for endings that aren't a named stance (an open,
mid-stride finish), with `facing` optional. The app's figure card names
the start stance and, from a `stance` ending, the end one; a figure ending
in exact foot positions shows no named end position:

```json
"expectEnd": {
  "feet": {
    "lead": { "L": [-0.1, 0.6], "R": [0.1, 0] },
    "follow": { "L": [0.1, 0.4], "R": [-0.1, 1.0] }
  },
  "facing": { "lead": 0, "follow": 180 }
}
```

Coordinates are in metres in the figure's own frame: the lead starts at the
origin facing +y (line of dance), with +x to his right.

## Stances

A stance is a named position for both partners, used by `start` and by
`expectEnd`'s `stance`.

Figures with style `"tango"` (ballroom tango) dance in tango's own, more
compact hold, and their stances change to match: in `"closed"` the follow is
35 cm in front instead of 40, the lead's right foot is drawn 8 cm back behind
his left and the follow's left 8 cm behind her right (measured from those two
feet, the ones the tango figures stand on), and in `"tango promenade"` she is
38 cm across the line. A `close` in that hold keeps the stagger: the lead's
right foot (the follow's left) closes 8 cm behind the standing foot, the other
foot 8 cm in front. The offset to his right stays 10 cm. Every other style,
Argentine tango included, uses the hold described below.

- **`"closed"`**: closed hold. The midpoint of the lead's feet is at the origin,
  feet 20 cm apart. The lead faces line of dance and the follow faces him, 40 cm
  in front and 10 cm to his right (as in real closed hold, where the partners
  are offset rather than toe to toe): his right foot is straight in front of
  the gap between her feet. By default the lead stands on his right and the
  follow on her left.
- **`"crossed promenade"`**: where a whisk ends. From closed hold, each partner
  has opened an eighth (the lead to his left, the follow to her right) into a V
  that opens to the lead's left. The crossing foot (the lead's left, the
  follow's right) is 25 cm behind the other foot and 5 cm across it, in the
  opened facing. The lead's right foot is at the origin, the follow's left foot
  is 40 cm in front of it and 10 cm to its right (the closed hold's offset),
  and before opening the lead faced line of dance. So the lead faces 315° and
  the follow 225°, and she is 10 cm behind him along the line of travel, as in
  a real promenade. By default each partner stands on
  the crossed foot.

- **`"promenade apart"`**: where the Promenade Chassé ends. It's the same V, in
  the same frame (the lead faces 315°, the follow 225°, and the line of travel
  runs towards −x), but with the feet apart. The lead's left foot is at the
  origin, the follow's right is about 54 cm from it across the line (the
  chassé separates the partners by about 7 cm each to make room for the next
  stride) and 10 cm behind it along the line, and each
  partner's other foot is 40 cm back along the line and 10 cm to the side,
  where it closed. By default each partner stands on the leading foot (the
  lead's left, the follow's right).
- **`"tango promenade"`**: the ballroom tango promenade, where the Progressive
  Link ends and the Closed Promenade starts. The same V and frame (the lead
  faces 315°, the follow 225°, travel towards −x): as in the book, the lead
  hasn't turned from closed position and the follow has turned a quarter to the
  right. The lead's right foot is at the origin and his left is where it would
  be in closed position, 20 cm to his left (with his right drawn back in the
  tango hold). The follow's left is 40 cm across the line from his right and
  10 cm behind it along the line; her right is still in front of his left, as
  in closed position, where the link's first quick put it. By default each
  partner stands on the inside foot (the lead's right, the follow's left).
- **`"narrow tango promenade"`**: the tango promenade nearer closed position,
  as the owner's studio (舞) dances it, following the JDSF technique. The hips and feet
  are 60° each side of the line of travel instead of 45° (the lead faces 330°,
  the follow 210°, so the hips are 120° apart), and the chests turn a further
  12.5° in towards each other (145° apart). The lead's feet and her left are
  placed as in `"tango promenade"`; her right is in front of his left as in
  closed position, 8 cm further so the feet clear. The default weights are the
  same. The hold check knows this position as "narrow promenade".

- **`"contra check"`**: where Contra Check ends and its recoveries start.
  From closed hold, the lead's left foot is 50 cm forward and 14 cm inward,
  the follow's right foot matching it back, both chests turned 15° left of
  square hips, both lowered 8 cm, the follow leaning back with a strong sway
  to the left and her head turned left and tipped back, and the lead swaying a
  little to the left, the feet in CBMP. The lead stands on his left, the follow on
  her right. As with `"crossed promenade"`, the feet may start crossed.
- **`"spin turn finish"`**: where the Underturned Natural Spin Turn (4–6)
  ends and the Reverse Turn (4–6) starts: the lead on his left with his
  right forward on a diagonal, the follow slightly to his left and close in
  front, each pelvis shifted as the spin leaves it. It's measured from the
  spin turn rather than designed, so it isn't the book's closed position;
  if the spin turn's ending changes, measure it again (`SPIN_TURN_FINISH`
  in `src/libs/dance/authoring/stances.mts`).
- **`"wing finish"`**: where the book's Wing ends, outside partner with the
  follow on the lead's left. The lead stands on his right with his left
  closed beside it without weight; the follow faces him on her left, her
  left foot just outside his left (3 cm between them) and 15 cm ahead of
  his toes, her free right foot crossed behind it as in a whisk, having
  walked round him from his right (`WING_FINISH`). The row that ends there
  names the `"outside partner, left"` hold. As with `"crossed promenade"`, the
  feet may start crossed.

- **`"walking stride"`**: the open end of an Argentine tango walking step, so
  the next step can carry on without collecting. Closed hold, with the lead's
  left foot and the follow's right 55 cm further along his facing
  (`WALKING_STRIDE`). The lead stands on his left, the follow on her right.
- **`"cruzada"`**: the cross of the Argentine tango eight-count basic. The
  lead's feet are together as in closed position; the follow's left foot is
  crossed in front of her right, 26 cm nearer him and 3 cm past it, both feet
  turned out 30° (`CRUZADA`). The lead stands on his right, the follow on her
  left. As with `"crossed promenade"`, the feet may start crossed.

`"crossed promenade"` measures from the lead's right foot rather than the
middle of his feet, so a whisk's ending reads as where that foot went:

```json
"expectEnd": {
  "stance": "crossed promenade",
  "moved": { "forward": 0.5, "right": 0.3 },
  "leadStandingOn": "L"
}
```

A figure that starts in a stance is placed after the previous figure by
matching the stances, so a figure starting in `"crossed promenade"` follows a
whisk with no gap. It's called "crossed" because a feet-apart promenade, such
as tango's, starts differently and would be a separate stance.

## Checking the length: `expectBeats`

The figure's length in beats is also worked out from the steps: the latest
point any step finishes. `expectBeats` states how long it should be, as an
independent check on the timing. It catches, for example, a `"Q"` written
where an `"S"` was meant, which `expectEnd` can't see.

```json
"expectBeats": 3,
```

It's optional, but every figure in `db/figures/` has one.

## What gets checked

The reset stops, listing every problem with its file and location, if:

- a file isn't valid JSON, has an unknown field (`"beats"` instead of
  `"beat"`), a misspelt direction, or a value of the wrong type;
- two files use the same figure name;
- a step moves the foot carrying the weight, or a pivot uses the free foot;
- a direction has no `by`, or a pivot has no `turn`;
- a figure mixes `beat` and `length`, a step has neither, or beats are out of
  order;
- one partner has two steps starting at the same time;
- the steps don't end where `expectEnd` says, or don't last as many beats as
  `expectBeats` says, or leave a dancer's chest turned, or body shifted
  over the feet (`"bodyOffset"`), differently from the stance they end in;
- at any moment, a dancer's left foot is to the right of their right foot, in
  their own frame (the feet are crossed). Crossing is allowed during a step
  marked `"cross": true` and until the feet uncross afterwards, or from the
  start of a figure that starts in `"crossed promenade"`, `"contra check"`, `"wing finish"` or `"cruzada"`
  until they first uncross. While the feet are crossed, the foot in front must stay in front,
  so they uncross the way they crossed: if the foot that was behind came out
  in front, its leg would have gone through the other leg. To uncross a foot
  that crossed behind, take it `"path": "around the back"`;
- at any moment, one of a dancer's own feet overlaps the other (feet are
  treated as footprints about 26 cm long and 9 cm wide, pointing the way each
  foot points), except while they are crossed by a step with `"cross": true`;
- at any moment, one of the lead's footprints overlaps one of the follow's by
  more than 5 mm, so one would tread on the other (the same footprints as for a
  dancer's own feet). Feet may pass side by side or interlock, as walking
  forward in the offset hold puts his foot between hers, but not stand toe to
  toe;
- after any step (once every step on its row has finished), the partners
  aren't in hold. The follow's weight must be within 20 cm of where closed hold
  or promenade puts it from the lead's, and her chest must face within 30° of
  the way that position faces, measured from his chest (see "Upper body"). A row that names its `"hold"` is checked against that hold
  alone, with the same tolerances: `"opposed promenade"` puts the follow side
  by side and facing the other way, 35 cm to the lead's right and 10 cm
  forward in his frame; `"closed, follow turned 1/8 right"` puts her where
  closed hold does, facing 1/8 right of square; `"pivot"` puts her where
  closed hold does but half as far in front, for the rows of a pivot;
  `"closed, mid"` and `"closed, near"` put her where closed hold does but
  three quarters or half as far in front; `"outside partner, left"` puts her
  where `"wing finish"` does, facing him outside partner on his left. A
  `"transition"` row (her
  step onto the promenade spot before she swivels, say) is checked as lying
  between the holds at the rows either side of it: her weight within 20 cm
  of the line between where they put her, her facing within 30° of the
  shorter turn between theirs; a row ending later in the same beat must be
  checked in hold. Mirrored (`both`) steps keep the hold on their own,
  so this mostly checks steps written for `lead` and `follow` separately.

`"skipChecks"` can list any of `"crossed feet"`, `"own feet"`, `"partner
spacing"` and `"hold"` to leave them out, with a note saying why. No figure in
`db/figures/` uses it, and a test fails if one does.

The sample dances in `db/seed.mts` refer to figures by name. If one of their
figures is missing (because a file was renamed or removed), that sample is
skipped with a warning, and the rest of the seed carries on.

## Not supported yet

Curved paths other than the ones above, and stances other than the named
positions above. These will be added when a
figure needs them.
