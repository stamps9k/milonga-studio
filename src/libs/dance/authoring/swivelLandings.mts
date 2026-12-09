/**
 * Where a foot lands so that it ends up where the figure file puts it,
 * once the swivels it stands through have moved it.
 *
 * A foot turning on the floor pivots about its ball unless the step says
 * otherwise (DanceStep.swivel), so the middle of the foot, its position,
 * moves as it turns: a standing foot swivelling a quarter with the body
 * moves its middle about 8 cm. A figure file says where each foot goes,
 * and the hold, the stances and the joins between figures are written in
 * those places, so they are where the foot comes to rest: where it is
 * when it next moves, or at the end of the figure. The foot is put down
 * short of that by the swivels still to come, which then carry it there.
 * That is how a dancer places a foot they are about to turn on.
 *
 * Swivels don't depend on where the feet are, only on which way they
 * point, so this works backwards from playback: the figure is played as
 * if every foot turned about its middle (where the file puts the feet),
 * and as it is, and each landing is moved by the difference measured
 * when that foot next sets off (a pivot or an "in place" step doesn't
 * count: the foot stays down and turns). Moving one landing moves where
 * that foot's next step starts, so this repeats until nothing is left.
 *
 * Only a foot the figure never puts down can't be placed for its
 * swivels: one standing from the start. Its swivels move it off the
 * stance's spot, and its next step lands where the file says from
 * wherever it got to. A step can let such a foot settle (`settle`: an
 * "in place" weight change, `settles` here): it is then placed like a
 * landing, easing a few centimetres as the weight comes onto it.
 */

import { bodyHeadingBefore } from "../overlap.mts";
import {
  arcRouteSweep,
  figureDurationBeats,
  movementEndpoint,
  poseAtBeat,
  turnsOnTheSpot,
} from "../fold.mts";
import {
  addPoints,
  angleBetweenDegrees,
  normalizeDegrees,
  scalePoint,
  subPoints,
} from "../heading.mts";
import type { Point2D } from "../pose.mts";
import type { DanceStep, Figure, Movement } from "../step.mts";
import { FigureError } from "./definition.mts";
import { orbitMovement } from "./orbit.mts";

const RAD_TO_DEG = 180 / Math.PI;

/** How close a foot has to come to where the file puts it, in metres. */
const TOLERANCE = 1e-9;

/** Far more rounds than a chain of swivels needs; each one places every
 *  landing for the swivels after it. */
const MAX_ROUNDS = 50;

/** Compass heading of a vector (0 = +y, clockwise), see heading.mts. */
function headingOf(vector: Point2D): number {
  return normalizeDegrees(Math.atan2(vector.x, vector.y) * RAD_TO_DEG);
}

/** Where a movement ends, from (0, 0), setting off from `facing`. */
function chordOf(movement: Movement, facing: number): Point2D {
  return movementEndpoint({ x: 0, y: 0 }, facing, movement);
}

/** The same single arc or straight step, setting off along `heading`
 *  (absolute), bent to reach `chord` instead. */
function retargetArc(
  piece: { curvature: number; arcLength: number },
  heading: number,
  chord: Point2D,
): { curvature: number; arcLength: number } | null {
  const distance = Math.hypot(chord.x, chord.y);
  const before = (piece.curvature * piece.arcLength) / 2;
  // The new spot's angle from the set-off heading, kept on the same
  // side as the old one (an arc round a standing foot may sweep more
  // than half a circle).
  const was = before * RAD_TO_DEG;
  const theta =
    (was +
      angleBetweenDegrees(normalizeDegrees(heading + was), headingOf(chord))) /
    RAD_TO_DEG;
  if (distance < 1e-12 || Math.abs(Math.sin(theta)) < 1e-12) return null;
  return {
    curvature: (2 * Math.sin(theta)) / distance,
    arcLength: (distance * theta) / Math.sin(theta),
  };
}

/**
 * The same kind of movement, reaching `chord` instead. A straight step
 * goes straight there; an arc keeps the heading it sets off along, as
 * curveAround in moves.mts builds it, and bends to reach the new spot.
 * A route of several arcs keeps every piece but the last, and bends the
 * last, from where and the way the others leave it, to reach the spot.
 */
function retarget(movement: Movement, facing: number, chord: Point2D) {
  const distance = Math.hypot(chord.x, chord.y);
  if (movement.type === "straight" || distance < 1e-12)
    return {
      type: "straight" as const,
      direction: distance < 1e-12 ? 0 : headingOf(chord),
      distance,
    };
  const setOff = facing + (movement.setOff ?? 0);
  const pieces = movement.then ?? [];
  if (pieces.length === 0) {
    const bent = retargetArc(movement, setOff, chord);
    if (!bent)
      return {
        type: "straight" as const,
        direction: headingOf(chord),
        distance,
      };
    return { ...movement, ...bent };
  }
  // Where the pieces before the last leave the foot, and which way.
  const leading = { ...movement, then: pieces.slice(0, -1) };
  const from = movementEndpoint({ x: 0, y: 0 }, facing, leading);
  const heading = setOff + arcRouteSweep(leading);
  const last = retargetArc(pieces[pieces.length - 1], heading, {
    x: chord.x - from.x,
    y: chord.y - from.y,
  });
  if (!last)
    throw new FigureError(
      "couldn't bend the last piece of a route to reach where its swivel puts the foot",
    );
  return { ...movement, then: [...pieces.slice(0, -1), last] };
}

/**
 * A couple turn on the spot (a turning `both` pivot or weight change in
 * place, orbitMovement in define.mts): the lead's and the follow's steps
 * that go round the turning centre (`index` into the steps; one of them
 * is missing when that foot stands on the centre), by how much, where the
 * centre is (`t`: its share of the way from his foot to hers) and the
 * facing each arc is measured from.
 */
export interface CoupleTurn {
  row: number;
  degrees: number;
  t: number;
  lead?: { index: number; facing: number };
  follow?: { index: number; facing: number };
}

/**
 * The steps, with every landing moved so the foot comes to rest where
 * `steps` put it once it has swivelled. `figureOf` builds a figure to
 * play from steps.
 *
 * A couple turn on the spot stays a turn of the pair: both feet go round
 * the point between them as they really stand when it starts, so the
 * partners' feet keep their relation, as interlocked feet do. Its feet
 * stay down, so where they swivel afterwards, the steps that put them
 * down before the turn are placed short instead, by the difference
 * turned back through the couple's turn; the turn's arcs are then worked
 * out afresh from where those feet are. Bending the arcs themselves
 * would turn each foot by a different amount and slide the feet into
 * each other.
 */
export function placeForSwivels(
  name: string,
  figureOf: (steps: Omit<DanceStep, "id">[]) => Figure,
  steps: Omit<DanceStep, "id">[],
  settles: ReadonlySet<number> = new Set(),
  coupleTurns: readonly CoupleTurn[] = [],
): Omit<DanceStep, "id">[] {
  const orbiting = new Set(
    coupleTurns.flatMap((turn) =>
      [turn.lead, turn.follow].flatMap((side) => (side ? [side.index] : [])),
    ),
  );
  // A foot staying down ("in place", a pivot, or going round the couple's
  // turning centre) isn't put down, unless the step lets it settle: then
  // it is placed like a landing.
  const staysDown = (step: Omit<DanceStep, "id">) => {
    const index = steps.indexOf(step);
    return (
      (turnsOnTheSpot(step as DanceStep) || orbiting.has(index)) &&
      !settles.has(index)
    );
  };
  // Each couple turn's arcs, worked out from where its two feet stand as
  // it starts, in time order, since an earlier turn moves the feet a
  // later one starts from.
  const withTurns = (from: Omit<DanceStep, "id">[]) => {
    let current = from;
    for (const turn of [...coupleTurns].sort(
      (a, b) =>
        from[(a.lead ?? a.follow)!.index].beat -
        from[(b.lead ?? b.follow)!.index].beat,
    )) {
      const first = current[(turn.lead ?? turn.follow)!.index];
      const pose = poseAtBeat(waiting(current), first.beat - 1);
      const foot = (partner: "lead" | "follow") => {
        const side = turn[partner];
        if (side) return current[side.index].foot;
        // Standing on the centre: the foot the other partner's mirrors.
        const other = current[(turn.lead ?? turn.follow)!.index].foot;
        return other === "left" ? "right" : "left";
      };
      const leadAt = pose.lead[foot("lead")].position;
      const followAt = pose.follow[foot("follow")].position;
      const centre = addPoints(
        leadAt,
        scalePoint(subPoints(followAt, leadAt), turn.t),
      );
      const next = [...current];
      for (const partner of ["lead", "follow"] as const) {
        const side = turn[partner];
        if (!side) continue;
        const movement = orbitMovement(
          partner === "lead" ? leadAt : followAt,
          centre,
          turn.degrees,
          side.facing,
        );
        if (movement) next[side.index] = { ...next[side.index], movement };
      }
      current = next;
    }
    return current;
  };

  // Where a foot rests is measured with every foot waiting for its
  // step's count (DanceStep.earlySetOff false): a foot setting off early
  // is already on its way by then.
  function waiting(from: Omit<DanceStep, "id">[]) {
    return figureOf(
      from.map((step) => ({ ...step, earlySetOff: false as const })),
    );
  }
  const atRest = waiting(
    steps.map((step) => ({ ...step, swivel: "middle" as const })),
  );
  const end = figureDurationBeats(atRest);
  const startPose = atRest.startPose;

  // Each landing, and when its foot next sets off (or the figure ends).
  const landings = steps.flatMap((step, index) => {
    if (step.contact === "air" || staysDown(step)) return [];
    const next = steps.find(
      (other) =>
        other !== step &&
        other.partner === step.partner &&
        other.foot === step.foot &&
        other.beat > step.beat + 1e-9 &&
        !staysDown(other),
    );
    return [
      {
        index,
        restsUntil: next ? next.beat - 1 : end,
        facing: bodyHeadingBefore(step, steps, startPose),
      },
    ];
  });
  const target = landings.map(({ index, restsUntil }) => {
    const { partner, foot } = steps[index];
    return poseAtBeat(atRest, restsUntil)[partner][foot].position;
  });

  // Each landing's chord moved by `by` (the landing's spot moves with it).
  const shifted = (
    from: Omit<DanceStep, "id">[],
    shifts: Map<number, Point2D>,
  ) =>
    from.map((step, index) => {
      const by = shifts.get(index);
      if (!by) return step;
      const { facing } = landings.find((l) => l.index === index)!;
      return {
        ...step,
        movement: retarget(
          step.movement,
          facing,
          addPoints(chordOf(step.movement, facing), by),
        ),
      };
    });
  // How far each foot rests from where the file puts it.
  const offs = (from: Omit<DanceStep, "id">[]) => {
    const figure = waiting(from);
    return landings.map(({ index, restsUntil }, landing) => {
      const { partner, foot } = from[index];
      return subPoints(
        poseAtBeat(figure, restsUntil)[partner][foot].position,
        target[landing],
      );
    });
  };

  let placed = withTurns(steps);
  if (coupleTurns.length === 0) {
    // Every swivel moves its foot the same whatever its landing, so moving
    // each landing back by its error places it.
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const off = offs(placed);
      if (Math.max(...off.map((o) => Math.hypot(o.x, o.y)), 0) < TOLERANCE)
        return placed;
      placed = shifted(
        placed,
        new Map(
          landings.map(({ index }, landing) => [
            index,
            scalePoint(off[landing], -1),
          ]),
        ),
      );
    }
  } else {
    // Through a couple turn a landing moves both feet's resting places
    // (the turning centre is between them), so the landings are solved
    // together: Newton's method on every landing's spot at once, with the
    // couple turns worked out afresh each time.
    const H = 1e-6;
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const off = offs(placed);
      if (Math.max(...off.map((o) => Math.hypot(o.x, o.y)), 0) < TOLERANCE)
        return placed;
      const n = landings.length * 2;
      const residual = off.flatMap((o) => [o.x, o.y]);
      const jacobian: number[][] = residual.map(() => new Array(n).fill(0));
      landings.forEach(({ index }, landing) => {
        for (const [axis, by] of [
          [0, { x: H, y: 0 }],
          [1, { x: 0, y: H }],
        ] as const) {
          const nudged = offs(
            withTurns(shifted(placed, new Map([[index, by]]))),
          ).flatMap((o) => [o.x, o.y]);
          nudged.forEach((value, row) => {
            jacobian[row][2 * landing + axis] = (value - residual[row]) / H;
          });
        }
      });
      const step = solve(
        jacobian,
        residual.map((value) => -value),
      );
      if (!step) break;
      placed = withTurns(
        shifted(
          placed,
          new Map(
            landings.map(({ index }, landing) => [
              index,
              { x: step[2 * landing], y: step[2 * landing + 1] },
            ]),
          ),
        ),
      );
    }
  }
  throw new FigureError(
    `${name}: couldn't place the feet for their swivels (a foot still rests off where the file puts it)`,
  );
}

/** Solves `a x = b` by Gaussian elimination with partial pivoting, or
 *  null when `a` is singular. */
function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++)
      if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    if (Math.abs(m[p][c]) < 1e-12) return null;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}
