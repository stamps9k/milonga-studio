# Dance model guidance

This folder is the domain model and simulation core. It is shared by the 2D
renderer, the future 3D renderer, the API (`api/assemble.mts`) and the
database schema (`db/schema.sql`), so changes here ripple outward. The root
`AGENTS.md` still applies; this file adds the conventions specific to the
model. Where a convention below is marked provisional, it is the current
implementation's choice, not a confirmed dance rule.

## Module overview

- `step.mts`: `DanceStep`, `Movement`, `Figure`, `TimeSignature` and related
  types. A step is a delta for one foot of one partner.
- `pose.mts`: `Point2D`, `FootState`, `PartnerPose`, `Pose`. A pose is the
  resolved state of all four feet and both frames at one instant.
- `sequence.mts`: `FloorTransform`, `SequenceEntry`, `Sequence`.
- `dance.mts`: `Dance`, the saved/shared record wrapping a sequence with
  tempo, notes and `schemaVersion`.
- `heading.mts`: the shared angle and vector primitives. Use these instead of
  writing new trigonometry.
- `fold.mts`: folds a figure's steps into foot trails and interpolated poses
  over time, at figure and sequence level. It is the public entry point and
  only re-exports; the code is in `fold/`: `paths.mts` (where a foot is
  along a movement, airborne excursions), `passing.mts` (footprint geometry
  and passing routes), `trails.mts` (foot trails), `timing.mts` (timing
  within a step: phases, rise, pitch, easing, the standing foot's swivel)
  and `playback.mts` (poses at any beat, for figures and sequences). Import
  from `fold.mts`, not the modules.
- `floor.mts`: applies floor transforms and fits the transform that chains
  one figure onto the end of the previous one.
- `join.mts`: measures how cleanly one figure follows another (foot gaps,
  facing changes, stepping off a weighted foot) once placed.
- `footprints.mts`: where and when each foot is placed in a sequence
  (`sequenceFootprints`), numbered with its count, and which placements
  are taken or coming up at an instant (`footprintsAtBeat`).
- `serialize.mts`: converts builder state into a `Sequence` record.
- `persistence.mts`: validates saved/shared Dance snapshots and legacy bare
  Sequence JSON. Input limits bound rendering/metronome work, not technique.
  Rebuilds cached resolved poses while preserving saved floor transforms and
  authored figure poses. Do not run provisional figure-authoring checks on
  imported snapshots; legacy snapshots may contain figures from before the
  catalogue repairs. Version 1 is the existing Dance shape, unchanged by local saving.
- `tempo.mts`: the playback tempo range and the metronome's clicks for a
  sequence (`metronomeClicks`: one as each count lands, at the end of its
  beat, count 1 of each bar accented, bars running on across figures).
- `overlap.mts`: structural timing and body frames for simultaneous free-foot
  follows, shared by authoring, playback and snapshot validation.
- `weight.mts`: where a partner's weight is on the floor (`centerOfWeight`)
  and which foot is the standing foot; `bodyPosition` adds the optional
  horizontal pelvis displacement for both renderers.
- `authoring.mts`: `defineFigure`, which turns a dancer-level description
  (relative directions, mirrored steps, counts) into a figure's steps and
  poses and checks it, and `parseFigureDefinition`, which checks the shape
  of a JSON figure file. Used by the seed figures in `db/figures/*.json`;
  the guide is `db/FIGURES.md`. It is the public entry point and only
  re-exports; the code is in `authoring/`: `definition.mts` (the
  figure-file format's types, `FigureError`), `stances.mts` (named
  stances and their measurements, `stancePose`), `moves.mts` (rows into
  model steps: offsets, turns, mirroring, foot choice, curved paths),
  `autoPath.mts` (routes for `path: "auto"`), `checks.mts` (hold, feet and `expectEnd` checks), `define.mts`
  (`defineFigure`) and `parse.mts` (`parseFigureDefinition`). Import from
  `authoring.mts`, not the modules, so the split can change freely.

Everything here is plain data and pure functions with no React, DOM or
network dependencies. Keep it that way so it stays testable under `node:test`
and usable by any renderer.

## Coordinate and heading conventions

- Floor space is a 2D plane with +Y as "north", meaning the line of dance and
  the direction a figure's local frame faces at 0 degrees. +X is "east".
- Every heading-like value (`DanceStep.orientation`,
  `PartnerPose.orientation`, `Movement.direction`, `FloorTransform.rotation`)
  is in degrees, uses 0 = +Y, and increases clockwise, like a compass
  bearing. This is not the usual maths convention (0 = +X,
  counterclockwise). `heading.mts` documents and implements it. A movement
  with `direction: 90` travels purely in +X.
- Normalize stored and computed headings to [0, 360) with
  `normalizeDegrees`. Interpolate headings with `lerpAngleDegrees`, which
  takes the shortest way round (350 to 10 is a 20-degree turn).
- `Movement.arc` curvature is signed: positive curves right (clockwise),
  negative curves left. It is never exactly 0; a straight path must use the
  `straight` variant so consumers can pattern-match instead of comparing
  floats.
- A pivot is a `straight` movement with distance 0 plus a changed
  `orientation`. It does not need its own variant.
- Renderers convert floor space to screen space themselves. `Renderer2D` flips
  Y so floor-north is screen-up. Do not bake screen conventions into the
  model.

## Units

- The floor unit is the metre (owner's decision, 2026-11-17, ahead of the
  3D view, which needs real body sizes). Lengths (`distance`, `arcLength`,
  positions, `rise`) are all in metres: a walking step is about `0.5`, the
  closed stance's feet are `0.2` apart. Write "metres" rather than "floor
  units" in new comments.
- Curvature is 1 / radius, in 1/metres.
- `weight` is 0 to 1: the share of the partner's weight on that foot at the
  end of the step. 0 for airborne actions and pure embellishments.
- `rise` is vertical displacement from neutral standing height, used for
  waltz-style rise and fall and left at 0 for flat styles.

## Timing

- `DanceStep.beat` is 1-indexed within the figure, and `duration` is in
  beats and may be fractional (for quick-quick-slow phrasing). A step
  occupies the local interval `[beat - 1, beat - 1 + duration)`.
- A figure's length is the latest point any step finishes
  (`figureDurationBeats`). Sequences play entries back to back.
- Steps are stored interleaved for both partners and sorted by `beat` when
  folded. Both partners often step at the same time with different
  durations, so "current step" is tracked per partner.
- Tempo lives on `Dance`, not on figures. The model works in beats; seconds
  only appear at playback (`usePlayback` advances at the tempo the user
  sets with `useTempo`; the per-dance starting tempos are there too, not
  in the model, since they're about music rather than steps).
- Bars come from each figure's `timeSignature` and run continuously
  through a sequence, because figures needn't fill whole bars (a tango
  S Q Q S is a bar and a half of 2/4). A change of time signature starts
  a new bar (`metronomeClicks`).

## Frames, placement and derived data

- Every figure is authored in its own local frame: the frame of the named
  stance it starts in (`stancePose` in `authoring/stances.mts`). For closed hold
  that is the lead's feet centred on the origin, facing 0 degrees. For
  the two promenade stances it is the closed hold the couple opened from,
  so the lead starts facing 315 (owner's decision, 2026-11-16, to keep promenade
  figures' numbers readable). Where a figure actually sits on the floor
  belongs to its `SequenceEntry.transform`, never to the figure; chaining
  lines up the lead's facing whatever it starts at.
- `FloorTransform` rotates about the origin first, then translates.
- `fitTransform` chains figures by placing a figure's `startPose` onto the
  previous entry's `resolvedEndPose`: the rotation lines up the lead's
  frame, then the translation lines up the foot centroids. The fit is exact
  when figures are authored to connect. `assessJoin` (`join.mts`) measures
  whatever doesn't line up after that placement.
- `resolvedStartPose` and `resolvedEndPose` are caches derived from `figure`
  and `transform`. Recompute them when either changes; never edit them
  independently.
- `Figure.startPose` and `endPose` are currently hand-authored and are not
  guaranteed to equal the result of folding the figure's steps. Code in
  `fold.mts` does not assume they match, and new code should not either,
  unless it adds an explicit consistency check. Seeded figures are written
  with `defineFigure`, which calculates `endPose` by folding the steps and
  checks it against the figure's optional `expectEnd`.
- `Figure.syllabus` records which technique books' version of a dance a
  figure follows (ISTD, JDSF, ...), so two versions of one figure can live
  side by side. Like `style` it only organizes the library (grouped by
  style and syllabus) and the preset list (a dance's syllabus is the one
  all its figures share); no placing, timing or check reads it, and every
  rule keyed on the style applies to all its syllabuses alike. Optional,
  so figures with none recorded and older saved dances still load.
- `Figure.positions` and `Figure.turn` describe a figure to people (the
  figure card) and nothing places or checks with them. `defineFigure`
  records the `start` stance and `expectEnd.stance` (no end where the
  figure ends in exact foot positions) and the change in the lead's facing,
  added up step by step (`leadTurnDegrees`) so turns past a half keep their
  size and direction. This is not `expectEnd.turned`, which turns the end
  stance's frame: promenade stances face the lead an eighth away from it.
  Both fields are optional so dances saved before they existed still load.
- Airborne (`contact: "air"`) steps describe a path for rendering but carry
  no weight and do not move the foot's resting position for the next step.
  `poseAtBeat` animates the foot out along the movement and back; the floor
  trails from `figureFootTrails` leave airborne steps out, because a trail
  records where feet are placed.
- A travelling step moves the partner's free foot, not the one carrying all
  of their weight. Zero-distance steps (weight changes and pivots) are
  exempt. The seed follows this, and `test/db/seed.test.mts` checks it.

## Provisional modelling choices

These are implementation choices that have not been checked against real
technique. Keep them labelled as provisional in comments, and raise them with
the owner before building more on top of them.

- Ballroom tango has its own hold (`HoldShape`, `TANGO_HOLD` in
  `authoring/stances.mts`; `holdForStyle` picks it for style `"tango"`): 35 cm
  apart in closed position, 38 cm in tango promenade (at 35 the inside legs
  meet as the hips open into the V), the lead's right foot and the follow's
  left drawn 8 cm back, and the waltz's 10 cm offset. The owner chose the
  numbers from sketches. The book's toe-level-with-heel draw-back put her right
  foot on his toes, and a larger offset makes her right foot track along his
  right foot, so every step passing it would need angling. The stances, closes
  (`applyMove`), hold check and `expectEnd` all take the figure's hold.

- An arc sets off along the partner's frame orientation immediately
  before the step, turned by the arc's optional `setOff` (degrees, 0 when
  left out; `arcHeading` in `fold/paths.mts`). `defineFigure` builds arcs only
  for a step's `path` (`curveAround`): `"around the front"` sets off the
  way the dancer faces, `"around the back"` diagonally back towards the
  landing side (`AROUND_THE_BACK_SET_OFF`, provisional). A figure can
  override the departure with authoring-only `pathSetOff` (degrees
  clockwise from the dancer's facing before the step), as Closed
  Promenade does for shallow arcs almost along travel. Row `path` and
  `pathSetOff` can name lead and follow separately; an omitted partner
  keeps the ordinary route (Back Corté curves both partners' third
  steps, each its own way). Both compile to `Movement.arc.setOff`.
  `"around the standing foot"` (`aroundStandingFoot`) is for big turns:
  the foot circles the standing foot in the direction of the step's
  turn, on the circle through its start and landing spots whose centre
  is nearest the standing foot, so it keeps its side of the body while
  the dancer comes round. It needs a `turn` and refuses `pathSetOff` and
  circles tighter than `MIN_ORBIT_RADIUS` (0.12 m). It compiles to an
  ordinary arc (`setOff`, `curvature`, `arcLength`), so nothing persisted
  changes (2026-11-20, owner's request, for big reverse turns).
  An arc may continue with further arcs (`Movement.arc.then`, pieces of
  `curvature` and `arcLength`, stored in `movement_arc_pieces`), each
  setting off along the direction the one before ended; playback, trails
  and swivel landings (`retarget` bends only the last piece) walk all the
  pieces (`arcRouteAt`, `arcRouteLength`, `arcRouteSweep`).
  `"around the standing foot, then the partner"`
  (`aroundStandingFootThenPartner`) uses up to three: a way in that meets
  the circle round the standing foot's swivel point along its tangent,
  the circle (32.5 cm about the ball, so the footprints stay apart
  whichever way the passing foot points; closer if the foot starts
  closer, then with no way in), and a single arc out to the landing that
  curves the way the couple turns. Joining and leaving points are tried
  2° apart; of the routes whose way in and way out keep at least the
  circle's distance from the swivel point, it takes the shortest. It is
  for a foot crossed behind on a step round the partner (the lead's left
  in the Natural Promenade Turn and Rock Turn, provisional), needs a
  `turn`, refuses `pathSetOff` and defaults `bodyArc` to `true`.
  `"auto"` (`routeAutoPaths` in `authoring/autoPath.mts`) chooses the route
  itself once every step's timing is known: straight if the foot's
  outline stays `AUTO_PATH_CLEARANCE` (5 mm) clear of every standing foot
  (the dancer's other foot and the partner's feet that aren't moving),
  otherwise the gentlest single arc to the same landing that does, tried
  a degree of set-off at a time on both sides. The flow limits,
  `AUTO_PATH_MAX_BULGE` (12 cm from the straight line) and
  `AUTO_PATH_MAX_LENGTH_RATIO` (15% longer), bound the arcs tried; if
  none clears, the figure is refused with how close the best came, since
  that usually means the landing spot is wrong. Moving feet aren't
  avoided (their timing differs between linear and eased playback);
  the ordinary checks cover them. It tries single arcs only, so it can't
  pass close and then swing out. The limits are
  provisional, agreed with the owner as roughly 12-15 cm and 15%.
  Trails draw arcs as curves (`ARC_TRAIL_SAMPLES`).
- A straight step's foot passes close beside the standing foot when its
  line runs past it (a walk, forward or back, or a diagonal that passes
  the standing foot), as feet brush past each other, rather than
  travelling the straight line (`passingPoint` and `stepPassings` in
  `fold.mts`, 2026-11-17, provisional). The stored movement is unchanged
  and still says where the foot lands; only the route is worked out
  while folding. The foot comes in to `PASSING_GAP` (10 cm, centre to
  centre) from the standing foot, but only as far as the partner's feet
  allow: a centimetre between footprint outlines from each of them,
  where it is at the same moment (a foot standing still turns with its
  partner's body as their step turns, `standingAt`; a moving one is on
  its plain route). In the offset hold the lead's right foot walks between the
  follow's feet, so it mostly stays straight, and in the Back Corté his
  left stays out of the way of her right coming forward. Side steps, closes, airborne steps and arcs keep their own
  routes. Decided once per step from where the feet are when it starts,
  so playback, trails and the figure checks agree. With simultaneous own-foot
  motion there is no fixed standing foot to pass, so each authored path is
  retained. The two curve pieces
  share the step's time by their lengths, so the foot keeps an even
  pace. The foot also comes in only as far as keeps the two feet's
  outlines (`footprintGap`) a centimetre apart, so feet pointing
  different ways, as in a turn, pass a little wider than parallel ones.
- A moving foot travels at a steady speed along its path unless the
  caller passes `PoseOptions.footEasing`; both renderers pass `footEase`
  (smoothstep: the foot sets off gently and lands softly, and is halfway
  at half time). Provisional (2026-11-17). Easing never changes where a
  foot ends up, so the checks and footprints are unaffected.
- Ballroom tango's action is staccato (provisional; the books call it
  staccato and describe a slow as a quick then a hold, but give no
  share): in a `"tango"` figure each step's foot travel and turn happen
  over the first part of its count (`stepActionShare` in
  `fold/timing.mts`): a quarter of a beat plus a quarter of the count, so
  half a slow and three quarters of a quick. Its foot timing (early
  set-off, early arrival, lead) shrinks towards the step's start by the
  same share, so feet still slide one at a time. The rest of the body
  (weight, rise, body offset, chest turn, lean, head) doesn't stop dead
  when the foot lands: it settles over a further 30% of the rest of the
  count, slowing as it arrives (`stepBodyProgress`,
  `DEFAULT_TANGO_TIMING`, chosen by the owner by eye), then holds. The
  body's facing keeps the sharp timing (`stepTurnProgress`); softening
  it too let the feet finish turning before the body and read as
  crossed. A viewer can change all three (`PoseOptions.tangoTiming`);
  the figures are checked only at the defaults. Landings, end
  poses and joins are unchanged. With the body arrived and the back foot
  held until the next step, long strides lower the hips more than in
  other styles. Argentine tango keeps even timing. A step marked
  `smooth` (`stepTimingStyle`) is timed evenly instead, whatever the
  viewer's settings, so a run of them reads as one continuous movement:
  the owner wants the Natural Twist Turn's twist, and her steps round
  it, completely smooth. A dancer's consecutive smooth steps that turn
  share one turning curve (`fold/turnRuns.mts`, a clamped cubic spline
  through the facing at each step boundary), so the turn's speed and
  acceleration change smoothly instead of at each boundary; the run starts
  and ends at its first and last steps' own rates (owner's choice). Where
  the spline would turn the body back, the run falls back to monotone
  (Fritsch-Butland) slopes, smooth in speed only.
- A released foot sets off early (provisional, owner's choice of
  timing): when a step moves a foot that the dancer's step just before
  released (it took all the weight onto the other foot), the foot starts
  along its own path during the last quarter of that step
  (`EARLY_SET_OFF_SHARE` in `fold/playback.mts`), so the front foot of a
  back step draws in, and the back foot of a forward step comes through,
  as the weight arrives instead of waiting fully extended for its count.
  The path, landing, weight, turn and rise are unchanged, so footprints and
  joins are too. A foot held in place stays put; a step can say
  `earlySetOff: false` (`DanceStep.earlySetOff`). It works within a figure,
  so a figure ending on an open stride (the Walking Step) still ends with
  the front foot out.
- A step back leads and a step forward follows (provisional; the order is
  standard technique, the amount is the owner's estimate): a backward
  walk starts with the leg and a forward walk with the body, so where one
  partner steps back as the other steps forward into the space, her foot
  is out of the way before his arrives. A straight step within 45° of
  straight back finishes its foot's travel a tenth of it sooner, and one
  within 45° of straight forward starts it a tenth later
  (`STEP_LEAD_SHARE`, `footTravel` in `fold/playback.mts`). Side steps,
  steps on the spot, airborne steps, free-foot moves and curved routes
  keep their timing; a curved route is drawn round the standing foot as
  it swivels over the count, so it can't arrive early. Only the foot
  moves: `poseAtBeat` keeps the body where it is with the feet on their
  count, adding the difference to the body offset, so bodies, the hold
  and the landings are unchanged.
- One foot slides at a time (provisional, the owner's rule): the step that
  releases a foot setting off early has its own foot arrive, and stop, as
  the released foot sets off (`arrivals` in `fold/playback.mts`); its
  weight still takes over until the count. So a foot is placed, takes the
  weight, and only then does the other leave.
  `test/dance/feetSliding.test.mts` checks every figure: where both of a
  dancer's feet move at once (measured at the ball, middle or heel,
  whichever moves least, so swivels don't count), the one moving less may
  travel at most 2 cm. A `weight: false` path authored to overlap a
  travelling step still slides both feet, so the test fails it.
- The partners' bodies stay at least 14 cm apart (provisional):
  `test/dance/bodySpacing.test.mts` samples every figure, linear and
  eased, and fails where `bodyPosition` of lead and follow come closer.
  The hold check alone can't catch it, because its 20 cm tolerance
  allows almost any closeness at the `"pivot"` distance. The limit sits
  just under the closest accepted figure, the owner's Weave (14.7 cm
  where she crosses in front of him in `"closed, near"`).
- The partners' footprints never overlap by more than 5 mm (provisional):
  `test/dance/partnerFeet.test.mts` samples every figure, linear and
  eased, and compares each lead footprint with each follow footprint
  (`footprintGap`), so feet may touch side by side or interlocked but
  not stand on each other. The authoring check (`checkFeet`) applies
  the same rule, sampled less finely.
- A foot belongs to its step while it travels, not only over the count:
  `footTravelSpans` (`fold/playback.mts`) gives each step's foot travel,
  early set-off, early arrival and a step back leading or forward
  following included. The authoring checks use it, so `"auto"` routes
  treat a foot that has set off early as moving rather than standing,
  and a crossing it makes before its count belongs to its
  own step (its `cross`) rather than the step it set off during.
- Rise and footwork (2026-11-17, before the figure clean-up, so charts
  are transcribed once): `DanceStep.riseTiming: "late"` holds the rise and
  changes it over the last third of the step (`LATE_RISE_SHARE`, a
  judgement call), for a chart's "commence to rise at end of 1" or "lower
  at end of 3"; otherwise the rise changes evenly. `DanceStep.footwork`
  keeps the chart's letters ("HT", "T", "TH", "BF": heel, toe, ball,
  flat). Only the first letter is drawn: `footPitchAt` tips the stepping
  foot toes up for a heel lead or heel up for a toe or ball lead, by up
  to `LEAD_PITCH` (20°), growing over the middle of its travel and
  rolling flat as it lands; the pose carries it as `FootState.pitch`
  (only mid-step) and the body solver tips the foot about its heel or
  ball. Being up on the toes after landing comes from the rise, as
  before. There is no default footwork: forward steps are heel leads in
  ballroom but ball-flat in Latin, and the model has no style-specific
  rules, so figures say it. Both are stored (`dance_steps.rise_timing`,
  `dance_steps.footwork`); additive and optional, so no schemaVersion
  bump.
- A pointed foot (`DanceStep.pointed`, an Oversway's extended leg): an
  unweighted step can end in a full pointed extension, rolled forward
  about the toe tip by `POINTED_FOOT_DEGREES` (55°, provisional: the
  owner asked for a full point). It points as it travels, stays pointed
  until the foot's next step and lowers as that step's weight comes onto
  it (`FootState.point`); the body solver doesn't peel it further and
  lowers the hips if the leg still can't reach. Stored as
  `dance_steps.pointed`; additive, so no schemaVersion bump.
- Weight, orientation and rise are interpolated linearly across a step's
  interval. The schema only records their values at the end of each step.
  The exception is a step with `weightTiming: "late"`: its foot arrives at
  `LATE_WEIGHT_FOOT_SHARE` (two thirds) of the step and the weight changes
  over the rest (`stepPhases` in `fold.mts`). `defineFigure` marks every
  close that takes weight as late. The owner agreed this suits closes in
  all the dances they do (waltz, tango, blues, jitterbug, cha-cha);
  travelling steps stay even until a figure needs otherwise, when a
  per-step option in the figure format is the planned next step.
- `centerOfWeight` remains the weighted-foot support point. `bodyPosition`
  adds optional `bodyOffset` (metres in floor space). The fold interpolates
  that offset linearly to each step target; omission returns to zero. Floor
  placement rotates this vector without translating it. Both renderers and
  the hold check use `bodyPosition`. Figure authoring uses forward/right in
  each dancer's facing after the turn, independently of foot mirroring.
  This additive optional field stays in snapshot schemaVersion 1; old
  snapshots have zero displacement. SQLite needs a reset for the new columns.
- `body/balance.mts` provides lateral balance diagnostics, enforced by
  dense catalogue tests for all figures (no deep-figure exemptions). In each
  dancer's frame, the pelvis may lean at most 10 degrees sideways from the
  weighted-foot support point, measured over the solved hip-to-weighted-ankle
  height. Loaded hip-to-ankle leg angles use a normalised weight RMS, limited
  to 20 degrees; a free leg contributes zero, opposite leans cannot cancel,
  and transfers stay continuous. These are provisional ordinary-dance
  plausibility limits, not human fall thresholds. They ignore forward travel,
  momentum, torso centre-of-mass changes and partner support. Playback and
  imported snapshots are not clamped or rejected by these diagnostics.
- An airborne step's excursion goes out along its movement for the first
  half of the step and retraces it for the second half
  (`airborneExcursionAt` in `fold.mts`).
- `fitTransform` takes the couple's facing from the lead's frame alone and
  ignores the follow's, which can legitimately differ (the Ocho). Any
  follow facing difference is reported by `assessJoin` instead.
- Feet have their own direction (added 2026-11-17, the owner's agreed
  order of model changes): `DanceStep.footDirection` is where the
  stepping foot points as it lands, and `FootState.direction` where a
  foot points in a pose. Both are left out when the foot points the way
  the body faces, so data without them means what it always did; read a
  pose's with `footHeading`. `orientation` stays the body's facing, which
  the hold, the mirroring and the turning centre all use. A stepping foot
  turns as it travels, arriving at its direction, and turns the way the
  body does (`travellingFootTurn`): by the body's turn while it travels
  plus its own swing relative to the body. That is the short way round
  unless the body turns a long way meanwhile, as when a foot sets off
  early while the body is still turning 3/8 on the step before; turning
  the short way would then spin the foot against the body, and snap it
  round where the short way flips. The other foot follows
  `swivelStandingFoot` (provisional): it is never twisted further from
  the body than it already was, so it holds while the body turns towards
  it (a chart's "body completes the turn") and swivels with the body
  once the body passes it or turns away. With nothing pointed that's the
  foot turning with the body, as before. Footprints, the 2D feet, the
  skeleton's feet and the knees (which bend over the toes) use the foot's
  direction. Figure files point a foot with `pointing`, measured from the
  body's facing after the step, so a chart's "3/8 between 1 and 2, body
  turns less" is `turn` 1/4 plus `pointing` 1/8. Turned-out feet, and a
  foot pointing differently from the step's facing at a join, aren't
  checked.
- A foot turning on the floor turns about its ball unless the step says
  otherwise (`DanceStep.swivel`, `DEFAULT_SWIVEL_POINT`, provisional):
  `"ball"` is 6 cm in front of the middle of the footprint, `"heel"` 9 cm
  behind it (`SWIVEL_POINT_AHEAD`), and `"middle"` turns the foot flat,
  keeping its position. The swivel point stays still and the position
  moves round it (`swivelShift`): the step's own foot when it turns on the
  spot (a pivot, "in place"), and the standing foot as `swivelStandingFoot`
  turns it, until that foot sets off on a step of its own
  (`standingShare`). The standing foot turns about the step's
  `standingSwivel` where it has one (`standingSwivelPoint`), so a step
  can turn its own foot on the ball and the standing foot on the heel, as
  in the book's twist turn ("ball of RF and heel of LF", the Natural
  Twist Turn). A foot already on its way when a step starts (a
  `weight: false` path set off during the step before) isn't standing, so
  that step neither turns nor moves it (`otherFootTravelling`). Playback,
  the trails and the passing routes apply it the same way.
  A figure file says where each foot comes to rest: where it is when it
  next sets off, or at the end. `defineFigure` tracks those places, and
  `placeForSwivels` (`authoring/swivelLandings.mts`) then puts each foot
  down short of its place by the swivels it stands through, which carry
  it there, so holds, stances and joins keep their numbers. A foot the
  figure never puts down (standing from the start) can't be placed that
  way: its swivels move it off the stance's spot, and its next step lands
  where the file says from wherever it got to. An `"in place"` weight change
  onto such a foot can say `settle` (authoring only, provisional): the foot
  is then placed like a landing, easing a few centimetres as the weight
  comes onto it, so its swivel ends on the stance's spot (a recovery
  swivelling on both feet into promenade). A step can still turn a foot
  flat with `"middle"`.
  While a foot swivels, the weight on it bears on the swivel point, not
  the middle of the footprint (`swivelSupport` in `fold/playback.mts`,
  provisional), so a body turning on the ball stays still instead of
  following the middle round with the heel. Bearing on the ball as soon
  as the swivel began would jump the body up to 6 cm, so the weight moves
  onto the point steadily from the start of the step that puts the foot
  down to the first swivel, and back to the middle by the time the foot
  sets off again or the figure ends (over the first or second half of a
  swivel where there's no time either side). Where a foot's swivels use
  different points (the ball, then the heel), the weight moves from one
  to the next between them, or over the first half of the later swivel
  where they meet. Joins and the moments a foot
  sets off are unchanged. The shift is added to the pose's `bodyOffset`, so
  everything that reads `bodyPosition` (the hold check, both renderers,
  the body solver) agrees.
- On a turning step that takes weight, while the partner turns the same
  way on a step of their own (`turnsWithPartner`: the couple rotating
  about a shared centre), the body goes round a circular arc whose
  direction turns with the step (`bodyArcOffset`, added to the pose's
  `bodyOffset` in playback), by up to `DEFAULT_BODY_ARC_TURN` (an eighth;
  provisional). A step's turn doesn't say how much of it is travel round a
  curve rather than a pivot over the foot, so more than an eighth is taken
  as pivot; an arc taking a whole half-turn pivot (the Weave's) swings the
  body far off its feet. Where the partners turn opposite ways (opening
  into or closing from promenade) or only one turns, the turn changes the
  couple's shape and the body goes straight. `bodyArc: true` gives the arc
  the step's whole turn (the follow walking round the lead in a twist
  turn); `bodyArc: false` keeps it straight. The ends are unchanged, so
  feet, holds at row ends and joins are too.
- The body is the weighted average of the feet. While a weighted step's
  foot curves round the standing foot or passes it, the weight is retimed
  (provisional): it moves onto the foot only as far as brings the body
  nearest where it would be had the foot gone straight to its landing
  (playback), because a real foot carries little weight until it lands.
  Retiming the weight rather than offsetting the body keeps support under
  the body, so the balance check still measures a real lean. A step can
  say `steadyBody: false` to move the weight at an even rate, the body
  then swinging out with the foot.
- Each dancer has one facing for the hips and feet (`orientation`); a step's
  `chestTurn` (provisional, at most 90° either way, `MAX_CHEST_TURN`) turns
  the chest, shoulders and hold from it, changing steadily over the step and
  back to square over the next step that leaves it out, like `bodyOffset`.
  It goes on a step that takes weight, or on an unweighted `"in place"`
  step, which holds the body (a held check).
  `chestFacing` is the upper body's facing, and the hold check, the body
  solver, the 2D pictograph and the 3D shoulder cameras use it; the feet
  checks keep the hips' facing. A figure must end with each chest turned as
  the stance it ends in has it, since the next figure starts from that
  stance; every stance is square unless it says otherwise, and a pose keeps
  its `chestTurn` (stored as `partner_poses.chest_turn`). `assessJoin`
  reports a join whose chest turns differ as a `chest-change`. For the follow walking forward
  round the lead in a twist turn with her chest towards him (90°, from the
  owner's reference video; the book gives no hip-to-chest angle).
- A step's `lean` (`UpperBodyLean`, provisional, at most `MAX_LEAN` 30°
  either way on each axis) shapes the upper body from upright, in degrees
  forward along the chest's facing and to its right (sway), changing over
  the step and back upright over the next step that leaves it out, with the
  same step and end-of-figure rules as `chestTurn`; poses and steps store
  it as `lean_forward`/`lean_right`, and `assessJoin` reports a difference
  beyond `JOIN_LEAN_TOLERANCE` (3°) as a `lean-change`. The body solver
  (`leanUpperBody`, after the chest turn) bends the sway sideways at the
  waist and through the ribs, half about the spine joint and half about the
  chest joint (`SWAY_WAIST_SHARE`), so the pelvis stays square over the
  legs and the hips don't break (owner, 2026-12-15: sway bends at the waist
  and ribs, breaking at the hips as little as possible; provisional split),
  then tips everything above the hips forward or back about the hip joint.
  The character model bends its spine and chest bones the same way. The 2D
  view is top-down and doesn't show it. For the follow's lean back in a
  contra check, and for sway (the Oversway, a contra check; a strong sway is
  about 15°). The balance check measures the pelvis and legs, so it doesn't
  count a lean; a sway that moves the hips sideways is the step's body
  offset.
- A step's `head` (`HeadPose`, provisional, at most `MAX_HEAD_TURN` 90°
  turned and `MAX_HEAD_TILT` 30° tilted either way) turns the head from the
  chest's facing and tips it forward or back on the neck, with the same
  step, blending and end-of-figure rules as `chestTurn` and `lean`; stored
  as `head_turn`/`head_tilt`, and `assessJoin` reports a change beyond
  `JOIN_FACING_TOLERANCE` as a `head-change`. No joint moves: the skeleton
  keeps the pose's head, `headFrame` works out which way it points (from
  the neck's direction, so it leans with the upper body), and the
  mannequin's head and nose and the character model's head bone are drawn
  from that. For the follow looking up and out over her left shoulder at
  the end of a contra check, after her step and lean.
- `assessJoin` applies explicit stationary support transfers before checking
  the first travelling step. A contra-check recovery replaces weight on RF/LF
  before moving LF/RF; using only boundary weights falsely rejected it. Airborne
  steps do not transfer support. It still rejects moving a fully loaded foot.
  A figure that starts standing on the other foot without moving the loaded
  one (a weight change danced onto the foot already stood on) is reported
  too, since the body would snap across to it.
- `assessJoin`'s tolerances (`JOIN_FOOT_GAP_TOLERANCE`, 5 cm, and
  `JOIN_FACING_TOLERANCE`, 10 degrees) are judgement calls, not technique.
- The figures in `db/figures/` are the owner's, reviewed by the owner
  (2026-11-19); their notes say where each departs from the book. Seeded
  sequences are chained with `fitTransform`, like the app's sequence
  builder, and all join cleanly (see `test/db/seed.test.mts`). The
  Argentine tango routine joins through collected steps, weight changes
  and the "walking stride" and "cruzada" stances, rather than an automatic
  transition. The owner doesn't dance Argentine tango: its figures follow
  published descriptions of the eight-count basic and the back ocho.
- `overlap.mts` checks timing shared by authoring and snapshot import. Each
  dancer has one body/weight action at a time. A simultaneous zero-weight
  path on the other foot follows that action without changing the frame,
  rise, pelvis or weight. Its interval must be fully covered by supporting
  actions; same-foot overlap and overlapping body actions are rejected.
  Explicit authoring `duration` and numeric end `weight` use existing
  persisted timing/weight fields. A phased transfer can continue on a partly
  loaded explicit foot; a fully loaded foot only pivots in place. Free-foot
  paths do not add numbered placements, and contiguous supporting phases of
  one foot within a count share one footprint.
- `defineFigure`'s closed stance (feet 20 cm apart, partners 40 cm apart,
  the follow `HOLD_OFFSET`, 10 cm, to the lead's right, so his right foot
  is in line with the gap between hers), its mirroring (the follow uses the
  other foot and travels the same floor direction), "close" (beside the
  standing foot at stance width, across the facing after the turn) and its
  default starting weight (lead on his right, follow on her left) are
  agreed defaults, not technique. The offset hold is the owner's request
  (2026-11-17); its size is half the stance width, at the small end of
  the references' "up to half a body width", and the same for every
  dance (real tango's is larger). Every stance keeps it, so in the
  promenades the follow is 10 cm behind the lead along the line of
  travel, as in real promenade.
- On a turning `both` step the couple keeps its hold and turns round a
  centre (`TurnCentre`, the row's `turnCentre`): "lead" (he takes the
  step as written, she goes round him), "follow" (she takes its mirror,
  he goes round her) or "between" (the point halfway between their moving
  feet takes it). Left out, it's whoever the written step sends backward,
  or "between" for a step straight to the side: references agree the
  partner going backward is on the inside of an ordinary turn, and only
  pivots turn round a point between the partners (owner's decision,
  2026-11-17). So a written turning step is the centre's step, which
  means a forward turning step is the follow's mirror of it. A `both`
  turn on the spot, a weight change in place or a pivot, is allowed
  (owner's choice, 2026-12-07, for the Rock Turn's rock and the Natural
  Promenade Turn's pivot). In both, the feet stay where they stand and
  the turn is made above them, in the knees, hips and shoulders (owner's
  description of the Rock Turn's rock, 2026-12-11 and 2026-12-14, and of
  the couple pivot, 2026-12-14). A turning weight change is a twist
  (`DanceStep.twist`): its feet also keep pointing where they were. On
  the dancer's next step the foot rocked onto turns to the body's facing
  as the weight leaves it, and the other foot turns as it travels
  (`standingFootDirection` in `fold/timing.mts`; provisional: at the
  pace the stepping foot travels). In a pivot each dancer turns on the
  ball of the pivot foot, as in any other pivot (`swivelSupport`; the
  step's `swivel`, the ball by default, where the weight bears). The
  couple still shifts round itself as the hips turn: the bodies turn
  round the couple's centre (the point between the step's two feet, his
  foot and her other one, or `turnCentre`; `turningWeightChange` in
  `authoring/define.mts`), each moving off its feet in its body offset,
  so the partners stay in hold; turning each dancer on the spot instead
  would swing her round beside him (half a turn puts her on his other
  side). The feet aren't placed for that turn, so their pair still owes
  it and the next mirrored travelling step places them for the couple's
  facing. Provisional: how far a body may sit off its feet there is left
  to the balance checks; a pivot figure plants its pivot feet part of
  the way round and offsets the bodies on the step before, so neither
  end of the pivot puts a body far off its foot. A `both`
  turn on a close is allowed (owner's option A, 2026-11-17): the bodies
  turn on the close, as a chart's "1/8 between 2 and 3", but the feet
  were already placed for it.
  `defineFigure` carries the close's turn back into the previous row's
  foot placement (`carriedTurn`; that row must be a mirrored travelling
  step), while each body turns only by its own row's `turn`. So the
  footprints are those of the whole turn on the travelling step, the
  bodies turn in the book's timing, and the plain closes finish exactly
  in hold. At that travelling step's end the follow is in the position
  of the hold the turn finishes in (about 30 cm further round for an
  eighth), and the hold check judges it against that. A turn may also
  be spread over consecutive mirrored travelling steps (begun on count
  1, as a chart's "commence to turn"): in hold the lead's left foot
  pairs with the follow's right and his right with her left, and each
  pair turns by everything since it was last placed (`pairFacing`), so
  the couple still ends exactly in hold (2026-11-17).
- The "crossed promenade" stance (`authoring/stances.mts`) is the owner's whisk
  ending: each partner opened an eighth, the crossing foot `CROSS_BEHIND`
  (25 cm) behind and `CROSS_ACROSS` (5 cm) across the other, measured
  from the lead's right foot. Its default starting weight is on the
  crossed feet. Standard technique has the follow make most of the
  opening; the even split is the owner's.
- The "promenade apart" stance is where the owner's Promenade Chassé
  ends: the same V and frame as crossed promenade, with each trailing
  foot `PROMENADE_SIDE_STEP` (40 cm) back along the line of travel and
  `PROMENADE_CLOSE_WIDTH` (10 cm) to the side, measured from the lead's
  left foot. The partners are `PROMENADE_SEPARATION` (about 7 cm) further
  apart each than in crossed promenade, to leave room for the Open
  Natural Turn's first stride (owner's request).
- The "tango promenade" stance is where the book's tango Progressive
  Link ends: the same V and frame, measured from the lead's right foot.
  As in the book the man doesn't turn into promenade; the lady turns a
  quarter to the right and steps round to his right side, at the hold's
  `promenadeDistance` across the line and `offset` behind. His left foot
  stays as in closed position (`STANCE_WIDTH` to his left, his right
  drawn back) and her right is still in front of it, where her first
  quick put it. Its default starting weight is on the inside feet.
- The "narrow tango promenade" stance is the tango promenade nearer closed
  position, as the owner's class (JDSF) dances it: hips and feet
  `NARROW_TANGO_PROMENADE_HALF_ANGLE` (60°) each side of the line of
  travel instead of 45°, and the chests turned
  `NARROW_TANGO_PROMENADE_CHEST_TURN` (12.5°) further in, so the upper
  bodies close more than the hips while the inside legs still have room
  to step through. Her right foot is
  `NARROW_TANGO_PROMENADE_FOLLOW_CLEARANCE` (8 cm) further in front of his
  left than in closed position, where her angled foot would overlap his.
  The amounts are the owner's choice from pictures, not figures from the
  JDSF book (not yet checked). `checkHold` has its own "narrow promenade"
  reference for it, taken from the stance's chests and feet, and ranks
  passing holds by facing first, so the book's V isn't mistaken for it.
- The "contra check" stance is the owner's Contra Check ending and its
  recoveries' start, in the closed frame: lead LF / follow RF
  `CONTRA_CHECK_ADVANCE` (50 cm) forward/back and `CONTRA_CHECK_INWARD`
  (14 cm) inward, lowered `CONTRA_CHECK_LOWERING` (8 cm), with the chests
  turned `CONTRA_CHECK_TURN` (15°) left from the hips (`chestTurn`) and the
  follow leaning back with a strong sway to the left (`CONTRA_CHECK_LEAN`,
  `lean`) and the lead swaying a little left (`CONTRA_CHECK_LEAD_SWAY`), her head
  turned left and tipped back (`CONTRA_CHECK_HEAD`, `head`); the only
  stance that turns, leans or turns the head. The owner chose this full check as
  closest to how they dance it; the sizes are provisional. Hips and feet stay square to the
  line, as the owner confirmed for a real contra check, so no foot turns
  and the standing feet keep their closed spots. The stepping foot is
  across the line of the turned chest (CBMP), and like crossed promenade
  this stance may start crossed.
- A row may name its hold (authoring only, `RowHold`), and after that row
  the hold check expects that hold alone, with the usual tolerances:
  `"opposed promenade"` puts the follow side by side and facing the other
  way, 35 cm to the lead's right and 10 cm ahead in his frame;
  `"closed, follow turned 1/8 right"` keeps closed hold's position with her
  facing 1/8 right of square (provisional: the book's Natural Twist Turn
  charts steps 3 and 4 as "Closed" with her 45° off square).
  `"pivot"` is closed hold with the bodies half as far apart front to back
  (`PIVOT_DISTANCE_SHARE`, provisional): in a pivot the forward partner's
  right heel goes close to the ball of the other's left foot, between
  their feet, so the couple turns about a common point; at the ordinary
  distance one partner would have to travel round the other. The
  Underturned Natural Spin Turn's count 4 uses it.
  `"closed, mid"` and `"closed, near"` are closed hold with the follow three
  quarters and half as far in front (`CLOSER_HOLD_SHARES`, provisional), for
  where she comes in close outside a pivot, such as crossing in front of
  the lead as he turns: the hold isn't a fixed frame in real dancing, and
  at the ordinary distance she would have to travel round him. Two fixed
  levels rather than a free distance, as the owner suggested.
  `"outside partner, left"` puts her facing him outside partner on his
  left, where the `"wing finish"` stance does (`WING_FINISH`): about 44 cm
  from where closed hold puts her, too far for closed hold's tolerance.
  The book's Wing ends there.
  `"transition"` has no hold of its own: it marks a moment between two
  holds within one beat (stepping onto the promenade spot before
  swivelling). Its end must lie between the holds checked at the rows
  either side of it: her body within 20 cm of the line between where they
  put her, her facing within 30° of the shorter turn between theirs. A row
  ending later in the same beat must be checked in hold, so every beat
  still ends in a recognised hold.
- `defineFigure` checks the whole movement of a figure (`checkFeet`,
  sampled every sixteenth of a beat): in each dancer's frame the left
  foot stays left of the right (the owner's rule, 2026-11-16) unless a
  step is marked `cross: true` or the figure starts crossed; while the
  feet are crossed the foot in front stays in front, so legs never pass
  through each other (added 2026-11-17, part of the "crossed feet"
  check); and ("own feet", added 2026-11-17) neither dancer's own two
  feet, drawn as footprints (`FOOTPRINT_LENGTH` 26 cm by `FOOTPRINT_WIDTH`
  9 cm, rounded strips along the way each foot points; `footprintGap` in
  `fold.mts`), overlap by more than a few millimetres, except while
  crossed on purpose by a `cross` step; and ("partner spacing") no lead
  footprint overlaps a follow footprint by more than
  `PARTNER_FEET_TOLERANCE` (5 mm, provisional), so feet may pass side by
  side or interlock but not stand toe to toe. The crossed-feet check compares
  only the feet's middles, so before this a foot could land on the other
  or swing its toes into it unnoticed (the forward box halves did).
  No figure in `db/figures/` opts out with `skipChecks`, and a catalogue
  test fails if one does. Deliberate crosses are marked `cross: true`.
  Footprints and the body solver's thigh and shin capsules are checked
  through every figure with linear and eased playback.

- `defineFigure` also checks the hold (`checkHold`, added 2026-11-17): at
  the end of every row, the follow's body position must be within
  `HOLD_TOLERANCE` (20 cm) of where closed hold or promenade puts it from
  the lead's, with her facing within `HOLD_FACING_TOLERANCE` (30°) of that
  position's. The model has no arms, so this stands in for them, catching
  separately written steps that leave a partner out of reach. Mirrored
  steps keep the hold by construction. The positions and tolerances are
  provisional judgement calls. Explicit body shaping also allows a close
  promenade reference (27 cm centre separation) with the same tolerances,
  for hips in contact while the supporting feet open a passing channel.

## Terminology

Use the existing domain terms in names, comments and the UI:

- Lead and follow (`Partner`), never "man/woman" or "leader/follower".
- Figure: a named, reusable pattern of steps, such as Walking Step, Cruzada
  or Ocho. Sequence: an ordered chain of figure occurrences. Dance: a saved
  sequence plus metadata.
- Step: one foot movement by one partner. Pose: the resolved couple state at
  an instant. Frame or orientation: the torso heading.
- Style: a free-form tag (`tango`, `waltz`, `cha-cha`, ...). Nothing in the
  model is style-specific, so avoid adding style-specific branches.
- Line of dance: the direction of travel around the floor, which is +Y and 0
  degrees in a figure's local frame.

## Changing the model

- Keep the detailed explanatory comments in these modules accurate. When
  behaviour changes, update the comment in the same commit.
- Comments and this file describe the model as it is now. The story of a
  change (what was wrong, measurements, test results) goes in the PR and
  commit message, and a figure's details go in its own `notes`; see "Where
  explanations go" in the root `AGENTS.md`.
- Persisted type changes need matching schema, assembly and seed updates and
  may need a `Dance.schemaVersion` bump (see the root `AGENTS.md`).
- Test geometry with tolerances, not exact equality. The existing suites use
  helpers such as `assertPoseClose` and `pointClose` with a small epsilon;
  reuse that pattern. Prefer worked examples whose expected values can be
  checked by hand (for example, a 90-degree movement of 0.3 ending at
  `(0.3, 0)`).
