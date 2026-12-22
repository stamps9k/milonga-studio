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
 * the run is one cubic curve through the facing at every boundary of the
 * run: a clamped cubic spline, so both the speed and its rate of change
 * (the acceleration) are continuous across the boundaries. Every step
 * still reaches the same facing at the same moment. At the run's start
 * and end the speed is the first and last steps' own steady rate, as
 * without the curve, so the run begins and finishes as before; only its
 * inner joins are smoothed (owner's choice). A spline can overshoot: where
 * it would turn the body back at any point, the run falls back to
 * Fritsch-Butland slopes, which never do, keeping the speed continuous
 * but not the acceleration.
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
  // Slopes at the boundaries, in degrees a beat; each end keeps its
  // step's steady rate.
  const spline = splineSlopes(h, d);
  const m = spline.every(
    (_, i) =>
      i === n || segmentKeepsTurning(h[i], d[i], spline[i], spline[i + 1]),
  )
    ? spline
    : monotoneSlopes(h, d);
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

/**
 * A clamped cubic spline's slopes: the ends at `d[0]` and `d[n - 1]`, and
 * at each inner boundary the slope that makes the acceleration match on
 * both sides (the usual tridiagonal system, solved by the Thomas
 * algorithm). `h` are the steps' lengths in beats, `d` their steady rates.
 */
function splineSlopes(h: number[], d: number[]): number[] {
  const n = h.length;
  const m = new Array<number>(n + 1).fill(0);
  m[0] = d[0];
  m[n] = d[n - 1];
  if (n < 2) return m;
  // Rows i = 1..n-1: h[i] m[i-1] + 2(h[i-1] + h[i]) m[i] + h[i-1] m[i+1]
  //   = 3 (h[i] d[i-1] + h[i-1] d[i]), with m[0] and m[n] known.
  const size = n - 1;
  const diag: number[] = [];
  const rhs: number[] = [];
  for (let i = 1; i <= size; i++) {
    diag.push(2 * (h[i - 1] + h[i]));
    rhs.push(3 * (h[i] * d[i - 1] + h[i - 1] * d[i]));
  }
  rhs[0] -= h[1] * m[0];
  rhs[size - 1] -= h[n - 2] * m[n];
  const lower = (i: number) => h[i + 1]; // coefficient of m[i] in row i+1
  const upper = (i: number) => h[i - 1]; // coefficient of m[i+1] in row i
  for (let k = 1; k < size; k++) {
    const factor = lower(k) / diag[k - 1];
    diag[k] -= factor * upper(k);
    rhs[k] -= factor * rhs[k - 1];
  }
  m[size] = rhs[size - 1] / diag[size - 1];
  for (let k = size - 2; k >= 0; k--)
    m[k + 1] = (rhs[k] - upper(k + 1) * m[k + 2]) / diag[k];
  return m;
}

/** Fritsch-Butland slopes: each inner boundary takes a weighted harmonic
 *  mean of the rates either side (0 where the turn changes direction),
 *  so the curve never overshoots. */
function monotoneSlopes(h: number[], d: number[]): number[] {
  const n = h.length;
  return Array.from({ length: n + 1 }, (_, i) => {
    if (i === 0) return d[0];
    if (i === n) return d[n - 1];
    const [d0, d1, h0, h1] = [d[i - 1], d[i], h[i - 1], h[i]];
    if (d0 * d1 <= 0) return 0;
    return (3 * (h0 + h1)) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1);
  });
}

/** Whether a Hermite segment of `h` beats with steady rate `d` and end
 *  slopes `m0`, `m1` turns the same way throughout: its speed is a
 *  quadratic in time, so check both ends and its turning point. */
function segmentKeepsTurning(
  h: number,
  d: number,
  m0: number,
  m1: number,
): boolean {
  // Speed at t in [0, 1]: m0 + (6d - 4m0 - 2m1) t + (3m0 + 3m1 - 6d) t^2.
  const b = 6 * d - 4 * m0 - 2 * m1;
  const a = 3 * m0 + 3 * m1 - 6 * d;
  const speeds = [m0, m1];
  if (a !== 0) {
    const t = -b / (2 * a);
    if (t > 0 && t < 1) speeds.push(m0 + b * t + a * t * t);
  }
  return speeds.every((speed) => speed * d >= -1e-9);
}
