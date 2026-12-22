import type { HeadPose, Pose, Point2D, UpperBodyLean } from "./pose.mts";

/**
 * Core step-level data model for Milonga Studio.
 *
 * Design goals from the planning discussion:
 * - Style-agnostic: the same shape describes tango, waltz, blues, etc.
 * - Feeds both the 2D canvas renderer and (later) a 3D IK renderer without
 *   a rewrite, so positions/orientation are plain floor-space data, not
 *   drawing instructions.
 * - Movement is expressed as a small set of composable primitives
 *   (straight line, constant-curvature arc) rather than a general spline,
 *   since that's what real technique actually reduces to.
 */

export type Partner = "lead" | "follow";
export type Foot = "left" | "right";

/** Whether the foot is weight-bearing on the floor, or an airborne leg
 *  action (boleo, voleo, gancho, etc). Airborne actions still describe a
 *  path for rendering, but never carry weight and don't affect the next
 *  step's starting position. fold.mts animates an airborne foot out
 *  along its movement and back to where it started (a provisional
 *  choice -- see airborneExcursionAt there) and leaves it out of the
 *  floor trail. */
export type Contact = "floor" | "air";

/** The point of the foot a turn on the floor pivots about (see
 *  DanceStep.swivel). */
export type SwivelPoint = "ball" | "heel" | "middle";

/**
 * When, within a step, the weight moves onto the stepping foot:
 * - "even": the weight moves across the whole step, at the same rate as
 *   the foot travels (the body goes through with the step);
 * - "late": the foot travels first with no weight on it, and the weight
 *   changes at the end of the step. This is how a close is danced: the
 *   feet come together, then the weight changes.
 *
 * Provisional: where "late" splits the step is LATE_WEIGHT_FOOT_SHARE in
 * fold.mts, a judgement call rather than a technique rule.
 */
export type WeightTiming = "even" | "late";

/**
 * When, within a step, the rise changes to the step's `rise`:
 * - "even": steadily across the whole step (a chart's "continue to rise
 *   on 2");
 * - "late": the rise holds where it was and changes over the end of the
 *   step (a chart's "commence to rise at end of 1", or "lower at end of
 *   3"). Where the change starts is LATE_RISE_SHARE in fold.mts.
 */
export type RiseTiming = "even" | "late";

/**
 * How a foot travels from its previous position to this one.
 * A pivot (foot stationary, body/frame rotates) is just a movement with
 * zero distance/arcLength and a changed `orientation` on the step — it
 * doesn't need its own variant.
 */
export type Movement =
  | {
      type: "straight";
      /** Heading of travel, in degrees, measured on the floor (0 = facing
       *  line of dance / "north" — pick a fixed convention app-wide). */
      direction: number;
      /** Distance travelled, in metres (the floor unit; see Units in
       *  AGENTS.md). */
      distance: number;
    }
  | {
      type: "arc";
      /** Signed curvature (1 / radius). Positive = curving right,
       *  negative = curving left. Never exactly 0 — use 'straight' for
       *  that, so consumers can pattern-match instead of tolerance-checking
       *  a float. */
      curvature: number;
      /** Length of the path along the arc (not the straight-line chord). */
      arcLength: number;
      /** Which way the foot sets off, in degrees clockwise from the
       *  dancer's facing just before the step (so 180 sets off straight
       *  back, -135 diagonally back to the left). Left out for 0: the
       *  foot sets off the way the dancer faces, as every arc did before
       *  this field existed. Relative to the facing rather than an
       *  absolute heading, so placing a figure on the floor (a
       *  FloorTransform) needs no change to it. */
      setOff?: number;
      /** Further arcs the route goes on along, each setting off the way
       *  the one before ends (so the route has no corner), for a foot
       *  that bends one way and then another: round behind the standing
       *  foot, then out round the partner (`path: "around the standing
       *  foot, then the partner"`). Left out for a single arc, as every
       *  arc was before this field existed. `curvature` and `arcLength`
       *  above are the first piece. */
      then?: ArcPiece[];
    };

/** One more piece of an arc route (Movement arc `then`). */
export interface ArcPiece {
  /** Signed curvature (1 / radius), as Movement arc's; never 0. */
  curvature: number;
  /** Length along this piece. */
  arcLength: number;
}

export interface DanceStep {
  /** Stable id for editing/reordering in the UI. */
  id: string;

  /** Which dancer this step belongs to. Lead/follow steps are stored in
   *  one interleaved timeline (see Figure) so frame relationships between
   *  partners can be checked/rendered together. */
  partner: Partner;
  foot: Foot;

  /** Path from the previous step's end position for this foot/partner. */
  movement: Movement;

  contact: Contact;

  /** 0–1: how much weight is on this foot at the end of the step.
   *  0 for pure embellishments/airborne actions. */
  weight: number;

  /** How the weight moves during the step (see WeightTiming). Left out
   *  for "even", so steps stored before this field existed play as
   *  they always did. */
  weightTiming?: WeightTiming;

  /** Absolute frame/torso heading at the end of this step, in degrees.
   *  Storing this directly (rather than only a delta) makes pivots trivial
   *  to express and keeps the 3D IK step simple: it's just a target. */
  orientation: number;

  /** Absolute heading the stepping foot points at the end of this step,
   *  in degrees (same convention as `orientation`). Left out when the
   *  foot points the way the body faces (`orientation`), as every step
   *  did before this field existed. A ballroom chart's "body turns
   *  less" is a step whose foot points further round than the body. How
   *  the other foot turns is worked out in fold.mts
   *  (swivelStandingFoot). */
  footDirection?: number;

  /** A twist: the body turns over feet that stay planted and keep
   *  pointing where they were, as on a turning weight change in place
   *  (the Rock Turn's rock). Neither foot turns during the step; on the
   *  dancer's next step the foot it leaves behind turns to the body's
   *  facing as the weight leaves it, and the other foot turns as it
   *  travels. Left out, the feet turn with the body as usual. See
   *  standingFootDirection in fold/timing.mts. */
  twist?: true;

  /** Where on the foot a foot turning on the floor pivots during this
   *  step. It applies to the step's own foot when the step turns it on
   *  the spot (a pivot, or "in place"), and to the standing foot as it
   *  swivels with the body during the step, until that foot sets off on
   *  a step of its own. Left out, the ball (DEFAULT_SWIVEL_POINT);
   *  "middle" turns the foot flat, about the middle of its footprint,
   *  which keeps its position. See swivelShift in fold.mts. */
  swivel?: SwivelPoint;

  /** Where the standing foot pivots as it swivels with the body during
   *  this step, when that differs from the step's own foot (`swivel`):
   *  the book's twist turn on "ball of RF and heel of LF". Left out, the
   *  standing foot uses `swivel`. See standingSwivelPoint in
   *  fold/timing.mts. */
  standingSwivel?: SwivelPoint;

  /** How the body travels on a step that turns and takes weight. Left
   *  out, it goes round an arc whose direction turns with the body, by
   *  the step's turn up to DEFAULT_BODY_ARC_TURN (the rest of a bigger
   *  turn is taken as a pivot over the foot). true: the arc takes the
   *  whole turn, as a dancer walking round a partner does. false: the
   *  body goes straight from where the weighted feet leave it to where
   *  they put it. It starts and ends where it would anyway. See
   *  bodyArcOffset in fold.mts. */
  bodyArc?: boolean;

  /** false when the body follows the weighted feet the whole way,
   *  swinging out with the stepping foot's curve (Movement "arc") or its
   *  passing by the standing foot. Left out, the body travels as if the
   *  stepping foot went straight to where it lands: the weight still
   *  moves across as usual, but the moving foot's detour from that
   *  straight line is kept out of the body's position, since a real foot
   *  carries little weight until it lands. */
  steadyBody?: false;

  /** false when this step's foot waits for the step's own count to set
   *  off. Left out, a foot whose previous step gave all its weight to the
   *  other foot sets off during the last quarter of that step
   *  (EARLY_SET_OFF_SHARE in fold/playback), the way a released foot
   *  starts to draw in or come through as the weight arrives on the
   *  other. Only where the step moves the foot on the floor. */
  earlySetOff?: false;

  /** true when the step moves evenly through its whole count, as every
   *  step does outside ballroom tango: its foot, weight, body and turn
   *  all progress steadily from the start of the count to its end. Left
   *  out, a tango step is staccato (stepActionShare in fold/timing): it
   *  acts over the first part of its count and then holds, timed by the
   *  viewer's TangoTiming. Smooth steps one after another join into one
   *  continuous movement, for a twist turn's twist and the partner
   *  walking round it; their body turn accelerates smoothly between steps
   *  that turn at different rates (fold/turnRuns). Changes nothing outside
   *  tango. */
  smooth?: true;

  /** true when the stepping foot, which takes no weight, ends pointed: a
   *  full pointed extension, the heel raised and the foot rolled forward
   *  about its toe tip by POINTED_FOOT_DEGREES (fold/timing). It points as
   *  it travels and stays pointed until its next step, which lowers it as
   *  the weight comes onto it (or as it travels, if that step takes no
   *  weight either). For an Oversway's extended leg. */
  pointed?: true;

  /** How far the chest, shoulders and hold are turned from the hips at
   *  the end of this step, in degrees clockwise (negative anticlockwise),
   *  at most 90 either way. `orientation` stays the way the hips and
   *  feet face; the upper body faces `orientation + chestTurn`. Changes
   *  steadily over the step from where the previous step left it, like
   *  bodyOffset; left out means none, so the upper body comes back
   *  square to the hips over a step that leaves it out. For the follow
   *  walking forward round the lead with her chest towards him. See
   *  chestFacing in pose.mts. */
  chestTurn?: number;

  /** How far the upper body leans from upright at the end of this step,
   *  in degrees (UpperBodyLean: forward from the hips along the way the
   *  chest faces, right a sway to its right, bending at the waist and
   *  ribs; each at most MAX_LEAN either way).
   *  Changes steadily over the step from where the previous step left
   *  it, like chestTurn; left out means upright, so the upper body
   *  comes back upright over a step that leaves it out. For the follow
   *  leaning back in a contra check, and for sway. */
  lean?: UpperBodyLean;

  /** How the head is turned and tipped on the neck at the end of this
   *  step, in degrees (HeadPose: turn clockwise from the chest's facing,
   *  tilt forward; at most MAX_HEAD_TURN and MAX_HEAD_TILT either way).
   *  Changes steadily over the step from where the previous step left
   *  it, like chestTurn; left out means facing the way the chest does,
   *  upright, so the head comes back over a step that leaves it out.
   *  For the follow looking up and out over her left shoulder at the end
   *  of a contra check. */
  head?: HeadPose;

  /** Vertical displacement of the body at this step, relative to a neutral
   *  standing height, in metres. Structural for waltz-style rise and
   *  fall, left at 0 for flat styles like most tango/blues. */
  rise: number;
  /** Target pelvis displacement from the weighted feet at this step's end,
   * in metres in the figure's floor frame. Interpolated independently of
   * the feet; omitted means return to zero rather than inherit a lean. */
  bodyOffset?: Point2D;

  /** How the rise changes during the step (see RiseTiming). Left out for
   *  "even", so steps stored before this field existed play as they
   *  always did. */
  riseTiming?: RiseTiming;

  /** Which parts of the stepping foot meet the floor, in order, as a
   *  ballroom chart writes it: "HT" (heel, then toe: a heel lead), "T"
   *  (toe, or ball, staying up), "TH" (toe, then heel), "B" (ball), "F"
   *  (flat, whole foot) and so on. Only its first letter changes how the
   *  foot is drawn: a heel lead arrives toes up, a toe or ball lead
   *  arrives heel up, flat lands flat (see footPitchAt in fold.mts).
   *  Left out: the foot lands as it always did, with no pitch of its own. */
  footwork?: string;

  /** Position within the figure's measure (e.g. 1, 2, 3 for a 3/4 waltz
   *  measure, or 1–4 for tango's even quarter notes). Paired with the
   *  owning Figure's timeSignature. */
  beat: number;

  /** How many beats (or fraction of a beat) this step occupies — enables
   *  phrasing like quick-quick-slow rather than assuming uniform beats. */
  duration: number;

  /** Optional human-readable technique name for the editor/UI
   *  (e.g. "side step", "brush", "rond de jambe"). Not used by the
   *  renderer. */
  label?: string;
}

export interface TimeSignature {
  beatsPerMeasure: number;
  /** Note value getting one beat, e.g. 4 for quarter-note beats. */
  beatUnit: number;
}

/** Minimal projection of a Figure for browsing/catalog UIs (e.g. the
 *  step library) -- deliberately excludes steps/poses, which are only
 *  worth fetching once a specific figure is actually selected. */
export interface FigureSummary {
  id: string;
  name: string;
  style: string;
  /** See Figure.syllabus. */
  syllabus?: string[];
}

export interface Figure {
  id: string;
  name: string;
  /** Free-form but conventionally a known style key ('tango', 'waltz',
   *  'blues', ...). Purely an organizing/filtering tag — every field above
   *  is shared across styles, nothing here is style-specific. */
  style: string;
  /** The syllabuses (technique books) whose version of the dance this
   *  figure follows, such as ["ISTD"] or ["JDSF"], or both where the two
   *  agree. Groups the library within a style ("Tango (ISTD)"), so two
   *  versions of one figure don't sit side by side unlabelled. Like
   *  `style`, an organizing tag only: no rule reads it. Left out where no
   *  syllabus has been recorded (and for figures saved before it was). */
  syllabus?: string[];
  timeSignature: TimeSignature;
  /** Both partners' steps, ordered by time. */
  steps: DanceStep[];

  /** Pose this figure assumes the couple is in before its first step.
   *  Lets a Sequence check whether this figure can follow another one. */
  startPose: Pose;
  /** Pose the couple is left in after this figure's last step — should
   *  equal the Pose obtained by folding `steps` onto `startPose`, but is
   *  stored explicitly so a Sequence can check figure-to-figure
   *  compatibility without re-deriving it every time. */
  endPose: Pose;

  /** The named positions the figure starts and ends in, as its
   *  definition names them ("closed", "tango promenade", ...). `end` is
   *  left out where the figure ends in a position that isn't a named
   *  stance (written as exact foot positions). Descriptive only, for
   *  people reading about the figure: placing and chaining figures uses
   *  the poses. Left out for figures saved before it was recorded. */
  positions?: FigurePositions;
  /** How far the lead's facing turns over the whole figure, in degrees,
   *  positive to the right (clockwise), added up step by step so a figure
   *  that turns 3/4 right reads 270, not -90. Descriptive only, like
   *  `positions`; left out for figures saved before it was recorded. */
  turn?: number;
}

/** See Figure.positions. */
export interface FigurePositions {
  start: string;
  end?: string;
}
