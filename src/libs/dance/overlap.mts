/** Structural timing for one supporting action and its free-foot follows. */
import { angleBetweenDegrees, lerpAngleDegrees } from "./heading.mts";
import type { Pose } from "./pose.mts";
import type { DanceStep } from "./step.mts";

type TimedStep = Pick<
  DanceStep,
  "partner" | "foot" | "beat" | "duration" | "weight" | "contact"
>;
const overlaps = (a: TimedStep, b: TimedStep) =>
  a.partner === b.partner &&
  a.beat < b.beat + b.duration - 1e-9 &&
  b.beat < a.beat + a.duration - 1e-9;

/** A free-foot path can follow the other foot's weight-taking action. It
 * controls only that foot's position, direction and pitch, never the frame,
 * rise, pelvis or weight transfer. Non-overlapping unweighted steps keep
 * their ordinary collection/embellishment behaviour. */
export function isFreeFootFollow(
  step: TimedStep,
  steps: readonly TimedStep[],
): boolean {
  return (
    step.weight === 0 &&
    step.contact !== "air" &&
    steps.some(
      (other) =>
        other !== step &&
        other.foot !== step.foot &&
        other.weight > 0 &&
        other.contact !== "air" &&
        overlaps(step, other),
    )
  );
}

/** Structural timing checks shared by authoring and snapshot import. */
export function stepOverlapError(
  steps: readonly TimedStep[],
): string | undefined {
  const sorted = [...steps].sort((a, b) => a.beat - b.beat);
  for (let i = 0; i < sorted.length; i++)
    for (let j = i + 1; j < sorted.length; j++) {
      const a = sorted[i],
        b = sorted[j];
      if (b.beat >= a.beat + a.duration - 1e-9) break;
      if (!overlaps(a, b)) continue;
      if (
        a.foot === b.foot ||
        a.contact === "air" ||
        b.contact === "air" ||
        (a.weight === 0) === (b.weight === 0)
      )
        return `${a.partner} steps overlap on beat ${b.beat}`;
    }
  for (const free of sorted.filter((s) => isFreeFootFollow(s, steps))) {
    let covered = free.beat;
    for (const driver of sorted.filter(
      (s) =>
        s.partner === free.partner &&
        s.foot !== free.foot &&
        s.weight > 0 &&
        s.contact !== "air",
    )) {
      if (driver.beat > covered + 1e-9) break;
      if (driver.beat + driver.duration > covered)
        covered = driver.beat + driver.duration;
    }
    if (covered < free.beat + free.duration - 1e-9)
      return `${free.partner} free-foot path extends beyond its supporting action`;
  }
}

/** Actual body frame when an action starts. Free-foot follows do not drive it. */
/**
 * Whether a step's body goes round an arc by default (DanceStep.bodyArc
 * left out): it takes weight on the floor and turns, and while it does
 * the partner, on a step of their own that takes weight, turns the same
 * way. Turning together, the couple rotates about a shared centre and
 * each body travels round it; where the partners turn opposite ways
 * (opening into or closing from promenade) or only one turns, the turn
 * is a change of shape, not travel round a centre, and the body goes
 * straight. Provisional.
 */
export function turnsWithPartner(
  step: Omit<DanceStep, "id">,
  steps: readonly Omit<DanceStep, "id">[],
  start: Pose,
): boolean {
  const turn = (s: Omit<DanceStep, "id">) =>
    s.weight > 0 && s.contact !== "air" && !isFreeFootFollow(s, steps)
      ? angleBetweenDegrees(bodyHeadingBefore(s, steps, start), s.orientation)
      : 0;
  const mine = turn(step);
  if (Math.abs(mine) < 1e-6) return false;
  return steps.some(
    (other) =>
      other.partner !== step.partner &&
      other.beat < step.beat + step.duration - 1e-9 &&
      other.beat + other.duration > step.beat + 1e-9 &&
      Math.sign(turn(other)) === Math.sign(mine) &&
      Math.abs(turn(other)) >= 1e-6,
  );
}

export function bodyHeadingBefore(
  step: Omit<DanceStep, "id">,
  steps: readonly Omit<DanceStep, "id">[],
  start: Pose,
): number {
  let facing = start[step.partner].orientation;
  for (const driver of [...steps]
    .filter((s) => s.partner === step.partner && !isFreeFootFollow(s, steps))
    .sort((a, b) => a.beat - b.beat)) {
    if (driver === step || driver.beat >= step.beat - 1e-9) break;
    if (driver.beat + driver.duration <= step.beat + 1e-9)
      facing = driver.orientation;
    else
      return lerpAngleDegrees(
        facing,
        driver.orientation,
        (step.beat - driver.beat) / driver.duration,
      );
  }
  return facing;
}
