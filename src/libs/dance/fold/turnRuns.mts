/**
 * A dancer's smooth steps that follow one another and turn the body
 * (DanceStep.smooth) turn it along one curve, so the turning speed
 * changes gradually across the step boundaries instead of jumping.
 *
 * Left to itself each smooth step turns at its own steady rate (fold/
 * timing: an even step's progress is a straight line through its
 * count), so a run of them with different rates, such as a twist turn's
 * slower cross and quicker untwist, turns in a stepped speed: no stops,
 * but an instant change at every boundary. Here the body's facing over
 * the run is a monotone cubic (Fritsch-Butland slopes, a Hermite curve
 * through the facing at every boundary of the run). Every step still
 * reaches the same facing at the same moment, and the facing never
 * turns back or overshoots, but the speed is continuous inside the run.
 * At the run's start and end the speed is the first and last steps' own
 * steady rate, as without the curve, so the run begins and finishes as
 * before; only its inner joins are smoothed (owner's choice).
 *
 * Only the body's facing (and the standing foot's swivel with it, which
 * follows the same progress) uses the curve; foot travel, weight and the
 * rest of the body keep each step's own even timing.
 */

import { normalizeDegrees } from "../heading.mts";
import { isFreeFootFollow } from "../overlap.mts";
import type { DanceStep, Figure, Partner } from "../step.mts";

/** A smooth step's turn progress, 0-1, at `elapsed` beats into it. */
type TurnCurve = (elapsed: number) => number;

const cache = new WeakMap<readonly DanceStep[], Map<DanceStep, TurnCurve>>();

/**
 * The turn progress curve of `step` when it is part of a run of two or
 * more smooth turning steps of one dancer, each starting as the one
 * before ends; undefined otherwise (the step keeps stepTurnProgress).
 */
export function smoothTurnCurve(
  figure: Figure,
  step: DanceStep,
): TurnCurve | undefined {
  let curves = cache.get(figure.steps);
  if (!curves) {
    curves = buildCurves(figure);
    cache.set(figure.steps, curves);
  }
  return curves.get(step);
}

/** Two boundaries closer than this (beats) are the same moment. */
const SAME_BEAT = 1e-6;

function buildCurves(figure: Figure): Map<DanceStep, TurnCurve> {
  const curves = new Map<DanceStep, TurnCurve>();
  for (const partner of ["lead", "follow"] as Partner[]) {
    // The dancer's steps that set the body's facing, in time order, each
    // with the turn it makes from the facing before it.
    const steps = figure.steps
      .filter(
        (step) =>
          step.partner === partner && !isFreeFootFollow(step, figure.steps),
      )
      .sort((a, b) => a.beat - b.beat);
    let facing = figure.startPose[partner].orientation;
    const turns = steps.map((step) => {
      const turn = normalizeDegrees(step.orientation - facing + 180) - 180;
      facing = step.orientation;
      return { step, turn };
    });
    // Runs: consecutive smooth steps that turn, each starting as the one
    // before ends.
    let run: typeof turns = [];
    const close = () => {
      if (run.length >= 2) addRun(run, curves);
      run = [];
    };
    for (const entry of turns) {
      const turning = entry.step.smooth === true && entry.turn !== 0;
      if (!turning) {
        close();
        continue;
      }
      const last = run[run.length - 1];
      if (
        last &&
        Math.abs(entry.step.beat - (last.step.beat + last.step.duration)) >
          SAME_BEAT
      )
        close();
      run.push(entry);
    }
    close();
  }
  return curves;
}

/** A Hermite curve through the run's boundaries (see the module note). */
function addRun(
  run: { step: DanceStep; turn: number }[],
  curves: Map<DanceStep, TurnCurve>,
): void {
  const h = run.map(({ step }) => step.duration);
  const d = run.map(({ turn }, i) => turn / h[i]);
  const n = run.length;
  // Slopes at the boundaries, in degrees a beat: each end keeps its
  // step's steady rate; an inner boundary takes the Fritsch-Butland
  // weighted harmonic mean of the rates either side (0 where the turn
  // changes direction), which keeps the curve from overshooting.
  const m = Array.from({ length: n + 1 }, (_, i) => {
    if (i === 0) return d[0];
    if (i === n) return d[n - 1];
    const [d0, d1, h0, h1] = [d[i - 1], d[i], h[i - 1], h[i]];
    if (d0 * d1 <= 0) return 0;
    return (3 * (h0 + h1)) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1);
  });
  run.forEach(({ step, turn }, i) => {
    const [m0, m1, hi] = [m[i], m[i + 1], h[i]];
    curves.set(step, (elapsed) => {
      const t = Math.min(1, Math.max(0, elapsed / hi));
      const t2 = t * t;
      const t3 = t2 * t;
      // Turned so far within this step, in degrees (cubic Hermite with
      // the step's own turn as the rise).
      const turned =
        (-2 * t3 + 3 * t2) * turn +
        (t3 - 2 * t2 + t) * hi * m0 +
        (t3 - t2) * hi * m1;
      return turned / turn;
    });
  });
}
