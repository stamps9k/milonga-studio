/**
 * Continuous-time playback: a Figure's or Sequence's Pose at any
 * instant, not just at each step's boundary (what the scrubber and the
 * renderers need), and which steps are in progress.
 */

import {
  isFreeFootFollow,
  bodyHeadingBefore,
  turnsWithPartner,
} from "../overlap.mts";
import { applyTransform } from "../floor.mts";
import {
  addPoints,
  DEG_TO_RAD,
  angleBetweenDegrees,
  lerp,
  lerpAngleDegrees,
  headingToUnitVector,
  lerpPoint,
  normalizeDegrees,
  scalePoint,
  subPoints,
} from "../heading.mts";
import { footHeading, HEAD_NEUTRAL, UPRIGHT } from "../pose.mts";
import { bodyPosition } from "../weight.mts";
import type {
  HeadPose,
  PartnerPose,
  Point2D,
  Pose,
  UpperBodyLean,
} from "../pose.mts";
import type { FloorTransform } from "../sequence.mts";
import type { DanceStep, Figure, Foot, Partner } from "../step.mts";
import { stepPassings, stepPointAt } from "./passing.mts";
import {
  airborneExcursionAt,
  arcRouteSweep,
  movementEndpoint,
} from "./paths.mts";
import {
  figureDurationBeats,
  footPitchAt,
  POINTED_FOOT_DEGREES,
  risePhase,
  stepPhases,
  bodyArcOffset,
  defaultBodyArcTurn,
  otherFootTravelling,
  standingShare,
  standingSwivelPoint,
  standingSwivelShift,
  stepActionShare,
  stepBodyProgress,
  stepTimingStyle,
  stepTurnProgress,
  DEFAULT_TANGO_TIMING,
  tangoTimingKey,
  type TangoTiming,
  swivelShift,
  standingFootDirection,
  travellingFootTurn,
  turnsOnTheSpot,
} from "./timing.mts";
import { smoothTurnCurve } from "./turnRuns.mts";
import type { PoseOptions } from "./timing.mts";

interface FollowContext {
  free: Set<DanceStep>;
  frames: Map<DanceStep, number>;
  directions: Map<DanceStep, number>;
  pivots: Set<DanceStep>;
  /** Steps whose body arcs by default (turnsWithPartner). */
  arcs: Set<DanceStep>;
  /** Steps whose foot sets off early (earlySetOffs). */
  early: Map<DanceStep, EarlySetOff>;
  /** Steps whose foot arrives before the step ends, because the other
   *  foot sets off early then: the local beat it arrives (earlySetOffs). */
  arrivals: Map<DanceStep, number>;
  /** When each step's foot travels (local beats): early set-off and
   *  arrival, then a backward foot leading and a forward one following
   *  (footTravel). */
  travel: Map<string, Map<DanceStep, FootTravel>>;
}
const followContexts = new WeakMap<Figure, FollowContext>();

/**
 * Interpolated Pose at a continuous local-beat position within one
 * figure (see figureDurationBeats). While a foot swivels about its ball
 * or heel, the weight on it is over that point (swivelSupport).
 */
export function poseAtBeat(
  figure: Figure,
  localBeat: number,
  options: PoseOptions = {},
): Pose {
  const pose = supportedPoseAtBeat(figure, localBeat, options, true);
  // A step back leading or a step forward following (footTravel) moves
  // only the foot: the body keeps to the step's count. The body comes
  // from where the weight is between the feet, so while a foot is ahead
  // of or behind its count, the pose with the feet on their count says
  // where the body is, and the difference goes into the body offset.
  const travel = travelFor(figure, timingOf(options));
  const shifted = (["lead", "follow"] as const).filter((partner) =>
    figure.steps.some((step) => {
      if (step.partner !== partner) return false;
      const { from, to, count } = travel.get(step)!;
      return (
        (from !== count.from || to !== count.to) &&
        localBeat > Math.min(from, count.from) &&
        localBeat < Math.max(to, count.to)
      );
    }),
  );
  if (shifted.length === 0) return pose;
  const onCount = supportedPoseAtBeat(figure, localBeat, options, false);
  const result = { ...pose };
  for (const partner of shifted) {
    const gap = subPoints(
      bodyPosition(onCount[partner]),
      bodyPosition(pose[partner]),
    );
    if (Math.hypot(gap.x, gap.y) < 1e-12) continue;
    result[partner] = {
      ...pose[partner],
      bodyOffset: addPoints(pose[partner].bodyOffset ?? { x: 0, y: 0 }, gap),
    };
  }
  return result;
}

/** The pose with the feet on their footTravel timing (`led`) or on their
 *  count, and the weight on a swivelling foot over its swivel point
 *  (swivelSupport). */
function supportedPoseAtBeat(
  figure: Figure,
  localBeat: number,
  options: PoseOptions,
  led: boolean,
): Pose {
  const pose = footPoseAtBeat(figure, localBeat, options, { led });
  if (!swivelsMoveFeet(figure)) return pose;
  const supported = (partner: Partner): PartnerPose => {
    const before = pose[partner];
    let shift: Point2D = { x: 0, y: 0 };
    for (const foot of ["left", "right"] as const) {
      const ahead = swivelSupport(
        figure,
        partner,
        foot,
        localBeat,
        timingOf(options),
      );
      if (ahead === 0) continue;
      shift = addPoints(
        shift,
        scalePoint(
          headingToUnitVector(footHeading(before, foot)),
          ahead * before[foot].weight,
        ),
      );
    }
    if (Math.hypot(shift.x, shift.y) < 1e-12) return before;
    const offset = addPoints(before.bodyOffset ?? { x: 0, y: 0 }, shift);
    return { ...before, bodyOffset: offset };
  };
  return { lead: supported("lead"), follow: supported("follow") };
}

/** Poses at step boundaries, per figure, for swivelSupport: only
 *  completed steps matter there, so the options don't. */
const boundaryPoses = new WeakMap<Figure, Map<string, Pose>>();

function boundaryPose(
  figure: Figure,
  localBeat: number,
  timing: TangoTiming,
): Pose {
  let poses = boundaryPoses.get(figure);
  if (!poses) boundaryPoses.set(figure, (poses = new Map()));
  const key = `${localBeat};${tangoTimingKey(timing)}`;
  let pose = poses.get(key);
  // Without the early-turning feet: a foot already on its way isn't
  // swivelling where it stood.
  if (!pose)
    poses.set(
      key,
      (pose = footPoseAtBeat(
        figure,
        localBeat,
        { tangoTiming: timing },
        { earlyTurns: false },
      )),
    );
  return pose;
}

/** Whether any step of the figure turns a foot about a point other than
 *  its middle, which moves the foot (swivelShift). */
function swivelsMoveFeet(figure: Figure): boolean {
  return figure.steps.some((step) =>
    [step.swivel, standingSwivelPoint(step)].some((point) => {
      const shift = swivelShift(point, 0, 90);
      return Math.hypot(shift.x, shift.y) > 1e-12;
    }),
  );
}

/**
 * How far in front of the middle of a foot its weight bears at
 * `localBeat`, in metres along the way the foot points (negative:
 * behind). 0 except around a swivel.
 *
 * A foot turning on the floor about its ball or heel (DanceStep.swivel)
 * keeps that point still and swings the rest of the foot round it. A
 * dancer turning on the ball has their weight over the ball, so while a
 * foot swivels the weight on it bears on its swivel point
 * (SWIVEL_POINT_AHEAD in timing.mts). The body, the weighted average of
 * where the feet bear, then stays still while the foot turns under it,
 * where bearing on the middle would carry it round with the heel.
 *
 * The weight moves there and back gradually, so the body doesn't jump
 * as a swivel starts and ends: from the middle of the foot as the step
 * that puts it down begins, steadily onto the swivel point by the time
 * its first swivel starts, and back to the middle by the time the foot
 * sets off again (a pivot or an "in place" step turns the foot where it
 * stands, so doesn't count) or the figure ends; where there's no time
 * before or after the swivels for that, over the first half of the
 * first swivel or the second half of the last. A foot standing from the
 * start of the figure starts on its middle. So at every join, and
 * wherever a foot sets off, the weight is where it always was.
 *
 * A swivel is a step of the same partner during which the foot, down on
 * the floor, turns about a point other than its middle: the step's own
 * foot turning on the spot, or the other foot standing while the body
 * turns (standingShare: only while it stays down). Provisional: how
 * quickly a dancer moves their weight onto the ball isn't modelled.
 */
function swivelSupport(
  figure: Figure,
  partner: Partner,
  foot: Foot,
  localBeat: number,
  timing: TangoTiming,
): number {
  const own = figure.steps
    .filter((step) => step.partner === partner)
    .sort((a, b) => a.beat - b.beat);
  // A foot turning on the spot stays down, so doesn't set it off.
  const staysDown = (step: DanceStep) => turnsOnTheSpot(step);
  const moves = own.filter((step) => step.foot === foot && !staysDown(step));
  const startOf = (step: DanceStep) => step.beat - 1;
  // A step's action can end before its count does (stepActionShare).
  const actionOf = (step: DanceStep) =>
    step.duration *
    stepActionShare(stepTimingStyle(figure.style, step), step.duration, timing);
  const endOf = (step: DanceStep) => step.beat - 1 + actionOf(step);
  // The time from the start of the step that puts the foot down to when
  // it next sets off: the foot's weight leaves the middle and comes back
  // within it.
  const placing = [...moves]
    .reverse()
    .find((step) => startOf(step) < localBeat - 1e-12);
  const from = placing ? startOf(placing) : 0;
  const landed = placing ? endOf(placing) : 0;
  const next = moves.find(
    (step) => startOf(step) >= Math.max(landed, localBeat) - 1e-12,
  );
  const until = next ? startOf(next) : figureDurationBeats(figure);
  if (!(until > from)) return 0;

  const swivels = own.flatMap((step) => {
    const ownFoot = step.foot === foot;
    if (ownFoot ? !staysDown(step) : isFreeFootFollow(step, figure.steps))
      return [];
    // How far ahead of the middle the step's swivel point is: turning a
    // foot from north to south about it moves the middle twice that.
    const ahead =
      swivelShift(ownFoot ? step.swivel : standingSwivelPoint(step), 0, 180).y /
      2;
    if (Math.abs(ahead) < 1e-12) return [];
    const start = startOf(step);
    const end = ownFoot
      ? endOf(step)
      : start + actionOf(step) * standingShare(step, figure.steps);
    if (end <= Math.max(from, landed) + 1e-12 || start >= until - 1e-12)
      return [];
    // Only a swivel that turns the foot.
    const turned = Math.abs(
      angleBetweenDegrees(
        footHeading(boundaryPose(figure, start, timing)[partner], foot),
        footHeading(boundaryPose(figure, end, timing)[partner], foot),
      ),
    );
    return turned > 1e-9 ? [{ start, end, ahead }] : [];
  });
  if (swivels.length === 0) return 0;
  const first = swivels[0];
  const last = swivels[swivels.length - 1];
  // The weight is fully on the swivel point from `on` to `off`. Where a
  // swivel starts as the foot's step does, or lasts until the foot sets
  // off or the figure ends, the weight moves over its first or second
  // half instead.
  const on =
    first.start - from > 1e-9 ? first.start : (first.start + first.end) / 2;
  const off = until - last.end > 1e-9 ? last.end : (last.start + last.end) / 2;
  const share =
    localBeat < on
      ? Math.max(0, localBeat - from) / (on - from)
      : localBeat > off
        ? Math.max(0, until - localBeat) / (until - off)
        : 1;
  // Which swivel point: the swivel under way, else the nearest before.
  // Where one swivel turns the foot about a different point from the
  // swivel before it (the ball, then the heel), the weight moves from
  // one to the other between them, or over the first half of the later
  // swivel where they meet, so the body doesn't jump.
  let ahead = first.ahead;
  for (let k = 1; k < swivels.length; k++) {
    const before = swivels[k - 1];
    const now = swivels[k];
    const from = Math.min(before.end, now.start);
    const to = now.start - from > 1e-9 ? now.start : (now.start + now.end) / 2;
    if (localBeat >= to) {
      ahead = now.ahead;
      continue;
    }
    if (localBeat > from)
      ahead =
        before.ahead +
        ((now.ahead - before.ahead) * (localBeat - from)) / (to - from);
    break;
  }
  return ahead * Math.min(1, share);
}

/** Where a foot is and how its weight is spread, at a local beat, with
 *  the weight on each foot bearing on the middle of its footprint. */
function footPoseAtBeat(
  figure: Figure,
  localBeat: number,
  options: PoseOptions = {},
  {
    earlyTurns = true,
    led = true,
  }: { earlyTurns?: boolean; led?: boolean } = {},
): Pose {
  const context = followContext(figure);
  return foldPoseAtBeat(figure, localBeat, options, context, earlyTurns, led);
}

function foldPoseAtBeat(
  figure: Figure,
  localBeat: number,
  options: PoseOptions,
  context: FollowContext,
  earlyTurns = true,
  led = true,
): Pose {
  const easeFoot = options.footEasing ?? ((progress: number) => progress);
  const positions: Record<Partner, Record<Foot, Point2D>> = {
    lead: {
      left: figure.startPose.lead.left.position,
      right: figure.startPose.lead.right.position,
    },
    follow: {
      left: figure.startPose.follow.left.position,
      right: figure.startPose.follow.right.position,
    },
  };
  const weights: Record<Partner, Record<Foot, number>> = {
    lead: {
      left: figure.startPose.lead.left.weight,
      right: figure.startPose.lead.right.weight,
    },
    follow: {
      left: figure.startPose.follow.left.weight,
      right: figure.startPose.follow.right.weight,
    },
  };
  const orientations: Record<Partner, number> = {
    lead: figure.startPose.lead.orientation,
    follow: figure.startPose.follow.orientation,
  };
  const rises: Record<Partner, number> = {
    lead: figure.startPose.lead.rise,
    follow: figure.startPose.follow.rise,
  };
  const bodyOffsets: Record<Partner, Point2D> = {
    lead: figure.startPose.lead.bodyOffset ?? { x: 0, y: 0 },
    follow: figure.startPose.follow.bodyOffset ?? { x: 0, y: 0 },
  };
  const chestTurns: Record<Partner, number> = {
    lead: figure.startPose.lead.chestTurn ?? 0,
    follow: figure.startPose.follow.chestTurn ?? 0,
  };
  // The upper body's lean, carried and blended like the chest turn.
  const leans: Record<Partner, UpperBodyLean> = {
    lead: figure.startPose.lead.lean ?? UPRIGHT,
    follow: figure.startPose.follow.lean ?? UPRIGHT,
  };
  // The head's turn and tilt, carried and blended the same way.
  const heads: Record<Partner, HeadPose> = {
    lead: figure.startPose.lead.head ?? HEAD_NEUTRAL,
    follow: figure.startPose.follow.head ?? HEAD_NEUTRAL,
  };
  // How far each foot is tipped (footPitchAt): only a foot partway
  // through a step with footwork is.
  const pitches: Record<Partner, Record<Foot, number>> = {
    lead: { left: 0, right: 0 },
    follow: { left: 0, right: 0 },
  };
  // How far each foot is pointed (DanceStep.pointed): from the step that
  // points it until its next step, which lowers it again.
  const points: Record<Partner, Record<Foot, number>> = {
    lead: { left: 0, right: 0 },
    follow: { left: 0, right: 0 },
  };
  /** A foot's point partway through `step` on it: rising to the full
   *  point as a pointed step's foot travels; lowering as the next step's
   *  weight comes onto it (as it travels, for a step without weight). */
  const pointDuring = (
    step: DanceStep,
    footProgress: number,
    weightProgress: number,
  ): number => {
    const before = points[step.partner][step.foot];
    if (step.pointed) return lerp(before, POINTED_FOOT_DEGREES, footProgress);
    return before * (1 - (step.weight > 0 ? weightProgress : footProgress));
  };
  // Which way each foot points. A stepping foot turns to the step's
  // footDirection (the body's facing when it has none); the other foot
  // swivels with the body or holds (swivelStandingFoot).
  const directions: Record<Partner, Record<Foot, number>> = {
    lead: {
      left: footHeading(figure.startPose.lead, "left"),
      right: footHeading(figure.startPose.lead, "right"),
    },
    follow: {
      left: footHeading(figure.startPose.follow, "left"),
      right: footHeading(figure.startPose.follow, "right"),
    },
  };

  const orderedSteps: DanceStep[] = [...figure.steps].sort(
    (a, b) => a.beat - b.beat,
  );
  const timing = timingOf(options);
  const passings = stepPassings(figure, timing);
  // How far each body is off the straight line between steps because a
  // step takes it round an arc (DanceStep.bodyArc, bodyArcOffset); added
  // to bodyOffset.
  const bodyArcs: Record<Partner, Point2D> = {
    lead: { x: 0, y: 0 },
    follow: { x: 0, y: 0 },
  };
  const activeFreeDirections: {
    partner: Partner;
    foot: Foot;
    direction: number;
  }[] = [];
  // How far a step's foot turns from the way it points now to where it
  // lands (travellingFootTurn): with the body, which turns from its
  // facing now to the step's, through the end of the step before for a
  // foot setting off early (early.frame), plus the foot's own swing
  // relative to the body. Before the step starts the foot's direction
  // and the body's facing still change with the step before, so this is
  // worked out afresh each time, and comes to the same turn either side
  // of the step's start.
  const footTurn = (step: DanceStep): number => {
    const early = context.early.get(step);
    const body = orientations[step.partner];
    const bodyTurn =
      early && localBeat <= step.beat - 1
        ? angleBetweenDegrees(body, early.frame) +
          angleBetweenDegrees(early.frame, step.orientation)
        : angleBetweenDegrees(body, step.orientation);
    return travellingFootTurn(
      body,
      directions[step.partner][step.foot],
      bodyTurn,
      step.orientation,
      step.footDirection ?? step.orientation,
    );
  };

  for (const step of orderedSteps) {
    const stepStart = step.beat - 1;
    const stepEnd = stepStart + step.duration;
    const otherFoot: Foot = step.foot === "left" ? "right" : "left";
    const free = context.free.has(step);
    // An overlapping arc uses the body frame at its own start, not the
    // frame partway through the supporting action at the queried time.
    const movementFrame = free
      ? context.frames.get(step)!
      : orientations[step.partner];

    if (localBeat >= stepEnd) {
      // Fully complete by the queried time -- commit its result and
      // move on to whatever comes next. An airborne step has returned
      // to where it started, so its position is left unchanged; its
      // weight (normally 0, putting all weight on the standing foot),
      // orientation and rise still apply.
      if (step.contact !== "air") {
        positions[step.partner][step.foot] = movementEndpoint(
          positions[step.partner][step.foot],
          movementFrame,
          step.movement,
        );
      }
      points[step.partner][step.foot] = step.pointed ? POINTED_FOOT_DEGREES : 0;
      if (free) {
        directions[step.partner][step.foot] =
          step.footDirection ?? step.orientation;
        continue;
      }
      weights[step.partner][step.foot] = step.weight;
      weights[step.partner][otherFoot] = 1 - step.weight;
      // A foot turning on the floor about its ball or heel (step.swivel)
      // moves its middle: the standing foot for as long as it stays down
      // (standingShare), and the step's own foot when it turns on the
      // spot.
      if (!step.twist)
        positions[step.partner][otherFoot] = addPoints(
          positions[step.partner][otherFoot],
          standingSwivelShift(
            standingSwivelPoint(step),
            directions[step.partner][otherFoot],
            orientations[step.partner],
            step.orientation,
            standingShare(step, figure.steps),
          ),
        );
      if (!otherFootTravelling(step, figure.steps))
        directions[step.partner][otherFoot] = standingFootDirection(
          step,
          figure.steps,
          directions[step.partner][otherFoot],
          orientations[step.partner],
          step.orientation,
          1,
        );
      if (turnsOnTheSpot(step))
        positions[step.partner][step.foot] = addPoints(
          positions[step.partner][step.foot],
          swivelShift(
            step.swivel,
            directions[step.partner][step.foot],
            step.footDirection ?? step.orientation,
          ),
        );
      directions[step.partner][step.foot] =
        step.footDirection ?? step.orientation;
      orientations[step.partner] = step.orientation;
      rises[step.partner] = step.rise;
      bodyOffsets[step.partner] = step.bodyOffset ?? { x: 0, y: 0 };
      chestTurns[step.partner] = step.chestTurn ?? 0;
      leans[step.partner] = step.lean ?? UPRIGHT;
      heads[step.partner] = step.head ?? HEAD_NEUTRAL;
      continue;
    }

    // A foot setting off early (earlySetOffs) is already on its way along
    // this step's path before the step's own count, from where it rests.
    const early = context.early.get(step);
    // The foot travels from when it sets off to when it arrives (footTravel):
    // sooner than the step's own start and end where the feet hand over
    // early, and a little sooner or later again for a step back or forward.
    const travel = travelFor(figure, timing).get(step)!;
    const { from: footStart, to: footEnd } = led ? travel : travel.count;
    if (localBeat <= stepStart && early && localBeat > footStart) {
      const q = (localBeat - footStart) / (footEnd - footStart);
      const travelled = easeFoot(stepPhases(step, q).foot);
      positions[step.partner][step.foot] = stepPointAt(
        positions[step.partner][step.foot],
        early.frame,
        step.movement,
        travelled,
        passings.get(step),
      );
      // It turns as it travels, as it goes on to once the step starts.
      if (earlyTurns)
        directions[step.partner][step.foot] = normalizeDegrees(
          directions[step.partner][step.foot] + footTurn(step) * travelled,
        );
      continue;
    }
    if (localBeat <= stepStart) {
      // This step hasn't started yet -- leave it alone. Steps are only
      // sorted by beat, so a *different* foot/partner's step can share
      // this same beat (a normal case: both partners usually step on
      // the same count), so later entries still need checking rather
      // than assuming everything after this one is also in the future.
      continue;
    }

    // In progress: interpolate this one step, then keep going -- a
    // simultaneous step for the other partner (or a foot's later step)
    // can still need processing at this same localBeat.
    // The step's action (stepActionShare) may take only the first part
    // of its count; it then holds. The body's facing keeps to the
    // action (turnProgress); the rest of the body may settle a little
    // longer (stepBodyProgress).
    // In a run of smooth turning steps the facing follows the run's
    // curve, so the turning speed changes smoothly across the steps.
    const turnProgress =
      smoothTurnCurve(figure, step)?.(localBeat - stepStart) ??
      stepTurnProgress(
        stepTimingStyle(figure.style, step),
        localBeat - stepStart,
        step.duration,
        timing,
      );
    const progress = stepBodyProgress(
      stepTimingStyle(figure.style, step),
      localBeat - stepStart,
      step.duration,
      timing,
    );
    // The foot's travel runs from when it sets off to when it arrives
    // (footStart, footEnd); the weight keeps the step's own count.
    const { weight: weightProgress } = stepPhases(step, progress);
    const footPhase = stepPhases(
      step,
      Math.min(1, Math.max(0, (localBeat - footStart) / (footEnd - footStart))),
    ).foot;
    // A free-foot arc matching its stationary supporting pivot must turn
    // with the body; separate foot easing would pull it out of CBMP.
    const footProgress = context.pivots.has(step)
      ? footPhase
      : easeFoot(footPhase);
    if (
      (step.bodyArc === true ||
        (step.bodyArc === undefined && context.arcs.has(step))) &&
      !free &&
      step.contact !== "air"
    ) {
      // From where the weighted feet had the body to where they will
      // have it, round the arc the body turns along, the weight's share
      // of the way.
      const start = positions[step.partner][step.foot];
      const other = positions[step.partner][otherFoot];
      const end = movementEndpoint(start, movementFrame, step.movement);
      const before = weights[step.partner][step.foot];
      const travel = {
        x:
          (step.weight - before) * (end.x - other.x) +
          before * (end.x - start.x),
        y:
          (step.weight - before) * (end.y - other.y) +
          before * (end.y - start.y),
      };
      bodyArcs[step.partner] = addPoints(
        bodyArcs[step.partner],
        bodyArcOffset(
          travel,
          defaultBodyArcTurn(
            angleBetweenDegrees(orientations[step.partner], step.orientation),
            step.bodyArc === true,
          ),
          weightProgress,
        ),
      );
    }
    const routeStart = positions[step.partner][step.foot];
    positions[step.partner][step.foot] =
      step.contact === "air"
        ? airborneExcursionAt(
            positions[step.partner][step.foot],
            movementFrame,
            step.movement,
            footProgress,
          )
        : stepPointAt(
            positions[step.partner][step.foot],
            movementFrame,
            step.movement,
            footProgress,
            passings.get(step),
          );
    if (free) {
      let initial = context.directions.get(step);
      if (initial === undefined) {
        // The supporting foot may already be turning when the free foot
        // sets off. Resolve its actual direction at that instant once.
        // Recursive lookbacks strictly decrease the action's start time.
        initial = footHeading(
          foldPoseAtBeat(figure, stepStart, options, context)[step.partner],
          step.foot,
        );
        context.directions.set(step, initial);
      }
      activeFreeDirections.push({
        partner: step.partner,
        foot: step.foot,
        direction: lerpAngleDegrees(
          initial,
          step.footDirection ?? step.orientation,
          footProgress,
        ),
      });
      pitches[step.partner][step.foot] = footPitchAt(step, footProgress);
      points[step.partner][step.foot] = pointDuring(
        step,
        footProgress,
        footProgress,
      );
      continue;
    }
    weights[step.partner][step.foot] = lerp(
      weights[step.partner][step.foot],
      step.weight,
      weightProgress,
    );
    weights[step.partner][otherFoot] = 1 - weights[step.partner][step.foot];
    if (
      step.steadyBody !== false &&
      step.contact !== "air" &&
      footProgress < 1
    ) {
      // A foot carries little weight until it lands, so the body
      // (DanceStep.steadyBody) shouldn't swing out with the stepping
      // foot's curve or passing route. Where the body would be had the
      // foot gone straight to where it lands (the same weight, on the
      // straight line's point) is the target; the weight is retimed so
      // the body, still the weighted average of the feet, comes as near
      // it as the line between the feet allows. Support and body stay
      // together (the balance check's support lean), and the weight
      // still ends where the step puts it, since a landed foot is on the
      // line. A finished step changes nothing.
      const end = movementEndpoint(routeStart, movementFrame, step.movement);
      const share = weights[step.partner][step.foot];
      const standing = positions[step.partner][otherFoot];
      const across = subPoints(positions[step.partner][step.foot], standing);
      const target = subPoints(
        lerpPoint(standing, lerpPoint(routeStart, end, footProgress), share),
        standing,
      );
      const length2 = across.x * across.x + across.y * across.y;
      if (length2 > 1e-12) {
        const retimed = Math.min(
          1,
          Math.max(0, (target.x * across.x + target.y * across.y) / length2),
        );
        weights[step.partner][step.foot] = retimed;
        weights[step.partner][otherFoot] = 1 - retimed;
      }
    }
    const bodyNow = lerpAngleDegrees(
      orientations[step.partner],
      step.orientation,
      turnProgress,
    );
    if (!step.twist)
      positions[step.partner][otherFoot] = addPoints(
        positions[step.partner][otherFoot],
        standingSwivelShift(
          standingSwivelPoint(step),
          directions[step.partner][otherFoot],
          orientations[step.partner],
          step.orientation,
          Math.min(turnProgress, standingShare(step, figure.steps)),
        ),
      );
    if (!otherFootTravelling(step, figure.steps))
      directions[step.partner][otherFoot] = standingFootDirection(
        step,
        figure.steps,
        directions[step.partner][otherFoot],
        orientations[step.partner],
        bodyNow,
        footProgress,
      );
    // The stepping foot turns as it travels, with the body (footTurn),
    // arriving pointed when it lands.
    const directionNow = normalizeDegrees(
      directions[step.partner][step.foot] + footTurn(step) * footProgress,
    );
    if (turnsOnTheSpot(step))
      positions[step.partner][step.foot] = addPoints(
        positions[step.partner][step.foot],
        swivelShift(
          step.swivel,
          directions[step.partner][step.foot],
          directionNow,
        ),
      );
    directions[step.partner][step.foot] = directionNow;
    orientations[step.partner] = bodyNow;
    rises[step.partner] = lerp(
      rises[step.partner],
      step.rise,
      risePhase(step, progress),
    );
    bodyOffsets[step.partner] = lerpPoint(
      bodyOffsets[step.partner],
      step.bodyOffset ?? { x: 0, y: 0 },
      progress,
    );
    chestTurns[step.partner] = lerp(
      chestTurns[step.partner],
      step.chestTurn ?? 0,
      progress,
    );
    leans[step.partner] = {
      forward: lerp(
        leans[step.partner].forward,
        step.lean?.forward ?? 0,
        progress,
      ),
      right: lerp(leans[step.partner].right, step.lean?.right ?? 0, progress),
    };
    heads[step.partner] = {
      turn: lerp(heads[step.partner].turn, step.head?.turn ?? 0, progress),
      tilt: lerp(heads[step.partner].tilt, step.head?.tilt ?? 0, progress),
    };
    pitches[step.partner][step.foot] = footPitchAt(step, footProgress);
    points[step.partner][step.foot] = pointDuring(
      step,
      footProgress,
      weightProgress,
    );
  }

  // Later-starting supporting actions must not swivel a free foot which
  // is already following its own path. They still own all body motion.
  for (const free of activeFreeDirections)
    directions[free.partner][free.foot] = free.direction;

  // A foot's direction is only given when it differs from the body's
  // facing (see FootState.direction), so poses of figures that never
  // point a foot are unchanged.
  const footState = (partner: Partner, foot: Foot) => {
    const direction = directions[partner][foot];
    const pointed =
      Math.abs(angleBetweenDegrees(orientations[partner], direction)) > 1e-9;
    const pitch = pitches[partner][foot];
    const point = points[partner][foot];
    return {
      position: positions[partner][foot],
      weight: weights[partner][foot],
      ...(pointed ? { direction } : {}),
      ...(Math.abs(pitch) > 1e-9 ? { pitch } : {}),
      ...(point > 1e-9 ? { point } : {}),
    };
  };
  const buildPartnerPose = (partner: Partner): PartnerPose => ({
    left: footState(partner, "left"),
    right: footState(partner, "right"),
    orientation: orientations[partner],
    rise: rises[partner],
    ...((offset) =>
      Math.hypot(offset.x, offset.y) > 1e-12 ? { bodyOffset: offset } : {})(
      addPoints(bodyOffsets[partner], bodyArcs[partner]),
    ),
    ...(Math.abs(chestTurns[partner]) > 1e-9
      ? { chestTurn: chestTurns[partner] }
      : {}),
    ...(Math.abs(leans[partner].forward) > 1e-9 ||
    Math.abs(leans[partner].right) > 1e-9
      ? { lean: leans[partner] }
      : {}),
    ...(Math.abs(heads[partner].turn) > 1e-9 ||
    Math.abs(heads[partner].tilt) > 1e-9
      ? { head: heads[partner] }
      : {}),
  });

  return { lead: buildPartnerPose("lead"), follow: buildPartnerPose("follow") };
}

/** The figure's per-step playback facts (free-foot follows, frames,
 *  pivots, arcs, early set-offs), worked out once per figure. */
function followContext(figure: Figure): FollowContext {
  let context = followContexts.get(figure);
  if (!context) {
    const free = new Set(
      figure.steps.filter((step) => isFreeFootFollow(step, figure.steps)),
    );
    context = {
      free,
      frames: new Map(),
      directions: new Map(),
      pivots: new Set(),
      arcs: new Set(
        figure.steps.filter((step) =>
          turnsWithPartner(step, figure.steps, figure.startPose),
        ),
      ),
      early: new Map(),
      arrivals: new Map(),
      travel: new Map(),
    };
    if (free.size) {
      for (const step of figure.steps)
        context.frames.set(
          step,
          bodyHeadingBefore(step, figure.steps, figure.startPose),
        );
    }
    const frames = context.frames;
    for (const step of free) {
      const arc = step.movement;
      if (arc.type !== "arc") continue;
      const sweep = arcRouteSweep(arc);
      if (
        figure.steps.some(
          (driver) =>
            driver.partner === step.partner &&
            driver.foot !== step.foot &&
            driver.weight > 0 &&
            driver.movement.type === "straight" &&
            driver.movement.distance === 0 &&
            Math.abs(driver.beat - step.beat) < 1e-9 &&
            Math.abs(driver.duration - step.duration) < 1e-9 &&
            Math.abs(
              angleBetweenDegrees(frames.get(driver)!, driver.orientation) -
                sweep,
            ) < 1e-8,
        )
      )
        context.pivots.add(step);
    }
    const { early, arrivals } = earlySetOffs(figure, context.free);
    context.early = early;
    context.arrivals = arrivals;
    followContexts.set(figure, context);
  }
  return context;
}

/** The tango timing a pose is drawn with (PoseOptions). */
function timingOf(options: PoseOptions): TangoTiming {
  return options.tangoTiming ?? DEFAULT_TANGO_TIMING;
}

/** When each step's foot travels (footTravel) with `timing`, worked out
 *  once per figure and timing. */
function travelFor(
  figure: Figure,
  timing: TangoTiming,
): Map<DanceStep, FootTravel> {
  const context = followContext(figure);
  const key = tangoTimingKey(timing);
  let travel = context.travel.get(key);
  if (!travel)
    context.travel.set(key, (travel = footTravel(figure, context, timing)));
  return travel;
}

/**
 * The local beats over which each step's foot travels on the floor, in
 * the order of `figure.steps`. That is the step's own count unless the
 * foot sets off early (from the last quarter of the step that released
 * it) or arrives early (as the other foot sets off early on the next
 * step); see earlySetOffs. The weight, turn and body still change over
 * the step's own count, so this is only about the foot: a check that
 * asks which feet are moving, or which step a moving foot belongs to,
 * should use it rather than the count.
 */
export function footTravelSpans(
  figure: Figure,
  timing: TangoTiming = DEFAULT_TANGO_TIMING,
): { from: number; to: number }[] {
  const travel = travelFor(figure, timing);
  return figure.steps.map((step) => {
    const { from, to } = travel.get(step)!;
    return { from, to };
  });
}

/** When a step's foot travels, in local beats (footTravel), and when it
 *  would on its count, without a step back leading or a step forward
 *  following (`count`). */
interface FootTravel {
  from: number;
  to: number;
  count: { from: number; to: number };
}

/**
 * How much of a foot's travel a step back leads by and a step forward
 * follows by, as a share of that travel. Provisional (owner's estimate,
 * 2026-12-09): technique books give the order but no figure.
 */
export const STEP_LEAD_SHARE = 0.1;

/**
 * Within this many degrees of the dancer's facing (or of straight back),
 * a step counts as forward (or back) for STEP_LEAD_SHARE; anything in
 * between, a diagonal or side step, keeps its timing. Provisional: at 60°
 * the Natural Twist Turn's diagonal side step (51° off his facing) counted
 * as forward and was held back into her curving foot.
 */
const STEP_LEAD_CONE = 45;

/**
 * When each step's foot travels, in local beats. It starts from the
 * step's own count, moved earlier where the foot sets off early and its
 * end earlier where the foot arrives as the other sets off (earlySetOffs).
 *
 * Then a step back leads and a step forward follows. A backward walk
 * starts with the leg, swinging back from the hip before the body goes
 * with it; a forward walk starts with the body, and the foot follows. So
 * where one partner steps back as the other steps forward into the space
 * (the Box Turns, a walk in closed hold), the retreating foot is a little
 * ahead and the advancing one doesn't overtake it. A back step's foot
 * finishes its travel STEP_LEAD_SHARE of it sooner; a forward step's foot
 * starts that much later. Neither moves a landing or the body: poseAtBeat
 * keeps the body where it would be with the feet on their count, through
 * the body offset, so a forward step's body moves before its foot and a
 * back step's foot goes before its body. Both stay inside the span the
 * foot had, so a dancer's two feet still slide one at a time.
 *
 * Forward and back are the way from where the foot sets off to where it
 * lands, against the dancer's facing as the step starts, within
 * STEP_LEAD_CONE. Side steps, steps on the spot (under 5 cm), airborne
 * steps and free-foot moves under another step keep their timing, and so
 * do curved routes (arcs, "around the front" and the like): those are
 * drawn round the standing foot as it swivels over the step's count, so
 * a curved foot arriving early would land before the standing foot had
 * turned out of its way.
 */
function footTravel(
  figure: Figure,
  context: Pick<FollowContext, "free" | "pivots" | "early" | "arrivals">,
  timing: TangoTiming,
): Map<DanceStep, FootTravel> {
  const travel = new Map<DanceStep, FootTravel>();
  const cone = Math.cos(STEP_LEAD_CONE * DEG_TO_RAD);
  for (const step of figure.steps) {
    const count = {
      from: context.early.get(step)?.from ?? step.beat - 1,
      to: context.arrivals.get(step) ?? step.beat - 1 + step.duration,
    };
    let { from, to } = count;
    if (
      !context.free.has(step) &&
      !context.pivots.has(step) &&
      step.contact !== "air" &&
      step.movement.type === "straight"
    ) {
      const frame = bodyHeadingBefore(step, figure.steps, figure.startPose);
      const chord = movementEndpoint({ x: 0, y: 0 }, frame, step.movement);
      const length = Math.hypot(chord.x, chord.y);
      if (length > 0.05) {
        const facing = headingToUnitVector(frame);
        const along = (chord.x * facing.x + chord.y * facing.y) / length;
        const lead = STEP_LEAD_SHARE * (to - from);
        if (along <= -cone) to -= lead;
        else if (along >= cone) from += lead;
      }
    }
    // Where the step's action takes only part of its count
    // (stepActionShare), its foot's timing shrinks towards the step's
    // start by the same share, early set-off and lead included.
    const share = stepActionShare(
      stepTimingStyle(figure.style, step),
      step.duration,
      timing,
    );
    const start = step.beat - 1;
    const act = (beat: number) => start + (beat - start) * share;
    travel.set(step, {
      from: act(from),
      to: act(to),
      count: { from: act(count.from), to: act(count.to) },
    });
  }
  return travel;
}

interface EarlySetOff {
  /** The local beat at which the foot sets off. */
  from: number;
  /** The body facing the step's movement is measured in: where the step
   *  before leaves it. */
  frame: number;
}

/**
 * How early a released foot sets off on its next step, as a share of the
 * step that takes the weight off it (DanceStep.earlySetOff). Provisional
 * (owner's choice): a foot doesn't wait, fully extended, for its own
 * count once the weight has left it; as the weight arrives on the other
 * foot it starts to draw in (the front foot of a back step, heel on the
 * floor) or come through (the back foot of a forward step). A quarter is
 * when the foot carries little weight, so it barely moves the body.
 */
const EARLY_SET_OFF_SHARE = 0.25;

/**
 * The steps whose foot sets off early, and when. A step qualifies when it
 * moves its foot on the floor (not "in place", not airborne, not a free
 * foot moving under a weighted step), doesn't say `earlySetOff: false`,
 * and starts as the same dancer's step on the other foot ends having
 * taken all the weight, with nothing else moving its foot in between.
 * Its foot then travels the step's own path, from the same place to the
 * same landing, over a span that starts that step's last quarter sooner;
 * its weight, turn and body still change over the step's own count. Held
 * feet (a check, a corté) don't move until a step moves them, so they
 * stay where they are.
 *
 * The step before, which released the foot, then has its own foot arrive
 * (stop) as the released foot sets off (arrivals), so a dancer's two feet
 * don't slide at once: the foot is placed, the weight goes on taking it
 * over until the count, and only then does the other foot leave.
 * Provisional, the owner's rule.
 */
function earlySetOffs(
  figure: Figure,
  free: Set<DanceStep>,
): { early: Map<DanceStep, EarlySetOff>; arrivals: Map<DanceStep, number> } {
  const early = new Map<DanceStep, EarlySetOff>();
  const arrivals = new Map<DanceStep, number>();
  const steps = figure.steps;
  for (const step of steps) {
    if (step.earlySetOff === false || free.has(step) || step.contact === "air")
      continue;
    const movement = step.movement;
    if (movement.type === "straight" && movement.distance === 0) continue;
    const start = step.beat - 1;
    const released = steps.find(
      (before) =>
        before.partner === step.partner &&
        before.foot !== step.foot &&
        !free.has(before) &&
        before.contact !== "air" &&
        before.weight === 1 &&
        Math.abs(before.beat - 1 + before.duration - start) < 1e-9,
    );
    if (!released) continue;
    const movedBetween = steps.some(
      (other) =>
        other !== step &&
        other.partner === step.partner &&
        other.foot === step.foot &&
        other.beat > released.beat - 1e-9 &&
        other.beat < step.beat - 1e-9,
    );
    if (movedBetween) continue;
    const from = start - EARLY_SET_OFF_SHARE * released.duration;
    early.set(step, { from, frame: released.orientation });
    arrivals.set(released, from);
  }
  return { early, arrivals };
}

/** Total beats for a whole Sequence: each entry's figure played end to
 *  end, back to back. */
export function sequenceDurationBeats(entries: { figure: Figure }[]): number {
  return entries.reduce(
    (total, entry) => total + figureDurationBeats(entry.figure),
    0,
  );
}

interface LocatedEntry<E extends { figure: Figure }> {
  entry: E;
  /** Position of `entry` in the entries array. */
  index: number;
  /** globalBeat translated into that entry's own [0, figureDurationBeats]
   *  range, already clamped. */
  localBeat: number;
}

/** Which entry a globalBeat falls into, and its beat translated into
 *  that entry's own local range -- the shared delegation logic behind
 *  both sequencePoseAtBeat and sequenceCurrentStepsAtBeat, so the two
 *  can't disagree about which entry/localBeat is "current". */
function locateEntry<E extends { figure: Figure }>(
  entries: E[],
  globalBeat: number,
): LocatedEntry<E> | null {
  if (entries.length === 0) return null;

  let elapsed = 0;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const duration = figureDurationBeats(entry.figure);
    const isLast = i === entries.length - 1;

    if (globalBeat < elapsed + duration || isLast) {
      const localBeat = Math.min(Math.max(globalBeat - elapsed, 0), duration);
      return { entry, index: i, localBeat };
    }
    elapsed += duration;
  }

  // Unreachable: the loop above always returns by its last iteration
  // (isLast becomes true), given entries.length > 0 was checked above.
  throw new Error("locateEntry: unreachable");
}

/** Where one entry sits on a sequence's beat timeline. */
export interface EntrySpan {
  /** Global beat where the entry's figure starts. */
  startBeat: number;
  /** Global beat where it ends (startBeat + the figure's duration). */
  endBeat: number;
}

/**
 * Each entry's [startBeat, endBeat) span on the sequence's beat
 * timeline, in order. Entries play back to back, so each span starts
 * where the previous one ends; a zero-length figure gets an empty span.
 * Used to divide a scrubber into one segment per figure.
 */
export function sequenceEntrySpans(entries: { figure: Figure }[]): EntrySpan[] {
  let elapsed = 0;
  return entries.map((entry) => {
    const startBeat = elapsed;
    elapsed += figureDurationBeats(entry.figure);
    return { startBeat, endBeat: elapsed };
  });
}

/**
 * Index of the entry that is current at `globalBeat` -- the same one
 * sequencePoseAtBeat and sequenceCurrentStepsAtBeat use, so anything
 * highlighting "the current figure" agrees with what's drawn. A beat
 * exactly on a boundary belongs to the entry starting there; zero-length
 * entries are never current (except as the last entry); positions past
 * either end clamp to the first or last entry. Null for an empty
 * sequence.
 */
export function sequenceEntryIndexAtBeat(
  entries: { figure: Figure }[],
  globalBeat: number,
): number | null {
  return locateEntry(entries, globalBeat)?.index ?? null;
}

/**
 * Interpolated Pose at a continuous position along a whole Sequence, in
 * floor space (already placed by whichever entry's transform is
 * current). 0 is the very start; sequenceDurationBeats(entries) is the
 * very end. Null if there are no entries yet.
 */
export function sequencePoseAtBeat(
  entries: { figure: Figure; transform: FloorTransform }[],
  globalBeat: number,
  options: PoseOptions = {},
): Pose | null {
  const located = locateEntry(entries, globalBeat);
  if (located === null) return null;

  return applyTransform(
    located.entry.transform,
    poseAtBeat(located.entry.figure, located.localBeat, options),
  );
}

/** Each partner's most recently *started* step as of `localBeat` --
 *  whichever is currently in progress, or the last one to have
 *  completed if nothing's in progress right now. Steps are grouped by
 *  partner (not "one active step" for the whole figure) because both
 *  partners normally step at once, and can be doing different things
 *  with different durations. Null for a partner that hasn't taken a
 *  step yet at this point in the figure. */
export function currentStepsAtBeat(
  figure: Figure,
  localBeat: number,
): Record<Partner, DanceStep | null> {
  const current: Record<Partner, DanceStep | null> = {
    lead: null,
    follow: null,
  };

  const orderedSteps: DanceStep[] = [...figure.steps].sort(
    (a, b) => a.beat - b.beat,
  );

  for (const step of orderedSteps) {
    const stepStart = step.beat - 1;
    if (localBeat < stepStart) continue; // hasn't started yet
    // Started (in progress or since completed) -- later-sorted steps
    // for the same partner correctly overwrite this as localBeat
    // advances past them in turn.
    current[step.partner] = step;
  }

  return current;
}

export interface ActiveStepInfo {
  figureId: string;
  figureName: string;
  steps: Record<Partner, DanceStep | null>;
}

/** Sequence-level version of currentStepsAtBeat: which entry globalBeat
 *  falls into (see locateEntry), and each partner's current step within
 *  it. Null if there are no entries yet. */
export function sequenceCurrentStepsAtBeat(
  entries: { figure: Figure; transform: FloorTransform }[],
  globalBeat: number,
): ActiveStepInfo | null {
  const located = locateEntry(entries, globalBeat);
  if (located === null) return null;

  return {
    figureId: located.entry.figure.id,
    figureName: located.entry.figure.name,
    steps: currentStepsAtBeat(located.entry.figure, located.localBeat),
  };
}
