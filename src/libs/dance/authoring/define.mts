/**
 * defineFigure: works out the starting weight, then folds a figure
 * definition's rows into the model's steps and poses and checks them.
 */

import {
  stepOverlapError,
  isFreeFootFollow,
  bodyHeadingBefore,
} from "../overlap.mts";
import { figureDurationBeats, poseAtBeat } from "../fold.mts";
import {
  addPoints,
  angleBetweenDegrees,
  normalizeDegrees,
  rotatePoint,
  scalePoint,
  subPoints,
} from "../heading.mts";
import { footHeading, HEAD_NEUTRAL, UPRIGHT } from "../pose.mts";
import { bodyPosition } from "../weight.mts";
import type { PartnerPose, Point2D, Pose } from "../pose.mts";
import type {
  DanceStep,
  Figure,
  FigurePositions,
  Foot,
  Partner,
  TimeSignature,
} from "../step.mts";
import { checkExpectedEnd, checkFeet, checkHold } from "./checks.mts";
import { routeAutoPaths } from "./autoPath.mts";
import { placeForSwivels } from "./swivelLandings.mts";
import { DIRECTION_DEGREES, FigureError } from "./definition.mts";
import type {
  AuthoredFigure,
  FigureDefinition,
  StepRow,
} from "./definition.mts";
import {
  TURN_CENTRE_FRACTION,
  applyMove,
  chooseFoot,
  defaultLabel,
  defaultTurnCentre,
  mirrorName,
  moveTo,
  movesOfRow,
  turnDegrees,
} from "./moves.mts";
import type { PartnerState } from "./moves.mts";
import {
  FOOT,
  HOLD_SHAPES,
  OTHER,
  holdForStyle,
  stancePose,
} from "./stances.mts";
import type { StanceName } from "./stances.mts";

function parseTime(time: string, name: string): TimeSignature {
  const match = /^(\d+)\/(\d+)$/.exec(time);
  if (!match) throw new FigureError(`${name}: time must look like "3/4"`);
  return { beatsPerMeasure: Number(match[1]), beatUnit: Number(match[2]) };
}

/** How far a body may end from where the stance it ends in has it, in
 *  metres: 1 mm, for rounded values. */
const END_BODY_TOLERANCE = 1e-3;

/** Who stands on which foot before a stance's first step, when the step
 *  doesn't say: in closed hold the lead is on his right (stepping off
 *  the left) and the follow on her left; in crossed promenade each is
 *  on the crossed foot, which is how a whisk ends. */
const DEFAULT_STANDING: Record<StanceName, Record<Partner, Foot>> = {
  closed: { lead: "right", follow: "left" },
  "crossed promenade": { lead: "left", follow: "right" },
  "promenade apart": { lead: "left", follow: "right" },
  "tango promenade": { lead: "right", follow: "left" },
  "narrow tango promenade": { lead: "right", follow: "left" },
  "contra check": { lead: "left", follow: "right" },
  "spin turn finish": { lead: "left", follow: "right" },
  "wing finish": { lead: "right", follow: "left" },
  "walking stride": { lead: "left", follow: "right" },
  cruzada: { lead: "right", follow: "left" },
};

/** Which foot each partner stands on at the start, worked out from
 *  their first step: a travelling step uses the free foot, so the
 *  partner stands on the other one; a pivot is on the standing foot. A
 *  partner with no foot given on their first step starts standing on
 *  the usual foot: the lead on his right, the follow on her left. */
function inferStanding(
  rows: StepRow[],
  name: string,
  stance: StanceName,
): Record<Partner, Foot> {
  const defaults = DEFAULT_STANDING[stance];
  const standing: Partial<Record<Partner, Foot>> = {};
  for (const [index, row] of rows.entries()) {
    for (const { partner, move } of movesOfRow(
      row,
      `${name}, step ${index + 1}`,
    )) {
      if (standing[partner]) continue;
      let foot: Foot | undefined = move.foot ? FOOT[move.foot] : undefined;
      if (row.both !== undefined && partner === "follow" && row.foot) {
        foot = OTHER[FOOT[row.foot]];
      }
      if (foot === undefined) {
        // Nothing to infer from: the stance's usual starting weight.
        standing[partner] = defaults[partner];
      } else {
        standing[partner] = move.go === "pivot" ? foot : OTHER[foot];
      }
    }
    if (standing.lead && standing.follow) break;
  }
  return {
    lead: standing.lead ?? defaults.lead,
    follow: standing.follow ?? defaults.follow,
  };
}

/**
 * Turns a dancer-level description into the model's figure data. Throws
 * a FigureError naming the figure and step on any inconsistency.
 */
export function defineFigure(definition: FigureDefinition): AuthoredFigure {
  const { name } = definition;
  const timeSignature = parseTime(definition.time, name);
  const rows = definition.steps;
  if (rows.length === 0) throw new FigureError(`${name}: has no steps`);

  const usesBeat = rows.some((row) => row.beat !== undefined);
  const usesLength = rows.some((row) => row.length !== undefined);
  if (usesBeat && usesLength) {
    throw new FigureError(
      `${name}: use either \`beat\` or \`length\` for every step, not a mix`,
    );
  }
  rows.forEach((row, index) => {
    if (row.beat === undefined && row.length === undefined) {
      throw new FigureError(
        `${name}, step ${index + 1}: needs a \`beat\` or a \`length\``,
      );
    }
  });

  const start = definition.start ?? "closed";
  // Ballroom tango dances in its own, more compact hold (see TANGO_HOLD):
  // its stances, closes and hold check use that hold's shape.
  const hold = holdForStyle(definition.style);
  const holdShape = HOLD_SHAPES[hold];
  const startPose = stancePose(start, inferStanding(rows, name, start), hold);
  const state: Record<Partner, PartnerState> = {
    lead: {
      position: {
        left: startPose.lead.left.position,
        right: startPose.lead.right.position,
      },
      weight: {
        left: startPose.lead.left.weight,
        right: startPose.lead.right.weight,
      },
      orientation: startPose.lead.orientation,
      direction: {
        left: footHeading(startPose.lead, "left"),
        right: footHeading(startPose.lead, "right"),
      },
    },
    follow: {
      position: {
        left: startPose.follow.left.position,
        right: startPose.follow.right.position,
      },
      weight: {
        left: startPose.follow.left.weight,
        right: startPose.follow.right.weight,
      },
      orientation: startPose.follow.orientation,
      direction: {
        left: footHeading(startPose.follow, "left"),
        right: footHeading(startPose.follow, "right"),
      },
    },
  };

  // A turn on a mirrored close: the couple's bodies turn on the close,
  // but the feet were already placed for it on the step before.
  //
  // In hold each partner's weight is a fixed offset from the other's,
  // turned with the couple. A close only moves each body 10 cm sideways
  // (from the standing foot to the middle of the feet), so if the couple
  // were exactly in hold before the close, turning the bodies an eighth
  // on it would leave the follow about 30 cm out of place. Ballroom
  // charts have the bodies keep turning through the close (a natural
  // turn's "1/8 between 2 and 3") while the feet close normally, which
  // works because the step before already placed the feet for the whole
  // turn. So the close's turn is carried back into the previous
  // mirrored travelling step's foot placement (the couple's rotation
  // round its turning centre), while each body still turns only by its
  // own step's `turn`: after the close the couple is exactly in hold,
  // facing the way the whole turn leads. Owner's choice (option A,
  // 2026-11-17).
  const carriedTurn: number[] = rows.map(() => 0);
  rows.forEach((row, index) => {
    if (
      row.both !== "close" ||
      row.turn === undefined ||
      turnDegrees(row.turn) === 0
    ) {
      return;
    }
    const previous = rows[index - 1];
    const travelling =
      previous?.both !== undefined &&
      previous.air !== true &&
      previous.both !== "close" &&
      previous.both !== "in place" &&
      previous.both !== "pivot";
    if (!travelling) {
      throw new FigureError(
        `${name}, step ${index + 1}: with \`both\`, a turn on a close needs the step before it to be a mirrored (\`both\`) travelling step, which places the feet for the turn the close finishes`,
      );
    }
    carriedTurn[index - 1] = turnDegrees(row.turn);
  });

  // In hold the lead's left foot pairs with the follow's right, and his
  // right with her left (each is in front of the other). A mirrored
  // turning step only moves one pair, so the other pair is left in the
  // relation the couple had when it last moved. pairFacing records, per
  // pair (keyed by the lead's foot), the lead's facing that pair was
  // last placed for, and a mirrored travelling step turns its pair by
  // everything since: the turn so far, not just its own. Without this a
  // turn spread over consecutive steps (begun on count 1, say) leaves
  // the couple short of the hold by the earlier steps' turn. (2026-11-17)
  const pairFacing: Record<Foot, number> = {
    left: startPose.lead.orientation,
    right: startPose.lead.orientation,
  };

  // Resolve every move in row order, tracking each partner's state so
  // later steps know which foot is free, where "close" lands, etc.
  const slow = definition.slow ?? 2;
  let clock = 0; // S/Q style: beats elapsed (0-based)
  let previousBeat = -Infinity;
  const resolved: {
    step: Omit<DanceStep, "id" | "beat" | "duration">;
    start: number; // 0-based beat
    length?: number;
    frame: number;
    /** For checkFeet: whether the step crosses the feet on purpose, and
     *  which row it came from ("step 2"). */
    cross: boolean;
    where: string;
    /** For checkHold: the row (0-based) the step came from. */
    row: number;
    /** Written with `path: "auto"`: routed by routeAutoPaths. */
    auto: boolean;
    /** Written with `settle: true`: placed for its swivels like a
     *  landing (placeForSwivels). */
    settle: boolean;
  }[] = [];

  // Turning `both` weight changes in place and pivots: the feet stay
  // where they stand and the bodies turn round the couple's centre above
  // them once the feet are placed (turningWeightChange). A weight change
  // is a twist (its feet keep pointing where they were); in a pivot each
  // dancer turns on the ball of the pivot foot.
  const coupleTurns: {
    row: number;
    degrees: number;
    t: number;
    twist: boolean;
  }[] = [];

  rows.forEach((row, index) => {
    const where = `${name}, step ${index + 1}`;
    for (const duration of [
      row.duration,
      typeof row.lead === "object" && "go" in row.lead
        ? row.lead.duration
        : undefined,
      typeof row.follow === "object" && "go" in row.follow
        ? row.follow.duration
        : undefined,
    ]) {
      if (
        duration !== undefined &&
        (!(duration > 0) ||
          !Number.isFinite(duration) ||
          row.length !== undefined)
      )
        throw new FigureError(
          `${where}: duration requires a positive number of beats and beat timing`,
        );
    }
    let start: number;
    let length: number | undefined;
    if (row.length !== undefined) {
      start = clock;
      length = row.length === "S" ? slow : slow / 2;
      clock += length;
    } else {
      const beat = row.beat!;
      if (!(beat >= 1)) throw new FigureError(`${where}: beats count from 1`);
      if (beat < previousBeat) {
        throw new FigureError(`${where}: steps must be listed in beat order`);
      }
      previousBeat = beat;
      start = beat - 1;
    }

    if (row.turnCentre !== undefined) {
      if (row.both === undefined) {
        throw new FigureError(
          `${where}: \`turnCentre\` only goes with \`both\`; with \`lead\` and \`follow\` written separately, each step already says where that partner goes`,
        );
      }
      if (
        (row.turn === undefined || turnDegrees(row.turn) === 0) &&
        carriedTurn[index] === 0
      ) {
        throw new FigureError(
          `${where}: \`turnCentre\` needs a \`turn\` on the row (or a turning close after it)`,
        );
      }
      if (row.air === true) {
        throw new FigureError(
          `${where}: \`turnCentre\` can't go on an airborne step, which doesn't move the couple`,
        );
      }
    }

    let leadFoot: Foot | undefined;
    // Where each partner's moving foot lands on a travelling `both` row,
    // worked out together when the lead's step is reached (see below).
    let targets: Record<Partner, Point2D> | undefined;
    for (const { partner, move, label } of movesOfRow(row, where)) {
      let explicit: Foot | undefined = move.foot ? FOOT[move.foot] : undefined;
      if (row.both !== undefined && partner === "follow") {
        explicit = leadFoot ? OTHER[leadFoot] : undefined;
      }
      const foot = chooseFoot(
        move,
        state[partner],
        explicit,
        `${where} (${partner})`,
      );
      if (partner === "lead") leadFoot = foot;

      // With `both`, the partners keep their places in the hold: the
      // couple moves and turns as one, round a turning centre.
      //
      // Take the point C a fraction t of the way from the lead's moving
      // foot to the follow's (t = 0, 1 or 1/2 for a centre of "lead",
      // "follow" or "between"). C makes the step as written: it moves by
      // the lead's written displacement d. The couple turns round C by
      // the step's turn R, so each moving foot P lands at
      //
      //   C + d + R(P - C).
      //
      // With t = 0 the lead's foot lands exactly where his step says
      // and the follow swings round him; with t = 1 her foot lands where
      // the mirror of his step says (the same floor displacement) and
      // he swings round her. Whoever is further from C travels further:
      // the outside of the turn. Without a turn R does nothing and both
      // simply take the written step, the plain mirror, whatever the
      // centre.
      //
      // Airborne steps don't place a foot, so they keep the plain
      // mirror: the same floor direction as the lead.
      let partnerMove = move;
      const travels =
        typeof move.go === "number" || move.go in DIRECTION_DEGREES;
      if (
        row.both !== undefined &&
        partner === "lead" &&
        travels &&
        move.air !== true
      ) {
        const leadFrom = state.lead.position[foot];
        const followFrom = state.follow.position[OTHER[foot]];
        // Where the written step would put his foot, without changing
        // his state yet.
        const scratch = structuredClone(state.lead);
        applyMove("lead", move, foot, scratch, label, where, holdShape);
        const displacement = subPoints(scratch.position[foot], leadFrom);
        const centre = row.turnCentre ?? defaultTurnCentre(move);
        const t = TURN_CENTRE_FRACTION[centre];
        const pivot = addPoints(
          leadFrom,
          scalePoint(subPoints(followFrom, leadFrom), t),
        );
        // The couple's facing the feet land for: after this step's own
        // turn, plus any the next close carries back (carriedTurn). The
        // pair turns from the facing it was last placed for
        // (pairFacing), which is this step's starting facing unless an
        // earlier mirrored step turned the couple while this pair stood.
        const placedFor =
          state.lead.orientation + turnDegrees(move.turn) + carriedTurn[index];
        const degrees =
          turnDegrees(move.turn) +
          carriedTurn[index] +
          angleBetweenDegrees(pairFacing[foot], state.lead.orientation);
        pairFacing[foot] = placedFor;
        const land = (from: Point2D) =>
          addPoints(
            addPoints(pivot, displacement),
            rotatePoint(subPoints(from, pivot), degrees),
          );
        targets = { lead: land(leadFrom), follow: land(followFrom) };
        if (t !== 0 && degrees !== 0) {
          partnerMove = moveTo(
            move,
            leadFrom,
            targets.lead,
            state.lead.orientation,
          );
        }
      }
      if (row.both !== undefined && partner === "follow" && travels) {
        if (targets) {
          partnerMove = moveTo(
            move,
            state.follow.position[foot],
            targets.follow,
            state.follow.orientation,
          );
        } else {
          const leadRelative =
            typeof move.go === "number"
              ? move.go
              : DIRECTION_DEGREES[move.go as keyof typeof DIRECTION_DEGREES];
          const absolute =
            state.lead.orientation - turnDegrees(move.turn) + leadRelative;
          partnerMove = {
            ...move,
            go: normalizeDegrees(absolute - state.follow.orientation),
          };
        }
      }
      // A turning `both` pivot turns the couple like a turning weight
      // change in place: each dancer turns on the ball of their pivot
      // foot, which stays where it stands, and the bodies go round the
      // couple's centre above the feet by the step's turn
      // (turningWeightChange below). The feet aren't placed for the
      // turn, so their pairs owe it afterwards (pairFacing), as after a
      // weight change.
      if (
        row.both === "pivot" &&
        move.turn !== undefined &&
        turnDegrees(move.turn) !== 0 &&
        partner === "lead"
      )
        coupleTurns.push({
          row: index,
          degrees: turnDegrees(move.turn),
          t: TURN_CENTRE_FRACTION[row.turnCentre ?? "between"],
          twist: false,
        });
      const freeFollow =
        partnerMove.weight === false || partnerMove.weight === 0;
      const followsSupport =
        freeFollow &&
        resolved.some(
          (e) =>
            e.step.partner === partner &&
            e.step.foot !== foot &&
            e.step.weight > 0 &&
            e.length !== undefined &&
            e.start + e.length > start + 1e-9,
        );
      const savedFacing = state[partner].orientation,
        savedWeight = { ...state[partner].weight },
        savedDirection = { ...state[partner].direction };
      const step = applyMove(
        partner,
        partnerMove,
        foot,
        state[partner],
        label,
        `${where} (${partner})`,
        holdShape,
      );
      if (followsSupport) {
        state[partner].orientation = savedFacing;
        state[partner].weight = savedWeight;
        // A free foot following another step doesn't turn the body, so
        // the standing foot doesn't swivel for it.
        state[partner].direction[OTHER[foot]] = savedDirection[OTHER[foot]];
      }
      if (partnerMove !== move && !label) {
        // Describe the step in the dancer's own terms, as written (the
        // follow's as the mirror of the lead's), not as the worked-out
        // direction in degrees.
        step.label = defaultLabel(
          partner === "follow" ? mirrorName(move.go) : move.go,
          move.turn,
          move.air === true,
        );
      }
      resolved.push({
        step,
        frame: savedFacing,
        start,
        length: partnerMove.duration ?? length,
        cross: partnerMove.cross === true,
        where: `step ${index + 1}`,
        row: index,
        auto: partnerMove.path === "auto",
        settle: partnerMove.settle === true,
      });
      // Any other step that places a foot (a close, separately written
      // steps) leaves its pair in whatever relation the steps give; it
      // counts as placed for the lead's facing now.
      const travelledBoth =
        row.both !== undefined && travels && move.air !== true;
      if (
        !travelledBoth &&
        move.go !== "pivot" &&
        move.go !== "in place" &&
        move.air !== true
      ) {
        const pairKey = partner === "lead" ? foot : OTHER[foot];
        pairFacing[pairKey] = state.lead.orientation;
      }
    }
    if (
      row.both === "in place" &&
      row.turn !== undefined &&
      turnDegrees(row.turn) !== 0
    )
      coupleTurns.push({
        row: index,
        degrees: turnDegrees(row.turn),
        t: TURN_CENTRE_FRACTION[row.turnCentre ?? "between"],
        twist: true,
      });
  });

  // Beat style: each step lasts until the same partner's next step, and
  // the last one until the end of its measure.
  const bpm = timeSignature.beatsPerMeasure;
  let steps: Omit<DanceStep, "id">[] = resolved.map((entry, index) => {
    let duration = entry.length;
    if (duration === undefined) {
      const next = resolved
        .slice(index + 1)
        .find(
          (other) =>
            other.step.partner === entry.step.partner &&
            other.start > entry.start,
        );
      duration = next
        ? next.start - entry.start
        : (Math.floor(entry.start / bpm) + 1) * bpm - entry.start;
    }
    return { ...entry.step, beat: entry.start + 1, duration };
  });

  const overlapError = stepOverlapError(steps);
  if (overlapError) throw new FigureError(`${name}: ${overlapError}`);

  // Rows resolve relative directions in the preceding row's final frame.
  // An overlapping arc is stored relative to its actual start-time frame,
  // preserving Movement.arc.setOff's runtime contract.
  steps = steps.map((step, index) =>
    isFreeFootFollow(step, steps) && step.movement.type === "arc"
      ? {
          ...step,
          movement: {
            ...step.movement,
            setOff:
              (step.movement.setOff ?? 0) +
              resolved[index].frame -
              bodyHeadingBefore(step, steps, startPose),
          },
        }
      : step,
  );

  // Bend the `path: "auto"` steps, now that every step's timing is
  // known (a route avoids the feet standing while it's under way).
  const figureOf = (candidate: Omit<DanceStep, "id">[]): Figure => ({
    id: "authored",
    name,
    style: definition.style,
    timeSignature,
    steps: candidate.map((step, index) => ({ ...step, id: String(index + 1) })),
    startPose,
    endPose: startPose,
  });
  const autos = resolved.flatMap((entry, index) => {
    if (!entry.auto) return [];
    if (isFreeFootFollow(steps[index], steps)) {
      throw new FigureError(
        `${name}, ${entry.where} (${entry.step.partner}): "auto" is for a step that takes weight, not a free foot following another step`,
      );
    }
    return [
      {
        index,
        facing: entry.frame,
        where: `${entry.where} (${entry.step.partner})`,
      },
    ];
  });
  const settles = new Set(
    resolved.flatMap((entry, index) => (entry.settle ? [index] : [])),
  );
  // Automatic routes are chosen on the figure as it will play, with the
  // feet placed for their swivels, so they steer round the standing feet
  // where those really are.
  if (autos.length > 0)
    steps = routeAutoPaths(
      name,
      (candidate) =>
        figureOf(placeForSwivels(name, figureOf, candidate, settles)),
      steps,
      autos,
    );
  // A turning weight change in place is a twist: its feet keep pointing
  // where they were (DanceStep.twist), so it puts no swivel into the
  // placement below.
  for (const change of coupleTurns) {
    if (!change.twist) continue; // a pivot turns its feet
    const indices = resolved.flatMap((entry, index) =>
      entry.row === change.row ? [index] : [],
    );
    const from = Math.min(...indices.map((i) => steps[i].beat - 1));
    const pose = poseAtBeat(figureOf(steps), from);
    steps = steps.map((step, index) =>
      indices.includes(index)
        ? {
            ...step,
            twist: true as const,
            footDirection: footHeading(pose[step.partner], step.foot),
          }
        : step,
    );
  }
  // Put each foot down short of where the file puts it by the swivels
  // it then stands through, so it comes to rest there.
  steps = placeForSwivels(name, figureOf, steps, settles);
  for (const change of coupleTurns)
    steps = turningWeightChange(
      steps,
      resolved.flatMap((entry, index) =>
        entry.row === change.row ? [index] : [],
      ),
      startPose,
      timeSignature,
      definition.style,
      change.degrees,
      change.t,
    );

  const figure: Figure = {
    id: "authored",
    name,
    style: definition.style,
    timeSignature,
    steps: steps.map((step, index) => ({ ...step, id: String(index + 1) })),
    startPose,
    endPose: startPose,
  };
  const endPose = poseAtBeat(figure, figureDurationBeats(figure));
  // A figure ends with each body over its feet, each upper body turned from
  // the hips, leaning, and with its head turned, as the stance it ends in has it, since that stance is where the next figure starts:
  // anything else would snap the chest round at the join. Every stance
  // is square except where it says otherwise (the contra check), and a
  // figure that doesn't name its end stance must end square.
  const expected =
    definition.expectEnd && "stance" in definition.expectEnd
      ? stancePose(
          definition.expectEnd.stance,
          { lead: "left", follow: "right" },
          hold,
        )
      : undefined;
  for (const partner of ["lead", "follow"] as const) {
    const actual = endPose[partner].chestTurn ?? 0;
    const wanted = expected?.[partner].chestTurn ?? 0;
    if (Math.abs(actual - wanted) > 1e-6) {
      throw new FigureError(
        wanted === 0
          ? `${name}: the ${partner}'s chest is still turned ${Number(actual.toFixed(3))}° from the hips at the end; the last step that moves the body must leave "chest" out, so the figure ends square like the stance the next figure starts from`
          : `${name}: the ${partner}'s chest ends turned ${Number(actual.toFixed(3))}° from the hips, but the ${definition.expectEnd && "stance" in definition.expectEnd ? definition.expectEnd.stance : ""} stance it ends in has it turned ${wanted}°`,
      );
    }
    // And the body's place over the feet (bodyOffset), measured in the
    // dancer's own facing: a pelvis still shifted at the end would jump
    // back over the feet as the next figure starts from the stance. Only
    // where the end stance is named: a figure ending in exact foot
    // positions may stop partway through a turn that holds the body off
    // its feet.
    const shiftOf = (pose: PartnerPose | undefined) =>
      rotatePoint(
        pose?.bodyOffset ?? { x: 0, y: 0 },
        -(pose?.orientation ?? 0),
      );
    const shifted = shiftOf(endPose[partner]);
    const wantedShift = shiftOf(expected?.[partner]);
    if (
      expected &&
      Math.hypot(shifted.x - wantedShift.x, shifted.y - wantedShift.y) >
        END_BODY_TOLERANCE
    ) {
      throw new FigureError(
        `${name}: the ${partner}'s body ends ${shifted.y.toFixed(3)} forward and ${shifted.x.toFixed(3)} right of the feet that carry it, but the stance it ends in has ${wantedShift.y.toFixed(3)} and ${wantedShift.x.toFixed(3)}, so it would jump as the next figure starts; the last step that moves the body must leave "bodyOffset" as that stance has it (leave it out to end over the feet)`,
      );
    }
    // The same for the lean: every stance is upright for now.
    const leant = endPose[partner].lean ?? UPRIGHT;
    const wantedLean = expected?.[partner].lean ?? UPRIGHT;
    if (
      Math.abs(leant.forward - wantedLean.forward) > 1e-6 ||
      Math.abs(leant.right - wantedLean.right) > 1e-6
    ) {
      throw new FigureError(
        `${name}: the ${partner}'s upper body ends leaning ${Number(leant.forward.toFixed(3))}° forward and ${Number(leant.right.toFixed(3))}° right, but the stance it ends in has ${wantedLean.forward}° and ${wantedLean.right}°; the last step that moves the body must lean as that stance does (leave "lean" out to end upright)`,
      );
    }
    // And the head: every stance faces it the way the chest does,
    // upright, unless it says otherwise.
    const head = endPose[partner].head ?? HEAD_NEUTRAL;
    const wantedHead = expected?.[partner].head ?? HEAD_NEUTRAL;
    if (
      Math.abs(head.turn - wantedHead.turn) > 1e-6 ||
      Math.abs(head.tilt - wantedHead.tilt) > 1e-6
    ) {
      throw new FigureError(
        `${name}: the ${partner}'s head ends turned ${Number(head.turn.toFixed(3))}° and tilted ${Number(head.tilt.toFixed(3))}°, but the stance it ends in has ${wantedHead.turn}° and ${wantedHead.tilt}°; the last step that moves the body must set "head" as that stance does (leave it out to end facing the chest, upright)`,
      );
    }
  }

  checkFeet(
    name,
    figure,
    resolved.map(({ cross, where }) => ({ cross, where })),
    start === "crossed promenade" ||
      start === "contra check" ||
      start === "wing finish" ||
      start === "cruzada",
    new Set(definition.skipChecks ?? []),
  );

  if (!(definition.skipChecks ?? []).includes("hold")) {
    // When each row has finished: the latest end of its steps.
    const rowEnds = new Map<number, number>();
    steps.forEach((step, index) => {
      const { row } = resolved[index];
      const end = step.beat - 1 + step.duration;
      rowEnds.set(row, Math.max(rowEnds.get(row) ?? 0, end));
    });
    checkHold(
      name,
      figure,
      rowEnds,
      carriedTurn,
      rows.map((row) => row.hold),
      hold,
    );
  }

  if (definition.expectEnd) {
    checkExpectedEnd(name, definition.expectEnd, endPose, hold);
  }
  if (definition.expectBeats !== undefined) {
    const beats = figureDurationBeats(figure);
    if (Math.abs(beats - definition.expectBeats) > 1e-9) {
      throw new FigureError(
        `${name}: the steps last ${beats} beats, but expectBeats says ${definition.expectBeats}`,
      );
    }
  }

  return {
    name,
    style: definition.style,
    syllabus: definition.syllabus ?? [],
    timeSignature,
    startPose,
    endPose,
    steps,
    ...figureSummary(definition, start, startPose, steps),
  };
}

/**
 * How far the lead turns over `steps`, in degrees, positive to the right:
 * the change in his facing from each of his steps to the next, each taken
 * the nearest way round, added up. Adding step by step keeps whole and
 * part turns beyond a half (a 5/8 turn reads 225, not -135), as long as
 * no single step turns more than half a turn.
 */
export function leadTurnDegrees(
  steps: readonly Pick<DanceStep, "partner" | "orientation">[],
  startOrientation: number,
): number {
  let facing = startOrientation;
  let total = 0;
  for (const step of steps) {
    if (step.partner !== "lead") continue;
    total += ((((step.orientation - facing) % 360) + 540) % 360) - 180;
    facing = step.orientation;
  }
  return Number(total.toFixed(6));
}

/**
 * The figure's named start and end positions and the lead's turn, for
 * describing it to people (Figure.positions, Figure.turn). An `expectEnd`
 * with a stance names the end position (the checks have just verified
 * it); a figure ending in exact foot positions has no named end. The turn
 * is the change in the lead's facing (leadTurnDegrees), the way a dancer
 * judges a turn, rather than `expectEnd.turned`, which turns the end
 * stance's frame: a promenade stance faces the lead an eighth away from
 * that frame, so the two differ for figures starting or ending in one.
 */
function figureSummary(
  definition: FigureDefinition,
  start: StanceName,
  startPose: Pose,
  steps: readonly Pick<DanceStep, "partner" | "orientation">[],
): { positions: FigurePositions; turn: number } {
  const end = definition.expectEnd;
  return {
    positions: end && "stance" in end ? { start, end: end.stance } : { start },
    turn: leadTurnDegrees(steps, startPose.lead.orientation),
  };
}

/**
 * A couple turn on the spot: a turning `both` weight change in place or
 * pivot. The feet stay where they stand and the turn is made above them,
 * in the knees, hips and shoulders (owner's description of how both are
 * danced). A weight change in place (a rock with turn, such as the Rock
 * Turn's "weight fwd to RF" with 1/8 to the right) is a twist
 * (DanceStep.twist, set before placeForSwivels): its feet keep pointing
 * where they were and follow on the next step. In a pivot each dancer
 * turns on the ball of the pivot foot, as in any pivot. Over the two
 * partners either turns the couple round a shared
 * centre, so each body moves a little off its feet. With B each body
 * where the step begins, C0 the centre then (the row's turnCentre share
 * of the way from his body to hers), and C the centre where the step,
 * over the feet, takes it, each body ends at
 *
 *   C + R(B - C0),
 *
 * R turning by the step's turn. The difference from where the feet alone
 * put the body is added to the step's body offset, so the partners stay
 * in hold, and any offset the row writes moves the body on from there.
 * Worked out from the figure's poses once the feet are
 * placed for their swivels (placeForSwivels moves them a few centimetres).
 * The feet are not placed for the turn, so their pairs still owe it
 * (pairFacing): the next mirrored travelling step places them for the
 * couple's facing. Provisional: how far a body may sit off its feet isn't
 * limited here; the balance checks judge it.
 */
function turningWeightChange(
  steps: Omit<DanceStep, "id">[],
  indices: number[],
  startPose: Figure["startPose"],
  timeSignature: TimeSignature,
  style: string,
  degrees: number,
  t: number,
): Omit<DanceStep, "id">[] {
  const figure: Figure = {
    id: "weight change",
    name: "weight change",
    style,
    timeSignature,
    // Without the row's own body offsets: the turn is worked out from
    // where the feet alone put the bodies, and a written offset then
    // moves the body on from where the turn puts it.
    steps: steps.map((step, index) => ({
      ...step,
      id: String(index + 1),
      ...(indices.includes(index) ? { bodyOffset: undefined } : {}),
    })),
    startPose,
    endPose: startPose,
  };
  const from = Math.min(...indices.map((i) => steps[i].beat - 1));
  const to = Math.max(
    ...indices.map((i) => steps[i].beat - 1 + steps[i].duration),
  );
  const bodies = (beat: number) => {
    const pose = poseAtBeat(figure, beat);
    return { lead: bodyPosition(pose.lead), follow: bodyPosition(pose.follow) };
  };
  const centre = (b: Record<Partner, Point2D>) =>
    addPoints(b.lead, scalePoint(subPoints(b.follow, b.lead), t));
  const before = bodies(from);
  const after = bodies(to);
  const result = [...steps];
  for (const i of indices) {
    const partner = steps[i].partner;
    const target = addPoints(
      centre(after),
      rotatePoint(subPoints(before[partner], centre(before)), degrees),
    );
    result[i] = {
      ...steps[i],
      bodyOffset: addPoints(
        steps[i].bodyOffset ?? { x: 0, y: 0 },
        subPoints(target, after[partner]),
      ),
    };
  }
  return result;
}
