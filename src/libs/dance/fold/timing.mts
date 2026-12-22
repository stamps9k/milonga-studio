/**
 * Timing within a step: a figure's length in beats, the split of a
 * step into foot travel and weight change, when rise happens, a landing
 * foot's pitch, foot easing and how the standing foot swivels.
 */

import {
  angleBetweenDegrees,
  headingToUnitVector,
  lerpAngleDegrees,
  normalizeDegrees,
} from "../heading.mts";
import { isFreeFootFollow } from "../overlap.mts";
import type { Point2D } from "../pose.mts";
import type { DanceStep, Figure, SwivelPoint } from "../step.mts";

/** How many beats one full playthrough of a figure takes: the latest
 *  point any step finishes at (beat is 1-indexed, so a step's own local
 *  interval is [beat - 1, beat - 1 + duration)). A figure with no steps
 *  takes 0 beats. */
export function figureDurationBeats(figure: Figure): number {
  return figure.steps.reduce(
    (max, step) => Math.max(max, step.beat - 1 + step.duration),
    0,
  );
}

/**
 * Interpolated Pose at a continuous local-beat position within one
 * figure (0 = startPose, figureDurationBeats(figure) = endPose).
 *
 * Foot position is interpolated smoothly along its movement's actual
 * path (a straight line, or the real arc, not a shortcut between
 * endpoints). Weight, orientation and rise are interpolated linearly
 * across the same step interval -- a simplification, since the schema
 * only states their value at a step's end, not how they move through
 * it, but it reads as a smooth, believable weight transfer rather than
 * a snap. In ballroom tango all of this happens over the first part of
 * the step's count, then holds (stepActionShare, stepBodyProgress). A
 * renderer can ease the foot's travel instead (PoseOptions).
 */
/**
 * For a "late" step (see WeightTiming in step.mts), the share of the step
 * the foot takes to arrive; the weight then changes over the rest. Two
 * thirds leaves the last third of the count for the weight change, so on
 * a close the feet visibly come together before the body moves across.
 * Provisional: a judgement call, not a technique rule.
 */
export const LATE_WEIGHT_FOOT_SHARE = 2 / 3;

/**
 * How ballroom tango's steps are timed on playback. A viewing setting,
 * not part of a figure: the defaults (DEFAULT_TANGO_TIMING) are what the
 * figure checks and tests use, and other values are the viewer's own
 * choice, so they aren't checked.
 */
export interface TangoTiming {
  /** How much of a slow a step's action takes, 0.5 to 1 (stepActionShare).
   *  Quicks scale with it. */
  slowShare: number;
  /** How much longer the body (weight, rise, body offset, chest, lean,
   *  head) keeps settling after the action, as a share of the rest of the
   *  count, 0 to 1 (stepBodyProgress). */
  softArrival: number;
  /** The same for the body's facing (stepTurnProgress). */
  softTurn: number;
}

/**
 * The owner's choice by eye (provisional): a slow's action takes its
 * first half, the body settles over a further 30% of the rest of the
 * count, and turns stay sharp. Softening the turns too made feet finish
 * turning before the body and read as crossed (the Open Reverse Turn,
 * Lady Outside).
 */
export const DEFAULT_TANGO_TIMING: Readonly<TangoTiming> = {
  slowShare: 0.5,
  softArrival: 0.3,
  softTurn: 0,
};

/** A key for caching per timing. */
export function tangoTimingKey(timing: TangoTiming): string {
  return `${timing.slowShare},${timing.softArrival},${timing.softTurn}`;
}

/**
 * How much of a step's count its action takes, as a share of the count;
 * the step then holds until the next count. 1 (the whole count) except
 * in ballroom tango (style `"tango"`), whose action is staccato: the foot
 * is placed and the turn made quickly, then held (the rest of the body
 * settles a moment later: stepBodyProgress). By default a slow (1 beat)
 * acts over its first half and a quick (half a beat) over its first
 * three quarters: the action takes a quarter of a beat plus a quarter of
 * the count, never more than the count. `timing.slowShare` blends that
 * towards the whole count (at 1, an even glide). Provisional (a starting
 * guess the owner accepted): the books call the action staccato but give
 * no share. Argentine tango is a separate style and keeps its even
 * timing.
 */
export function stepActionShare(
  style: string,
  duration: number,
  timing: TangoTiming = DEFAULT_TANGO_TIMING,
): number {
  if (style !== "tango" || !(duration > 0)) return 1;
  const staccato = TANGO_ACTION_BASE + TANGO_ACTION_PER_BEAT * duration;
  const even = (timing.slowShare - 0.5) / 0.5;
  return Math.min(1, (even * duration + (1 - even) * staccato) / duration);
}

/**
 * The style whose timing `step` follows: a smooth step (DanceStep.smooth)
 * is timed as outside ballroom tango, evenly through its count and
 * whatever the viewer's TangoTiming, so smooth steps in a row carry on
 * from one to the next without the staccato's stop and hold.
 */
export function stepTimingStyle(
  style: string,
  step: Pick<DanceStep, "smooth">,
): string {
  return step.smooth ? EVEN_TIMING_STYLE : style;
}

/** Any style other than "tango" times steps evenly (stepActionShare). */
const EVEN_TIMING_STYLE = "even";

/** The fixed part and the per-beat part of a tango step's action time,
 *  in beats (stepActionShare). */
const TANGO_ACTION_BASE = 1 / 4;
const TANGO_ACTION_PER_BEAT = 1 / 4;

/**
 * How far a step's body has got, 0 to 1, `elapsed` beats into a step of
 * `duration` beats: its weight, rise, body offset, chest turn, lean and
 * head. Outside ballroom tango this is simply the share of the count
 * gone. In tango the foot lands at the end of the step's action
 * (stepActionShare), but the body doesn't stop dead there: it keeps
 * settling over a further `timing.softArrival` of the rest of the count
 * (30% by default), slowing as it arrives (an ease-out blended in by the
 * same share), and then holds.
 */
export function stepBodyProgress(
  style: string,
  elapsed: number,
  duration: number,
  timing: TangoTiming = DEFAULT_TANGO_TIMING,
): number {
  return settled(style, elapsed, duration, timing, timing.softArrival);
}

/**
 * How far a step's turn of the body's facing (and the standing foot's
 * swivel with it) has got, as stepBodyProgress but softened by
 * `timing.softTurn`: none by default, so tango's turns keep the sharp
 * timing of the action and feet and body finish turning together.
 */
export function stepTurnProgress(
  style: string,
  elapsed: number,
  duration: number,
  timing: TangoTiming = DEFAULT_TANGO_TIMING,
): number {
  return settled(style, elapsed, duration, timing, timing.softTurn);
}

function settled(
  style: string,
  elapsed: number,
  duration: number,
  timing: TangoTiming,
  softness: number,
): number {
  if (!(duration > 0)) return 1;
  const share = stepActionShare(style, duration, timing);
  const soft = style === "tango" ? softness : 0;
  const q = Math.min(1, elapsed / (duration * (share + soft * (1 - share))));
  return q + soft * (1 - (1 - q) * (1 - q) - q);
}

/** For a step with `riseTiming: "late"`, how far through the step the
 *  rise starts to change: it holds until two thirds and changes over the
 *  last third. Provisional (2026-11-17): a chart's "at end of" doesn't
 *  say how long the change takes; this matches LATE_WEIGHT_FOOT_SHARE. */
export const LATE_RISE_SHARE = 2 / 3;

/** How far through a step's rise change it is at `progress` (0 to 1)
 *  through the step (see RiseTiming). */
export function risePhase(
  step: Pick<DanceStep, "riseTiming">,
  progress: number,
): number {
  if (step.riseTiming !== "late") return progress;
  return Math.max(0, (progress - LATE_RISE_SHARE) / (1 - LATE_RISE_SHARE));
}

/** The most a foot tips as it lands with a heel or toe lead, in
 *  degrees. Provisional (2026-11-17): enough to read clearly in the 3D
 *  view; real dancers vary. */
export const LEAD_PITCH = 20;

/** How far a pointed foot (DanceStep.pointed) is rolled forward about
 *  its toe tip, in degrees. Provisional: the owner asked for a full
 *  pointed extension, the toe on the floor and the heel well up. */
export const POINTED_FOOT_DEGREES = 55;

/**
 * How far a stepping foot is tipped (degrees: positive toes up, negative
 * heel up) at `footProgress` (0 to 1) through its travel, from the first
 * letter of its footwork: "H" (heel) lands heel first, toes up; "T"
 * (toe) or "B" (ball) lands toe first, heel up; anything else, or no
 * footwork, lands flat. The tip grows over the middle of the travel to
 * LEAD_PITCH by seven tenths of the way, as the foot reaches for the
 * floor, then the foot rolls flat as it arrives, so it's flat when it
 * lands (and stays up on the ball only if the dancer has risen, which
 * the body solver draws from the rise). Provisional (2026-11-17).
 */
export function footPitchAt(
  step: Pick<DanceStep, "footwork" | "contact">,
  footProgress: number,
): number {
  if (step.contact === "air") return 0;
  const lead = step.footwork?.[0];
  const sign = lead === "H" ? 1 : lead === "T" || lead === "B" ? -1 : 0;
  if (sign === 0) return 0;
  const peak = 0.7;
  const t = Math.min(1, Math.max(0, footProgress));
  const shape =
    t <= 0.3
      ? 0
      : t <= peak
        ? footEase((t - 0.3) / (peak - 0.3))
        : footEase((1 - t) / (1 - peak));
  return sign * LEAD_PITCH * shape;
}

/**
 * How far through its travel the foot is, and how far through its weight
 * change, at `progress` (0 to 1) through a step. For an "even" step both
 * follow the step's own progress. For a "late" step the foot arrives at
 * LATE_WEIGHT_FOOT_SHARE and stays, and only then does the weight move.
 * Orientation and rise still follow the step's own progress.
 */
export function stepPhases(
  step: Pick<DanceStep, "weightTiming">,
  progress: number,
): { foot: number; weight: number } {
  if (step.weightTiming !== "late") return { foot: progress, weight: progress };
  return {
    foot: Math.min(1, progress / LATE_WEIGHT_FOOT_SHARE),
    weight: Math.max(
      0,
      (progress - LATE_WEIGHT_FOOT_SHARE) / (1 - LATE_WEIGHT_FOOT_SHARE),
    ),
  };
}

/**
 * How to draw the motion between the states the model records, for a
 * renderer that wants something other than steady speed. These don't
 * change where anything ends up, only how it gets there.
 */
export interface PoseOptions {
  /**
   * Maps how far through its travel a moving foot is (0 to 1) to how far
   * along its path to draw it. Left out, a foot travels at a steady
   * speed. The renderers pass footEase, so a foot sets off gently and
   * lands softly instead of sliding at a constant speed and stopping
   * dead. Weight, orientation and rise stay linear, so the body keeps
   * moving steadily from step to step.
   */
  footEasing?: (progress: number) => number;
  /** How ballroom tango's steps are timed; DEFAULT_TANGO_TIMING if left
   *  out. */
  tangoTiming?: TangoTiming;
}

/**
 * Smoothstep: starts and ends at rest, fastest in the middle, and
 * symmetric, so halfway through the time the foot is halfway along.
 * Provisional (2026-11-17): a stand-in for real foot timing. Tango's
 * quick-then-held action is timing, not easing (stepActionShare).
 */
export function footEase(progress: number): number {
  const t = Math.min(1, Math.max(0, progress));
  return t * t * (3 - 2 * t);
}

/**
 * Which way the foot that isn't stepping points after the body turns
 * from `bodyBefore` to `bodyAfter` over it (degrees, compass headings).
 *
 * The rule (provisional, 2026-11-17): a standing foot is never twisted
 * further from the body than it already was. Its offset from the body's
 * facing can only shrink towards zero, never grow or change sign:
 * - while the body turns towards the way the foot points, the foot
 *   stays put and the body catches up (a ballroom chart's "body
 *   completes the turn" over a foot already placed further round);
 * - once the body faces the way the foot points, or when it turns away
 *   from it, the foot swivels with the body (turning on the ball of the
 *   standing foot).
 * With the foot pointing the way the body faces (offset 0), this is
 * the foot turning with the body, which is how every foot moved before
 * feet had their own direction, so figures that don't point a foot
 * play exactly as before.
 */
/**
 * Which way a dancer's standing foot points as a step goes on, at
 * `progress` of the way through it (1 at its end): it swivels with the
 * body (swivelStandingFoot), except through a twist (DanceStep.twist),
 * where it keeps pointing where it was, and on the dancer's next step
 * after a twist, where the foot the twist left behind turns to the body's
 * facing as the weight leaves it (the owner's description of the Rock
 * Turn's rock: the hips turn over planted feet, and the foot rocked onto
 * turns on the small back step after it). Provisional: it turns at the
 * pace the stepping foot travels.
 */
export function standingFootDirection(
  step: DanceStep,
  steps: readonly DanceStep[],
  direction: number,
  bodyBefore: number,
  bodyNow: number,
  progress: number,
): number {
  if (step.twist) return direction;
  if (followsTwist(step, steps))
    return lerpAngleDegrees(direction, step.orientation, progress);
  return swivelStandingFoot(direction, bodyBefore, bodyNow);
}

/** Whether the dancer's supporting step before this one is a twist
 *  (DanceStep.twist), whose feet this step brings round to the body. */
export function followsTwist(
  step: DanceStep,
  steps: readonly DanceStep[],
): boolean {
  let last: DanceStep | undefined;
  for (const other of steps)
    if (
      other.partner === step.partner &&
      other.beat < step.beat - 1e-9 &&
      !isFreeFootFollow(other, steps) &&
      (!last || other.beat > last.beat)
    )
      last = other;
  return last?.twist === true;
}

export function swivelStandingFoot(
  direction: number,
  bodyBefore: number,
  bodyAfter: number,
): number {
  const offset = angleBetweenDegrees(bodyBefore, direction);
  const turn = angleBetweenDegrees(bodyBefore, bodyAfter);
  const wanted = offset - turn;
  const kept =
    offset >= 0
      ? Math.min(Math.max(wanted, 0), offset)
      : Math.max(Math.min(wanted, 0), offset);
  return normalizeDegrees(bodyAfter + kept);
}

/**
 * How far a travelling foot turns, in degrees (positive clockwise), from
 * where it points now (`fromDirection`, the body facing `fromBody`) to
 * where it lands (`landingDirection`, the body facing `landingBody`),
 * while the body turns `bodyTurn` degrees from now until it lands. A
 * foot off the floor is carried round by the hips, so it turns with the
 * body, plus its own swing from its direction relative to the body now
 * to its landing one. That is usually the short way round. Where the
 * body turns a long way while the foot travels (a foot setting off
 * early, during the step before, while the body turns 3/8), it can be
 * the long way: turned the short way, the foot would spin against the
 * body, and since the short way flips as the turn left passes a half
 * turn, it would snap round partway.
 */
export function travellingFootTurn(
  fromBody: number,
  fromDirection: number,
  bodyTurn: number,
  landingBody: number,
  landingDirection: number,
): number {
  return (
    bodyTurn +
    angleBetweenDegrees(landingBody, landingDirection) -
    angleBetweenDegrees(fromBody, fromDirection)
  );
}

/**
 * How far in front of the middle of a footprint each swivel point is, in
 * metres (the heel's is behind it). A footprint is FOOTPRINT_LENGTH
 * (26 cm) long, centred on the foot's position; the ball is about 7 cm
 * behind the tip of the toes, as in the body proportions
 * (src/libs/body/proportions.mts), and a turn on the heel pivots about
 * 4 cm in from its back. A foot turned flat ("middle") turns about its
 * position. Provisional.
 */
export const SWIVEL_POINT_AHEAD: Record<SwivelPoint, number> = {
  ball: 0.06,
  heel: -0.09,
  middle: 0,
};

/** Where a foot turning on the floor pivots when the step leaves
 *  `swivel` out: dancers turn on the ball (provisional). */
export const DEFAULT_SWIVEL_POINT: SwivelPoint = "ball";

/**
 * How far the middle of a foot (its position) moves as the foot, on the
 * floor, turns from pointing `before` to pointing `after` (compass
 * headings) about the point `about` (DanceStep.swivel). The pivot P lies
 * SWIVEL_POINT_AHEAD along the foot from its middle and stays put, so the
 * middle goes from P - k·before to P - k·after. Left out, the ball
 * (DEFAULT_SWIVEL_POINT); "middle" moves nothing.
 */
export function swivelShift(
  about: SwivelPoint | undefined,
  before: number,
  after: number,
): Point2D {
  const ahead = SWIVEL_POINT_AHEAD[about ?? DEFAULT_SWIVEL_POINT];
  const from = headingToUnitVector(before);
  const to = headingToUnitVector(after);
  return { x: ahead * (from.x - to.x), y: ahead * (from.y - to.y) };
}

/**
 * Whether the same partner's other foot is already on its way when the
 * step starts: a free foot set off on an earlier step (a `weight: false`
 * path overlapping the step before), still travelling. That foot isn't
 * standing, so the step neither swivels it with the body nor moves it
 * about its swivel point; its own path and pointing carry it.
 */
export function otherFootTravelling(
  step: DanceStep,
  steps: readonly DanceStep[],
): boolean {
  const start = step.beat - 1;
  return steps.some(
    (other) =>
      other.partner === step.partner &&
      other.foot !== step.foot &&
      other.beat - 1 < start - 1e-9 &&
      other.beat - 1 + other.duration > start + 1e-9,
  );
}

/**
 * How much of a step's time its standing foot spends on the floor, as a
 * share from 0 to 1: all of it, unless the same partner's next step on
 * that foot sets off before this one ends (a free foot moving off while
 * the body is still turning on the other), when it is the share up to
 * then. The standing foot swivels about the step's swivel point only
 * while it is on the floor; once it moves, its own step carries it.
 */
export function standingShare(step: DanceStep, steps: DanceStep[]): number {
  if (otherFootTravelling(step, steps)) return 0;
  const start = step.beat - 1;
  const end = start + step.duration;
  let share = 1;
  for (const other of steps) {
    if (other.partner !== step.partner || other.foot === step.foot) continue;
    const otherStart = other.beat - 1;
    if (otherStart >= start - 1e-9 && otherStart < end - 1e-9)
      share = Math.min(
        share,
        Math.max(0, (otherStart - start) / step.duration),
      );
  }
  return share;
}

/** Where a step's standing foot pivots as it swivels with the body:
 *  the step's `standingSwivel`, or else its `swivel` (DanceStep). */
export function standingSwivelPoint(
  step: Pick<DanceStep, "swivel" | "standingSwivel">,
): SwivelPoint | undefined {
  return step.standingSwivel ?? step.swivel;
}

/**
 * How far a standing foot has moved by `share` of a step (0 to 1, never
 * past standingShare) because it swivels with the body about `about`
 * (the step's swivel point): from pointing `directionBefore` to where
 * swivelStandingFoot has it with the body turned that share of the way
 * from `bodyBefore` to `bodyAfter` (the body turns evenly through the
 * step).
 */
export function standingSwivelShift(
  about: SwivelPoint | undefined,
  directionBefore: number,
  bodyBefore: number,
  bodyAfter: number,
  share: number,
): Point2D {
  const directionNow = swivelStandingFoot(
    directionBefore,
    bodyBefore,
    lerpAngleDegrees(bodyBefore, bodyAfter, share),
  );
  return swivelShift(about, directionBefore, directionNow);
}

/** Whether a step turns its own foot on the spot (a pivot, or "in
 *  place"): on the floor, without travelling. */
export function turnsOnTheSpot(step: DanceStep): boolean {
  return (
    step.contact !== "air" &&
    step.movement.type === "straight" &&
    step.movement.distance === 0
  );
}

/**
 * The most of a step's turn its body's arc takes when the step leaves
 * bodyArc out, in degrees: a step turning further than an eighth turns
 * the rest as a pivot over the foot. A step's turn doesn't say how much
 * of it is travel round a curve rather than pivot, and an arc taking the
 * whole of a half-turn pivot (the Weave's) swings the body far off its
 * feet. Provisional.
 */
export const DEFAULT_BODY_ARC_TURN = 45;

/** The turn a step's body arc takes (bodyArcOffset): all of the step's
 *  turn when the step asks for it (`whole`, bodyArc true), otherwise up
 *  to DEFAULT_BODY_ARC_TURN either way. */
export function defaultBodyArcTurn(turn: number, whole: boolean): number {
  return whole
    ? turn
    : Math.max(-DEFAULT_BODY_ARC_TURN, Math.min(DEFAULT_BODY_ARC_TURN, turn));
}

/**
 * How far a dancer's body is off the straight line from where a step
 * starts it (B0) to where it ends it (B1), `share` of the way along (0 to
 * 1), when the step asks for the body to travel round an arc
 * (DanceStep.bodyArc) while it turns `turn` degrees (clockwise
 * positive): `travel` is B1 - B0.
 *
 * Walking round a partner, the body goes round, as a walker turning a
 * corner does, instead of cutting straight across: a circular arc from
 * B0 to B1 whose direction turns with the body, through `turn` over the
 * whole way, so turning right it sets off left of the straight line and
 * bulges to that side, with the centre of the turn on the right. The
 * offset is that arc's point less the straight line's point at the same
 * share; it is nothing at both ends, so the body still starts and ends
 * the step exactly where the weighted feet put it. In
 * the complex plane (x, y as real and imaginary parts) the arc is
 * B0 + travel · (e^{iφs} - 1) / (e^{iφ} - 1), with φ the turn in
 * radians, anticlockwise positive (so a turn to the right is negative).
 */
export function bodyArcOffset(
  travel: Point2D,
  turn: number,
  share: number,
): Point2D {
  if (share <= 0 || share >= 1) return { x: 0, y: 0 };
  const phi = (-turn * Math.PI) / 180;
  const endX = Math.cos(phi) - 1,
    endY = Math.sin(phi);
  const endSize = endX * endX + endY * endY;
  if (Math.abs(phi) < 1e-9 || endSize < 1e-12) return { x: 0, y: 0 };
  const nowX = Math.cos(phi * share) - 1,
    nowY = Math.sin(phi * share);
  // g = now / end, as complex numbers; the offset is travel · (g - share).
  const gX = (nowX * endX + nowY * endY) / endSize - share;
  const gY = (nowY * endX - nowX * endY) / endSize;
  return {
    x: travel.x * gX - travel.y * gY,
    y: travel.x * gY + travel.y * gX,
  };
}
