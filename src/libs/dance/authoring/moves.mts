/**
 * Turning a figure definition's rows into model steps: resolving
 * offsets and turns, mirroring `both` rows round the turning centre,
 * choosing the moving foot, building curved paths and default labels,
 * and applying each move to a partner's state.
 */

import {
  DEG_TO_RAD,
  RAD_TO_DEG,
  addPoints,
  headingToUnitVector,
  normalizeDegrees,
  rotatePoint,
  scalePoint,
  subPoints,
} from "../heading.mts";
import {
  DEFAULT_SWIVEL_POINT,
  FOOTPRINT_LENGTH,
  SWIVEL_POINT_AHEAD,
  swivelStandingFoot,
} from "../fold.mts";
import type { Point2D } from "../pose.mts";
import type { DanceStep, Foot, Movement, Partner } from "../step.mts";
import { DIRECTION_DEGREES, FigureError } from "./definition.mts";
import type {
  Action,
  CurvedPath,
  MoveOptions,
  Offset,
  PartnerMove,
  StepRow,
  Turn,
  TurnAmount,
  TurnCentre,
} from "./definition.mts";
import { HOLD_SHAPES, OTHER, STANCE_WIDTH, isDrawnBack } from "./stances.mts";
import type { HoldShape } from "./stances.mts";

/** An action other than an offset: what a move holds once any offset
 *  has been turned into a direction and distance (resolveOffset). */
type PlainAction = Exclude<Action, Offset>;

/** A partner's move once any offset has been resolved. */
type PlainMove = Omit<PartnerMove, "go"> & { go: PlainAction };

function isOffset(action: unknown): action is Offset {
  return typeof action === "object" && action !== null;
}

/** An offset as a direction and distance, the form the rest of
 *  defineFigure works with. Compass convention: 0 is forward, 90 is
 *  right. */
function offsetMove(
  offset: Offset,
  move: MoveOptions,
  where: string,
): { go: number; by: number } {
  if (move.by !== undefined) {
    throw new FigureError(
      `${where}: a step written as { forward, right } finds its own distance, so it doesn't take \`by\``,
    );
  }
  const forward = offset.forward ?? 0;
  const right = offset.right ?? 0;
  const by = Math.hypot(forward, right);
  if (by < 1e-12) {
    throw new FigureError(
      `${where}: { forward, right } doesn't move the foot; use "in place" for a weight change`,
    );
  }
  return {
    go: normalizeDegrees(Math.atan2(right, forward) * RAD_TO_DEG),
    by,
  };
}

/** The move with any offset turned into a direction and `by`. */
function resolveOffset(move: PartnerMove, where: string): PlainMove {
  return isOffset(move.go)
    ? { ...move, ...offsetMove(move.go, move, where) }
    : { ...move, go: move.go };
}

/** "0.9 forward, 0.2 right", for default labels. */
function describeOffset(offset: Offset): string {
  const metres = (value: number) => Number(Math.abs(value).toFixed(3));
  const parts: string[] = [];
  const forward = offset.forward ?? 0;
  const right = offset.right ?? 0;
  if (forward !== 0) {
    parts.push(`${metres(forward)} ${forward > 0 ? "forward" : "back"}`);
  }
  if (right !== 0) {
    parts.push(`${metres(right)} ${right > 0 ? "right" : "left"}`);
  }
  return parts.join(", ");
}

/** The size of a turn amount as a fraction of a full turn. Assumes the
 *  amount has been validated (see parseFigureDefinition). */
function turnFraction(amount: TurnAmount): number {
  if (typeof amount === "number") return amount;
  const [numerator, denominator] = amount.split("/").map(Number);
  return numerator / denominator;
}

/** The furthest a step may turn the chest from the hips ("chest"), in
 *  degrees either way: a quarter turn, about as far as a dancer's spine
 *  twists with the hips and feet facing along the line of travel and the
 *  shoulders square to a partner beside them. Provisional. */
export const MAX_CHEST_TURN = 90;

/** The furthest a step may lean the upper body from upright ("lean"),
 *  in degrees either way, forward/back and sideways each: well past a
 *  contra check's or a sway's few degrees, short of a dramatic dip.
 *  Provisional. */
export const MAX_LEAN = 30;

/** The furthest a step may turn the head from the chest ("head.turn"),
 *  in degrees either way: about as far as a neck turns. Provisional. */
export const MAX_HEAD_TURN = 90;

/** The furthest a step may tip the head forward or back on the neck
 *  ("head.tilt"), in degrees either way. Provisional. */
export const MAX_HEAD_TILT = 30;

export function turnDegrees(turn: Turn | undefined): number {
  if (turn === undefined) return 0;
  return "right" in turn
    ? turnFraction(turn.right) * 360
    : -turnFraction(turn.left) * 360;
}

/** How far along from the lead's moving foot to the follow's each
 *  turning centre is (see the mirroring in defineFigure). */
export const TURN_CENTRE_FRACTION: Record<TurnCentre, number> = {
  lead: 0,
  follow: 1,
  between: 0.5,
};

/** The turning centre of a `both` row that doesn't give one: the
 *  partner the written step sends backward, who is on the inside of the
 *  turn (the lead when his step goes back, the follow when it goes
 *  forward and hers goes back). A step straight to the side sends
 *  neither backward, so the couple turns round the point between them.
 *  `move` is the lead's step with any offset already resolved to
 *  degrees, measured from his facing before the turn. */
export function defaultTurnCentre(move: PlainMove): TurnCentre {
  const degrees =
    typeof move.go === "number"
      ? move.go
      : DIRECTION_DEGREES[move.go as keyof typeof DIRECTION_DEGREES];
  const forward = Math.cos(degrees * DEG_TO_RAD);
  if (forward > 1e-9) return "follow";
  if (forward < -1e-9) return "lead";
  return "between";
}

/** A copy of `move` that takes the foot from `from` to `target`, as a
 *  direction (relative to `orientation`, the facing before the step's
 *  turn, as `go` expects) and distance. */
export function moveTo(
  move: PlainMove,
  from: Point2D,
  target: Point2D,
  orientation: number,
): PlainMove {
  const delta = subPoints(target, from);
  const distance = Math.hypot(delta.x, delta.y);
  if (distance < 1e-12) return { ...move, go: "in place", by: undefined };
  return {
    ...move,
    // Compass heading of the delta: 0 = +y, clockwise.
    go: normalizeDegrees(
      Math.atan2(delta.x, delta.y) * RAD_TO_DEG - orientation,
    ),
    by: distance,
  };
}

function describeTurn(turn: Turn): string {
  const [direction, amount] =
    "right" in turn
      ? ["right", turnFraction(turn.right)]
      : ["left", turnFraction(turn.left)];
  // Show common fractions as fractions (1/8, 3/8, 1/4, ...).
  for (const denominator of [8, 4, 2, 16]) {
    const numerator = amount * denominator;
    if (Math.abs(numerator - Math.round(numerator)) < 1e-9) {
      return `${Math.round(numerator)}/${denominator} ${direction}`;
    }
  }
  return `${Math.round(amount * 360)}° ${direction}`;
}

export function defaultLabel(
  action: Action,
  turn: Turn | undefined,
  air: boolean,
) {
  const base = isOffset(action)
    ? describeOffset(action)
    : typeof action === "number"
      ? `${action}° from forward`
      : action;
  const withTurn = turn ? `${base}, turning ${describeTurn(turn)}` : base;
  if (action === "pivot" && turn) return `pivot ${describeTurn(turn)}`;
  return air ? `${withTurn} (in the air)` : withTurn;
}

export interface PartnerState {
  position: Record<Foot, Point2D>;
  weight: Record<Foot, number>;
  orientation: number;
  /** Which way each foot points, as poseAtBeat has it (footHeading),
   *  for the feet that turn about their ball or heel (`swivel`) and so
   *  move. */
  direction: Record<Foot, number>;
}

/** A partner's resolved part of a row before timing is attached. */
interface ResolvedMove {
  partner: Partner;
  move: PlainMove;
  label: string;
}

/** Expand a row into the one or two partner moves it describes. */
export function movesOfRow(row: StepRow, where: string): ResolvedMove[] {
  const shared: MoveOptions = {
    foot: row.foot,
    duration: row.duration,
    by: row.by,
    turn: row.turn,
    rise: row.rise,
    riseTiming: row.riseTiming,
    bodyOffset: row.bodyOffset,
    weight: row.weight,
    air: row.air,
    cross: row.cross,
    swivel: row.swivel,
    standingSwivel: row.standingSwivel,
    bodyArc: row.bodyArc,
    steadyBody: row.steadyBody,
    earlySetOff: row.earlySetOff,
    smooth: row.smooth,
    pointed: row.pointed,
  };
  const pathFor = (partner: Partner): CurvedPath | undefined =>
    typeof row.path === "object" ? row.path[partner] : row.path;
  const departureFor = (partner: Partner): number | undefined =>
    typeof row.pathSetOff === "object"
      ? row.pathSetOff[partner]
      : row.pathSetOff;
  const labelFor = (partner: Partner) =>
    typeof row.label === "string" ? row.label : row.label?.[partner];
  const footworkFor = (partner: Partner): string | undefined =>
    typeof row.footwork === "object" ? row.footwork[partner] : row.footwork;
  const pointingFor = (partner: Partner): Turn | undefined =>
    row.pointing === undefined
      ? undefined
      : "lead" in row.pointing || "follow" in row.pointing
        ? (row.pointing as { lead?: Turn; follow?: Turn })[partner]
        : (row.pointing as Turn);

  if (row.both !== undefined) {
    if (row.lead !== undefined || row.follow !== undefined) {
      throw new FigureError(
        `${where}: use either \`both\` or \`lead\`/\`follow\`, not both`,
      );
    }
    const lead = resolveOffset(
      {
        ...shared,
        footwork: footworkFor("lead"),
        pointing: pointingFor("lead"),
        pathSetOff: departureFor("lead"),
        path: pathFor("lead"),
        go: row.both,
      },
      where,
    );
    let leadLabel = labelFor("lead") ?? "";
    let followLabel = labelFor("follow") ?? "";
    if (isOffset(row.both)) {
      // Label from the offset as written, before it becomes degrees.
      // The follow's mirror of it is the same offset reversed: his
      // forward is her back, his right her left.
      const air = row.air === true;
      leadLabel ||= defaultLabel(row.both, row.turn, air);
      followLabel ||= defaultLabel(
        {
          forward: -(row.both.forward ?? 0),
          right: -(row.both.right ?? 0),
        },
        row.turn,
        air,
      );
    }
    // The follow mirrors the lead: the other foot and the same turn.
    // Her foot and her travel are filled in once the lead's step is
    // known: see defineFigure, which keeps her placed relative to him
    // so that the couple turns together.
    const follow: PlainMove = {
      ...lead,
      foot: undefined,
      footwork: footworkFor("follow"),
      pointing: pointingFor("follow"),
      pathSetOff: departureFor("follow"),
      path: pathFor("follow"),
    };
    return [
      { partner: "lead", move: lead, label: leadLabel },
      { partner: "follow", move: follow, label: followLabel },
    ];
  }

  const moves: ResolvedMove[] = [];
  for (const partner of ["lead", "follow"] as const) {
    const value = row[partner];
    if (value === undefined) continue;
    // An object with `go` is this partner's own move and options; any
    // other object is an offset, used like a plain action.
    const written: PartnerMove =
      typeof value === "object" && "go" in value
        ? value
        : {
            ...shared,
            footwork: footworkFor(partner),
            pointing: pointingFor(partner),
            pathSetOff: departureFor(partner),
            path: pathFor(partner),
            go: value,
          };
    let label = written.label ?? labelFor(partner) ?? "";
    if (isOffset(written.go)) {
      // Label from the offset as written, before it becomes degrees.
      label ||= defaultLabel(written.go, written.turn, written.air === true);
    }
    moves.push({ partner, move: resolveOffset(written, where), label });
  }
  if (moves.length === 0) {
    throw new FigureError(`${where}: needs \`both\`, \`lead\` or \`follow\``);
  }
  return moves;
}

/** The foot a move uses, and whether it's travelling (needs the free
 *  foot) or a pivot (needs the standing foot). */
export function chooseFoot(
  move: PlainMove,
  state: PartnerState,
  explicit: Foot | undefined,
  where: string,
): Foot {
  const standing = (["left", "right"] as const).filter(
    (foot) => state.weight[foot] >= 0.5,
  );
  const free = (["left", "right"] as const).filter(
    (foot) => state.weight[foot] < 0.5,
  );

  if (move.go === "pivot") {
    const foot = explicit ?? (standing.length === 1 ? standing[0] : undefined);
    if (foot === undefined) {
      throw new FigureError(`${where}: say which foot to pivot on`);
    }
    if (state.weight[foot] < 0.5) {
      throw new FigureError(
        `${where}: can't pivot on the ${foot} foot, which isn't carrying the weight`,
      );
    }
    return foot;
  }

  const foot = explicit ?? (free.length === 1 ? free[0] : undefined);
  if (foot === undefined) {
    throw new FigureError(`${where}: say which foot moves`);
  }
  if (state.weight[foot] >= (explicit ? 1 - 1e-9 : 0.5)) {
    throw new FigureError(
      `${where}: the ${foot} foot is carrying the weight, so it can't step${
        explicit ? "" : " (check the foot or the previous step's weight)"
      }`,
    );
  }
  return foot;
}

/** Apply one partner's move to their state, returning the model step
 *  (without timing) and updating `state`. */
export function applyMove(
  partner: Partner,
  move: PlainMove,
  foot: Foot,
  state: PartnerState,
  label: string,
  where: string,
  hold: HoldShape = HOLD_SHAPES.standard,
): Omit<DanceStep, "id" | "beat" | "duration"> {
  const before = state.orientation;
  const after = normalizeDegrees(before + turnDegrees(move.turn));
  const start = state.position[foot];
  const air = move.air === true;
  if (
    typeof move.weight === "number" &&
    (!Number.isFinite(move.weight) || move.weight < 0 || move.weight > 1)
  )
    throw new FigureError(`${where}: weight must be between 0 and 1`);
  const targetWeight = air
    ? 0
    : move.go === "pivot"
      ? state.weight[foot]
      : typeof move.weight === "number"
        ? move.weight
        : move.weight === false
          ? 0
          : 1;
  const takesWeight = targetWeight > 0 && !air && move.go !== "pivot";

  if (move.go === "pivot" && move.turn === undefined) {
    throw new FigureError(`${where}: a pivot needs a \`turn\``);
  }

  let direction = 0;
  let distance = 0;
  if (move.go === "close") {
    // Beside the standing foot, across the dancer's facing after the
    // turn: a left foot closes to the standing foot's left (facing - 90),
    // a right foot to its right (facing + 90). The feet end STANCE_WIDTH
    // apart, centre to centre, unless `by` gives the gap: in promenade a
    // close is narrower (0.1), or the closing foot would reach towards
    // the partner's feet. In a hold with a stagger (ballroom tango) the
    // close keeps it: the drawn-back foot (the lead's right, the
    // follow's left) closes hold.drawBack behind the standing foot along
    // the facing, the other foot that much in front of it.
    const standingFoot = OTHER[foot];
    const side = headingToUnitVector(after + (foot === "left" ? -90 : 90));
    const beside = addPoints(
      state.position[standingFoot],
      scalePoint(side, move.by ?? STANCE_WIDTH),
    );
    const target =
      hold.drawBack === 0
        ? beside
        : addPoints(
            beside,
            scalePoint(
              headingToUnitVector(after),
              isDrawnBack(partner, foot) ? -hold.drawBack : hold.drawBack,
            ),
          );
    const delta = subPoints(target, start);
    distance = Math.hypot(delta.x, delta.y);
    // Compass heading of the delta (0 = +y, clockwise), see heading.mts.
    direction =
      distance < 1e-12
        ? 0
        : normalizeDegrees(Math.atan2(delta.x, delta.y) * RAD_TO_DEG);
  } else if (move.go === "in place" || move.go === "pivot") {
    if (move.by !== undefined) {
      throw new FigureError(`${where}: "${move.go}" doesn't travel`);
    }
  } else {
    if (move.by === undefined || !(move.by > 0)) {
      throw new FigureError(
        `${where}: a step ${typeof move.go === "number" ? `at ${move.go}°` : move.go} needs a positive \`by\` (distance in metres)`,
      );
    }
    const relative =
      typeof move.go === "number" ? move.go : DIRECTION_DEGREES[move.go];
    // Measured from the facing before the step's turn (owner's decision).
    direction = normalizeDegrees(before + relative);
    distance = move.by;
  }

  if (move.pathSetOff !== undefined && move.path === undefined) {
    throw new FigureError(`${where}: "pathSetOff" needs a curved "path"`);
  }
  let movement: Movement = { type: "straight", direction, distance };
  if (move.path === "auto") {
    // Compiled straight here; defineFigure bends it afterwards, once the
    // timing of every step is known (routeAutoPaths in autoPath.mts).
    if (air || distance === 0) {
      throw new FigureError(
        `${where}: "path" needs a step that travels along the floor`,
      );
    }
    if (move.pathSetOff !== undefined) {
      throw new FigureError(
        `${where}: "auto" chooses its own set-off; leave out "pathSetOff"`,
      );
    }
  } else if (move.path === "around the standing foot") {
    if (air || distance === 0) {
      throw new FigureError(
        `${where}: "path" needs a step that travels along the floor`,
      );
    }
    if (move.pathSetOff !== undefined) {
      throw new FigureError(
        `${where}: "around the standing foot" sets off where the circle does; leave out "pathSetOff"`,
      );
    }
    movement = aroundStandingFoot(
      start,
      addPoints(start, scalePoint(headingToUnitVector(direction), distance)),
      state.position[OTHER[foot]],
      before,
      turnDegrees(move.turn),
      where,
    );
  } else if (move.path === "around the standing foot, then the partner") {
    if (air || distance === 0) {
      throw new FigureError(
        `${where}: "path" needs a step that travels along the floor`,
      );
    }
    if (move.pathSetOff !== undefined) {
      throw new FigureError(
        `${where}: "around the standing foot, then the partner" sets off where the circle does; leave out "pathSetOff"`,
      );
    }
    // The standing foot turns with the body about its swivel point
    // (the ball unless the step says otherwise), which stays put while
    // the rest of the foot swings round it: the route goes round that
    // point, far enough out to clear its heel. The standing foot's
    // resting place is where it is after this step's swivel.
    const ahead =
      SWIVEL_POINT_AHEAD[
        move.standingSwivel ?? move.swivel ?? DEFAULT_SWIVEL_POINT
      ];
    const pivot = addPoints(
      state.position[OTHER[foot]],
      scalePoint(
        headingToUnitVector(
          swivelStandingFoot(state.direction[OTHER[foot]], before, after),
        ),
        ahead,
      ),
    );
    movement = aroundStandingFootThenPartner(
      start,
      addPoints(start, scalePoint(headingToUnitVector(direction), distance)),
      pivot,
      FOOTPRINT_LENGTH / 2 + ahead + FOOTPRINT_LENGTH / 2 + CLOSE_PASS_MARGIN,
      before,
      turnDegrees(move.turn),
      where,
    );
  } else if (move.path === "around the partner") {
    if (air || distance === 0) {
      throw new FigureError(
        `${where}: "path" needs a step that travels along the floor`,
      );
    }
    if (move.pathSetOff !== undefined) {
      throw new FigureError(
        `${where}: "around the partner" sets off where the arc does; leave out "pathSetOff"`,
      );
    }
    movement = aroundPartner(
      direction,
      distance,
      before,
      turnDegrees(move.turn),
      where,
    );
  } else if (move.path !== undefined) {
    if (air || distance === 0) {
      throw new FigureError(
        `${where}: "path" needs a step that travels along the floor`,
      );
    }
    movement = curveAround(
      move.path,
      before,
      direction,
      distance,
      where,
      move.pathSetOff,
    );
  }

  if (!air && distance > 0) {
    // The curve, if there is one, ends at the same spot as the straight
    // step would (see curveAround).
    state.position[foot] = addPoints(
      start,
      scalePoint(headingToUnitVector(direction), distance),
    );
  }
  // Which way the feet point after the step (as in poseAtBeat): the
  // stepping foot where the step points it, the other swivelled with the
  // body (swivelStandingFoot). The positions tracked here are where the
  // feet come to rest, so a foot turning about its ball or heel doesn't
  // move them: defineFigure puts each foot down short of its place by
  // the swivels to come (placeForSwivels in swivelLandings.mts).
  const pointing = normalizeDegrees(after + turnDegrees(move.pointing));
  if (move.swivel !== undefined && before === after) {
    throw new FigureError(
      `${where}: "swivel" says where a foot turns on the floor, and this step turns neither foot`,
    );
  }
  if (move.bodyArc !== undefined && (before === after || targetWeight === 0)) {
    throw new FigureError(
      `${where}: "bodyArc" says how the body's path bends with its turn, so it needs a step that turns and takes weight`,
    );
  }
  if (
    move.settle !== undefined &&
    (move.go !== "in place" ||
      targetWeight === 0 ||
      turnDegrees(move.turn) !== 0)
  ) {
    throw new FigureError(
      `${where}: "settle" lets a foot ease for a swivel to come as the weight comes onto it, so it needs an "in place" step that takes weight and doesn't turn`,
    );
  }
  if (move.steadyBody !== undefined && (targetWeight === 0 || air)) {
    throw new FigureError(
      `${where}: "steadyBody" says whether the body follows the foot's route on a step that moves it, so it needs a step that takes weight`,
    );
  }
  if (move.pointed === true && (targetWeight !== 0 || air)) {
    throw new FigureError(
      `${where}: "pointed" holds the foot in a pointed extension with the heel raised, so it needs a step on the floor that takes no weight`,
    );
  }
  if (move.earlySetOff !== undefined && (air || move.go === "in place")) {
    throw new FigureError(
      `${where}: "earlySetOff" says when the foot sets off, so it needs a step that moves the foot on the floor`,
    );
  }
  const chestTurn = turnDegrees(move.chest);
  // The chest can turn over any step on the floor, with or without
  // weight: placing a foot without weight (a promenade's side step that
  // ends a figure) is when the upper body shapes into the new position,
  // over the standing foot. A step in the air doesn't carry the body's
  // shaping.
  if (move.chest !== undefined && air) {
    throw new FigureError(
      `${where}: "chest" turns the upper body from the hips over a step, so it needs a step with the foot on the floor`,
    );
  }
  if (Math.abs(chestTurn) > MAX_CHEST_TURN + 1e-9) {
    throw new FigureError(
      `${where}: "chest" turns the upper body ${Math.abs(chestTurn)}° from the hips; at most ${MAX_CHEST_TURN}° either way`,
    );
  }
  // A lean, like a chest turn, shapes the upper body over a step that
  // moves or holds the body.
  if (
    move.lean !== undefined &&
    (air || (targetWeight === 0 && move.go !== "in place"))
  ) {
    throw new FigureError(
      `${where}: "lean" tips the upper body from the hips over a step that moves the body, so it needs a step that takes weight, or an "in place" step that holds the body`,
    );
  }
  const lean = {
    forward: move.lean?.forward ?? 0,
    right: move.lean?.right ?? 0,
  };
  for (const [key, degrees] of Object.entries(lean)) {
    if (Math.abs(degrees) > MAX_LEAN + 1e-9) {
      throw new FigureError(
        `${where}: "lean" ${key} is ${degrees}°; at most ${MAX_LEAN}° either way`,
      );
    }
  }
  // The head, like the chest and the lean, is shaped over a step that
  // moves or holds the body.
  if (
    move.head !== undefined &&
    (air || (targetWeight === 0 && move.go !== "in place"))
  ) {
    throw new FigureError(
      `${where}: "head" turns and tips the head over a step that moves the body, so it needs a step that takes weight, or an "in place" step that holds the body`,
    );
  }
  const head = {
    turn: turnDegrees(move.head?.turn),
    tilt: move.head?.tilt ?? 0,
  };
  if (Math.abs(head.turn) > MAX_HEAD_TURN + 1e-9) {
    throw new FigureError(
      `${where}: "head" turns ${Math.abs(head.turn)}° from the chest; at most ${MAX_HEAD_TURN}° either way`,
    );
  }
  if (Math.abs(head.tilt) > MAX_HEAD_TILT + 1e-9) {
    throw new FigureError(
      `${where}: "head" tilts ${head.tilt}°; at most ${MAX_HEAD_TILT}° either way`,
    );
  }
  state.direction[OTHER[foot]] = swivelStandingFoot(
    state.direction[OTHER[foot]],
    before,
    after,
  );
  state.direction[foot] = pointing;
  state.weight[foot] = targetWeight;
  state.weight[OTHER[foot]] = 1 - targetWeight;
  state.orientation = after;

  return {
    partner,
    foot,
    movement,
    contact: air ? "air" : "floor",
    // A pivot keeps the weight on the pivoting foot.
    weight: targetWeight,
    // A close brings the foot in first and changes weight once it's
    // there (agreed with the owner for every dance, 2026-11-16; other
    // steps keep the even transfer until a figure needs otherwise).
    ...(takesWeight && move.go === "close"
      ? { weightTiming: "late" as const }
      : {}),
    orientation: after,
    // Left out when the foot points the way the body faces.
    ...(turnDegrees(move.pointing) !== 0
      ? { footDirection: normalizeDegrees(after + turnDegrees(move.pointing)) }
      : {}),
    ...(move.swivel !== undefined ? { swivel: move.swivel } : {}),
    ...(move.standingSwivel !== undefined
      ? { standingSwivel: move.standingSwivel }
      : {}),
    // Going round the partner, the body goes round with the foot unless
    // the step says otherwise.
    ...(move.bodyArc === undefined
      ? (move.path === "around the partner" ||
          move.path === "around the standing foot, then the partner") &&
        targetWeight > 0
        ? { bodyArc: true }
        : {}
      : { bodyArc: move.bodyArc }),
    ...(chestTurn !== 0 ? { chestTurn } : {}),
    ...(lean.forward !== 0 || lean.right !== 0 ? { lean } : {}),
    ...(head.turn !== 0 || head.tilt !== 0 ? { head } : {}),
    ...(move.steadyBody === false ? { steadyBody: false as const } : {}),
    ...(move.earlySetOff === false ? { earlySetOff: false as const } : {}),
    ...(move.smooth === true ? { smooth: true as const } : {}),
    ...(move.pointed === true ? { pointed: true as const } : {}),
    rise: move.rise ?? 0,
    ...(move.bodyOffset
      ? {
          bodyOffset: rotatePoint(
            { x: move.bodyOffset.right ?? 0, y: move.bodyOffset.forward ?? 0 },
            after,
          ),
        }
      : {}),
    // "even" and no footwork are the defaults, left out.
    ...(move.riseTiming === "late" ? { riseTiming: "late" as const } : {}),
    ...(move.footwork !== undefined ? { footwork: move.footwork } : {}),
    label: label || defaultLabel(move.go, move.turn, air),
  };
}

/** How far a curve may turn away from the way it sets off to reach its
 *  landing spot. Beyond this the foot would loop round to the other
 *  side of the body: for "around the front" it would swing round
 *  behind, which isn't "around the front". */
const MAX_CURVE_DEGREES = 120;

/** Which way, in degrees from the facing, a curve "around the back"
 *  sets off: diagonally back on the side the foot lands on (+135 for a
 *  spot to the right, -135 to the left). Provisional (2026-11-17):
 *  chosen for the Open Natural Turn's count 2, where it takes the left
 *  foot 13 cm behind the right, centre to centre, as the feet uncross.
 *  Setting off straight back made a loop of nearly three quarters of a
 *  circle, and anything nearer the side passed in front of the right
 *  foot again. */
const AROUND_THE_BACK_SET_OFF = 135;

/**
 * The circular arc for a step with a curved `path`.
 *
 * The model draws an arc from where the foot is, setting off at a given
 * angle from the dancer's facing before the step (Movement.arc's
 * `setOff`; see arcHeading in fold/paths.mts) and bending with a constant
 * curvature. There is exactly one such arc through the landing spot:
 * if the landing spot is `theta` degrees round from the set-off heading
 * (clockwise positive) and `chord` metres away, the arc turns through
 * 2 * theta, so
 *   curvature = 2 sin(theta) / chord   (positive curves right)
 *   arcLength = chord * theta / sin(theta)   (theta in radians).
 *
 * - "around the front" sets off forward (setOff 0), so the foot passes
 *   in front of the body before it curves to land, which is what the
 *   owner described for a foot swinging round on a turning step.
 * - "around the back" sets off diagonally back towards the landing side
 *   (AROUND_THE_BACK_SET_OFF), so the foot passes behind the standing
 *   foot. The landing spot has to be to one side: straight ahead or
 *   straight behind, there is no side to go round.
 */
function curveAround(
  path: Exclude<CurvedPath, "auto" | "around the standing foot">,
  facing: number,
  direction: number,
  chord: number,
  where: string,
  departure?: number,
): Movement {
  // Where the landing spot is, in degrees clockwise from the facing,
  // in (-180, 180].
  const fromFacing = normalizeDegrees(direction - facing + 180) - 180;
  let setOff = 0;
  if (path === "around the back") {
    if (Math.abs(fromFacing) < 1e-9 || Math.abs(fromFacing) > 180 - 1e-9) {
      throw new FigureError(
        `${where}: "around the back" needs a spot to one side, not straight ${Math.abs(fromFacing) < 90 ? "ahead" : "behind"}`,
      );
    }
    setOff = Math.sign(fromFacing) * AROUND_THE_BACK_SET_OFF;
  }
  // A specific departure angle keeps the same endpoint and circular-arc
  // model while allowing a shallower route than the preset back swing.
  if (departure !== undefined) setOff = normalizeDegrees(departure + 180) - 180;
  const theta = normalizeDegrees(fromFacing - setOff + 180) - 180;
  if (Math.abs(theta) < 1e-9) {
    // The landing spot is straight along the set-off heading: the curve
    // is a straight line.
    return { type: "straight", direction, distance: chord };
  }
  if (Math.abs(theta) > MAX_CURVE_DEGREES) {
    throw new FigureError(
      `${where}: "${path}" can't reach a spot ${Math.round(Math.abs(theta))}° round from the way the foot sets off (at most ${MAX_CURVE_DEGREES}°)`,
    );
  }
  const radians = theta / RAD_TO_DEG;
  return {
    type: "arc",
    curvature: (2 * Math.sin(radians)) / chord,
    arcLength: (chord * radians) / Math.sin(radians),
    ...(setOff !== 0 ? { setOff } : {}),
  };
}

/** The shortest circle radius "around the standing foot" accepts, in
 *  metres: closer than this the moving foot would brush the standing
 *  foot's outline (feet are drawn 9 cm wide). */
const MIN_ORBIT_RADIUS = 0.12;

/**
 * The arc for `path: "around the standing foot"`: a circle round the
 * standing foot, travelled the way the body turns, through the spot the
 * foot sets off from and the spot it lands on.
 *
 * Exactly one circle through two points has its centre nearest a given
 * point: the centre is the point on the perpendicular bisector of the
 * two spots nearest the standing foot. When the foot starts and lands
 * the same distance from the standing foot, that centre is the standing
 * foot itself; otherwise it's as close as a circle through both spots
 * allows. The foot goes round that circle in the direction of the
 * step's turn (left: anticlockwise seen from above), however far that
 * is, so it keeps its side of the body while the body comes round.
 *
 * The result is an ordinary Movement arc (`setOff`, `curvature`,
 * `arcLength`), so playback, trails and storage need nothing new.
 */
function aroundStandingFoot(
  start: Point2D,
  end: Point2D,
  standing: Point2D,
  facing: number,
  turn: number,
  where: string,
): Movement {
  if (turn === 0) {
    throw new FigureError(
      `${where}: "around the standing foot" goes round the way the body turns, so the step needs a \`turn\``,
    );
  }
  const middle = scalePoint(addPoints(start, end), 0.5);
  const chord = subPoints(end, start);
  const length = Math.hypot(chord.x, chord.y);
  // The bisector runs through the middle, at right angles to the chord.
  const across = { x: -chord.y / length, y: chord.x / length };
  const along = subPoints(standing, middle);
  const centre = addPoints(
    middle,
    scalePoint(across, along.x * across.x + along.y * across.y),
  );
  const radius = Math.hypot(start.x - centre.x, start.y - centre.y);
  if (radius < MIN_ORBIT_RADIUS) {
    throw new FigureError(
      `${where}: "around the standing foot" would pass ${radius.toFixed(2)} m from the standing foot's centre (at least ${MIN_ORBIT_RADIUS})`,
    );
  }
  // Compass headings (0 = +y, clockwise) from the centre to each spot.
  const headingOf = (p: Point2D) =>
    Math.atan2(p.x - centre.x, p.y - centre.y) * RAD_TO_DEG;
  const from = headingOf(start),
    to = headingOf(end);
  // Going round to the right (clockwise) the heading grows; to the left
  // it shrinks. Sweep is how far round, 0-360.
  const clockwise = turn > 0;
  const sweep = clockwise
    ? normalizeDegrees(to - from)
    : normalizeDegrees(from - to);
  // Moving clockwise round a centre, the foot heads 90° clockwise of the
  // line out from the centre; anticlockwise, 90° the other way.
  const heading = from + (clockwise ? 90 : -90);
  return {
    type: "arc",
    curvature: (clockwise ? 1 : -1) / radius,
    arcLength: (radius * sweep) / RAD_TO_DEG,
    setOff: normalizeDegrees(heading - facing + 180) - 180,
  };
}

/**
 * The arc for `path: "around the partner"`: walking round the partner,
 * the foot's direction turns with the body, so its route is the circular
 * arc from where it sets off to where it lands whose direction turns
 * through the step's whole turn (the arc bodyArcOffset gives the body
 * with `bodyArc: true`). Turning right it sets off half the turn left of
 * the straight line and bulges to that side, with the centre on the
 * right, round which the couple turns.
 *
 * For a chord of length c and a turn φ, the circle's radius is
 * c / (2 sin(φ/2)) and the arc is φ of it. The result is an ordinary
 * Movement arc, so playback, trails and storage need nothing new.
 */
function aroundPartner(
  direction: number,
  distance: number,
  facing: number,
  turn: number,
  where: string,
): Movement {
  if (turn === 0) {
    throw new FigureError(
      `${where}: "around the partner" goes round the way the couple turns, so the step needs a \`turn\``,
    );
  }
  const sweep = Math.abs(turn);
  if (sweep >= 360) {
    throw new FigureError(
      `${where}: "around the partner" can't go a whole turn round in one step`,
    );
  }
  const half = (sweep / 2) * DEG_TO_RAD;
  const radius = distance / (2 * Math.sin(half));
  return {
    type: "arc",
    curvature: (turn > 0 ? 1 : -1) / radius,
    arcLength: radius * sweep * DEG_TO_RAD,
    setOff: normalizeDegrees(direction - turn / 2 - facing + 180) - 180,
  };
}

/**
 * How much room `path: "around the standing foot, then the partner"`
 * leaves between the standing foot's heel and the foot passing round
 * it, in metres, with the passing foot's toe or heel pointing at it (the
 * closest the two footprints can come). Provisional: a modelling choice,
 * not a rule from the book.
 */
const CLOSE_PASS_MARGIN = 0.005;

/**
 * The arc that runs from `start` to `end` and arrives heading
 * `endHeading` (degrees clockwise from +y), or undefined if that arc
 * would be nearly straight (it has no curvature to store) or turn back
 * on itself. An arc's start and end headings lie the same angle θ either
 * side of its chord, so θ is the end heading less the chord's heading;
 * for a chord of length d the arc has curvature 2 sin θ / d and length
 * d θ / sin θ, as in swivelLandings' retarget.
 */
function arcArriving(
  start: Point2D,
  end: Point2D,
  endHeading: number,
): { startHeading: number; curvature: number; arcLength: number } | undefined {
  const chord = subPoints(end, start);
  const length = Math.hypot(chord.x, chord.y);
  if (length < 1e-9) return undefined;
  const chordHeading = Math.atan2(chord.x, chord.y) * RAD_TO_DEG;
  const thetaDegrees = normalizeDegrees(endHeading - chordHeading + 180) - 180;
  if (Math.abs(thetaDegrees) < 0.5 || Math.abs(thetaDegrees) > 179) return;
  const theta = thetaDegrees * DEG_TO_RAD;
  return {
    startHeading: chordHeading - thetaDegrees,
    curvature: (2 * Math.sin(theta)) / length,
    arcLength: (length * theta) / Math.sin(theta),
  };
}

/** Whether every point along an arc, sampled 24 times, keeps at least
 *  `radius` from `centreOfFoot`. */
function arcKeepsClear(
  from: Point2D,
  heading: number,
  curvature: number,
  arcLength: number,
  centreOfFoot: Point2D,
  radius: number,
): boolean {
  const centre = addPoints(
    from,
    scalePoint(headingToUnitVector(heading + 90), 1 / curvature),
  );
  for (let i = 1; i < 24; i++) {
    const point = addPoints(
      centre,
      rotatePoint(
        subPoints(from, centre),
        (arcLength * curvature * RAD_TO_DEG * i) / 24,
      ),
    );
    if (
      Math.hypot(point.x - centreOfFoot.x, point.y - centreOfFoot.y) <
      radius - 1e-9
    )
      return false;
  }
  return true;
}

/**
 * The route for `path: "around the standing foot, then the partner"`:
 * up to three arcs with no corner between them, the way a foot crossed
 * behind unwinds and then steps round the partner. The foot draws in
 * to pass close round the standing foot F, goes round it the way the
 * body turns, then leaves along that circle's tangent and bends round
 * the partner to land on E.
 *
 * F is the point the standing foot turns about (its ball unless the
 * step's `swivel` says otherwise), which stays put while its heel swings
 * round. The circle round F has radius r, the passing radius: just far
 * enough out that the footprints stay apart whichever way the passing
 * foot points (the heel's reach behind F, half a footprint and
 * CLOSE_PASS_MARGIN: 32.5 cm about the ball), or the distance the foot
 * starts from F if that's closer (at least MIN_ORBIT_RADIUS). F is taken
 * where the standing foot rests after this step, so a standing foot put
 * down short for later swivels makes it approximate.
 * A foot starting further out first draws in on an arc that meets the
 * circle along its tangent (arcArriving), joining it at whichever point
 * β round F. It goes round the circle by α and leaves along the
 * tangent on the single arc that lands on E. β and α are tried in 2°
 * steps (α from 2°) and the shortest whole route is kept, among those
 * where the way in and the way out both keep at least r from F and the
 * way out curves the way the couple turns (round the partner, not back
 * round F). So the foot comes in behind the heel, rounds it, and heads
 * out by the most direct way. A foot starting on the circle has no way
 * in: the route is the circle and the way out.
 */
function aroundStandingFootThenPartner(
  start: Point2D,
  end: Point2D,
  standing: Point2D,
  passRadius: number,
  facing: number,
  turn: number,
  where: string,
): Movement {
  const name = `"around the standing foot, then the partner"`;
  if (turn === 0) {
    throw new FigureError(
      `${where}: ${name} goes round the way the body turns, so the step needs a \`turn\``,
    );
  }
  const out = subPoints(start, standing);
  const startDistance = Math.hypot(out.x, out.y);
  if (startDistance < MIN_ORBIT_RADIUS) {
    throw new FigureError(
      `${where}: ${name} would circle ${startDistance.toFixed(2)} m from the standing foot's centre (at least ${MIN_ORBIT_RADIUS})`,
    );
  }
  const radius = Math.min(startDistance, passRadius);
  const drawsIn = startDistance > radius + 1e-6;
  const sign = turn > 0 ? 1 : -1;
  const headingOf = (p: Point2D) => Math.atan2(p.x, p.y) * RAD_TO_DEG;
  const startAngle = headingOf(out);
  let best:
    | {
        total: number;
        setOff: number;
        pieces: { curvature: number; arcLength: number }[];
      }
    | undefined;
  // Where the foot joins the circle: on it already, or each 2° round F.
  const joins = drawsIn
    ? Array.from({ length: 180 }, (_, i) => i * 2)
    : [startAngle];
  for (const joinAngle of joins) {
    const join = addPoints(
      standing,
      scalePoint(headingToUnitVector(joinAngle), radius),
    );
    // Going round clockwise the heading from F grows.
    const joinTangent = joinAngle + sign * 90;
    let way: ReturnType<typeof arcArriving>;
    if (drawsIn) {
      way = arcArriving(start, join, joinTangent);
      if (
        way === undefined ||
        !arcKeepsClear(
          start,
          way.startHeading,
          way.curvature,
          way.arcLength,
          standing,
          radius,
        )
      )
        continue;
    }
    for (let alpha = 2; alpha < 360; alpha += 2) {
      const leaveAngle = joinAngle + sign * alpha;
      const leave = addPoints(
        standing,
        scalePoint(headingToUnitVector(leaveAngle), radius),
      );
      const tangent = leaveAngle + sign * 90;
      const chord = subPoints(end, leave);
      const length = Math.hypot(chord.x, chord.y);
      if (length < 1e-9) continue;
      const theta =
        (normalizeDegrees(headingOf(chord) - tangent + 180) - 180) * DEG_TO_RAD;
      if (Math.abs(theta) < DEG_TO_RAD || Math.sign(theta) !== sign) continue;
      const curvature = (2 * Math.sin(theta)) / length;
      const arcLength = (length * theta) / Math.sin(theta);
      const around = (radius * alpha) / RAD_TO_DEG;
      const total = (way?.arcLength ?? 0) + around + arcLength;
      if (best !== undefined && total >= best.total) continue;
      if (
        !arcKeepsClear(leave, tangent, curvature, arcLength, standing, radius)
      )
        continue;
      const circle = { curvature: sign / radius, arcLength: around };
      const outward = { curvature, arcLength };
      best = {
        total,
        setOff: (way?.startHeading ?? joinTangent) - facing,
        pieces:
          way === undefined
            ? [circle, outward]
            : [
                { curvature: way.curvature, arcLength: way.arcLength },
                circle,
                outward,
              ],
      };
    }
  }
  if (best === undefined)
    throw new FigureError(
      `${where}: ${name} found no way round the standing foot that then curves round the partner to the landing spot`,
    );
  const [first, ...then] = best.pieces;
  return {
    type: "arc",
    curvature: first.curvature,
    arcLength: first.arcLength,
    setOff: normalizeDegrees(best.setOff + 180) - 180,
    then,
  };
}

/** The follow's name for the direction of a mirrored step: the same
 *  floor direction, seen from facing the other way. */
export function mirrorName(action: PlainAction): PlainAction {
  if (typeof action === "number") return normalizeDegrees(action + 180);
  if (action in DIRECTION_DEGREES) {
    const degrees = normalizeDegrees(
      DIRECTION_DEGREES[action as keyof typeof DIRECTION_DEGREES] + 180,
    );
    const name = Object.entries(DIRECTION_DEGREES).find(
      ([, value]) => value === degrees,
    )?.[0];
    return (name as PlainAction | undefined) ?? degrees;
  }
  return action;
}
