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
import { figureDurationBeats, poseAtBeat, turnsOnTheSpot } from "../fold.mts";
import {
  angleBetweenDegrees,
  headingToUnitVector,
  normalizeDegrees,
  subPoints,
} from "../heading.mts";
import type { Point2D } from "../pose.mts";
import type { DanceStep, Figure, Movement } from "../step.mts";
import { FigureError } from "./definition.mts";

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
  if (movement.type === "straight") {
    const unit = headingToUnitVector(movement.direction);
    return { x: unit.x * movement.distance, y: unit.y * movement.distance };
  }
  // As arcEndpoint in fold/paths.mts: the landing spot is theta round
  // from the set-off heading, where the arc turns through 2·theta.
  const radians = (movement.curvature * movement.arcLength) / 2;
  const chord = (2 * Math.sin(radians)) / movement.curvature;
  const unit = headingToUnitVector(
    facing + (movement.setOff ?? 0) + radians * RAD_TO_DEG,
  );
  return { x: unit.x * chord, y: unit.y * chord };
}

/**
 * The same kind of movement, reaching `chord` instead. A straight step
 * goes straight there; an arc keeps the heading it sets off along, as
 * curveAround in moves.mts builds it, and bends to reach the new spot.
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
  const before = (movement.curvature * movement.arcLength) / 2;
  // The new spot's angle from the set-off heading, kept on the same
  // side as the old one (an arc round a standing foot may sweep more
  // than half a circle).
  const was = before * RAD_TO_DEG;
  const theta =
    (was +
      angleBetweenDegrees(normalizeDegrees(setOff + was), headingOf(chord))) /
    RAD_TO_DEG;
  if (Math.abs(Math.sin(theta)) < 1e-12)
    return { type: "straight" as const, direction: headingOf(chord), distance };
  return {
    ...movement,
    curvature: (2 * Math.sin(theta)) / distance,
    arcLength: (distance * theta) / Math.sin(theta),
  };
}

/**
 * The steps, with every landing moved so the foot comes to rest where
 * `steps` put it once it has swivelled. `figureOf` builds a figure to
 * play from steps.
 */
export function placeForSwivels(
  name: string,
  figureOf: (steps: Omit<DanceStep, "id">[]) => Figure,
  steps: Omit<DanceStep, "id">[],
  settles: ReadonlySet<number> = new Set(),
): Omit<DanceStep, "id">[] {
  // A foot staying down ("in place", a pivot) isn't put down, unless the
  // step lets it settle: then it is placed like a landing.
  const staysDown = (step: Omit<DanceStep, "id">) =>
    turnsOnTheSpot(step as DanceStep) && !settles.has(steps.indexOf(step));
  // Where a foot rests is measured with every foot waiting for its
  // step's count (DanceStep.earlySetOff false): a foot setting off early
  // is already on its way by then.
  const waiting = (from: Omit<DanceStep, "id">[]) =>
    figureOf(from.map((step) => ({ ...step, earlySetOff: false as const })));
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

  let placed = steps;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const figure = waiting(placed);
    let worst = 0;
    const moved = [...placed];
    landings.forEach(({ index, restsUntil, facing }, landing) => {
      const { partner, foot, movement } = placed[index];
      const off = subPoints(
        poseAtBeat(figure, restsUntil)[partner][foot].position,
        target[landing],
      );
      worst = Math.max(worst, Math.hypot(off.x, off.y));
      moved[index] = {
        ...placed[index],
        movement: retarget(
          movement,
          facing,
          subPoints(chordOf(movement, facing), off),
        ),
      };
    });
    if (worst < TOLERANCE) return placed;
    placed = moved;
  }
  throw new FigureError(
    `${name}: couldn't place the feet for their swivels (a foot still rests off where the file puts it)`,
  );
}
