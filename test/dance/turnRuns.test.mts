import { test } from "node:test";
import assert from "node:assert/strict";

import { poseAtBeat } from "../../src/libs/dance/fold.mts";
import { smoothTurnCurve } from "../../src/libs/dance/fold/turnRuns.mts";
import type { DanceStep, Figure } from "../../src/libs/dance/step.mts";

function close(actual: number, expected: number, epsilon = 1e-9) {
  assert.ok(
    Math.abs(actual - expected) < epsilon,
    `expected ${actual} to be close to ${expected}`,
  );
}

/** The lead turns right in place on three smooth steps, 30° over a
 *  slow, then 90° and 45° over two quicks (facings 30, 120, 165); the
 *  follow stands. `smooth` false leaves the last step out of the run. */
function turningFigure(
  lastSmooth = true,
  facings: [number, number, number] = [30, 120, 165],
  durations: [number, number, number] = [1, 0.5, 0.5],
): Figure {
  const pose = (orientation: number) => ({
    left: { position: { x: -0.1, y: 0 }, weight: 0.5 },
    right: { position: { x: 0.1, y: 0 }, weight: 0.5 },
    orientation,
    rise: 0,
  });
  const follow = {
    left: { position: { x: 0.1, y: 0.4 }, weight: 0.5 },
    right: { position: { x: -0.1, y: 0.4 }, weight: 0.5 },
    orientation: 180,
    rise: 0,
  };
  const step = (
    id: string,
    foot: "left" | "right",
    beat: number,
    duration: number,
    orientation: number,
    smooth = true,
  ): DanceStep => ({
    id,
    partner: "lead",
    foot,
    beat,
    duration,
    movement: { type: "straight", direction: 0, distance: 0 },
    contact: "floor",
    weight: 1,
    orientation,
    rise: 0,
    ...(smooth ? { smooth: true as const } : {}),
  });
  return {
    id: "turning",
    name: "Turning",
    style: "tango",
    timeSignature: { beatsPerMeasure: 2, beatUnit: 4 },
    startPose: { lead: pose(0), follow },
    endPose: { lead: pose(facings[2]), follow },
    steps: [
      step("1", "left", 1, durations[0], facings[0]),
      step("2", "right", 1 + durations[0], durations[1], facings[1]),
      step(
        "3",
        "left",
        1 + durations[0] + durations[1],
        durations[2],
        facings[2],
        lastSmooth,
      ),
    ],
  };
}

const facing = (figure: Figure, beat: number) =>
  poseAtBeat(figure, beat).lead.orientation;
/** Turning speed in degrees a beat, measured over a short interval. */
const speed = (figure: Figure, beat: number, dt = 1e-5) =>
  (facing(figure, beat + dt) - facing(figure, beat - dt)) / (2 * dt);

test("smoothTurnCurve: each step still reaches its facing at its boundary", () => {
  const figure = turningFigure();
  close(facing(figure, 1), 30, 1e-9);
  close(facing(figure, 1.5), 120, 1e-9);
  close(facing(figure, 2), 165, 1e-9);
});

test("smoothTurnCurve: the turning speed is continuous across smooth step boundaries", () => {
  const figure = turningFigure();
  for (const boundary of [1, 1.5]) {
    const before = speed(figure, boundary - 1e-4);
    const after = speed(figure, boundary + 1e-4);
    assert.ok(
      Math.abs(after - before) < 0.5,
      `speed jumps from ${before} to ${after} at beat ${boundary}`,
    );
  }
});

test("smoothTurnCurve: the run starts and ends at its first and last steps' own rates, and never turns back", () => {
  const figure = turningFigure();
  close(speed(figure, 1e-4), 30, 0.1);
  close(speed(figure, 2 - 1e-4), 90, 0.1);
  let before = facing(figure, 0);
  for (let beat = 1 / 64; beat <= 2 + 1e-9; beat += 1 / 64) {
    const now = facing(figure, beat);
    assert.ok(now >= before - 1e-9, `turns back at beat ${beat}`);
    before = now;
  }
});

test("smoothTurnCurve: a step outside a run keeps its own timing", () => {
  const figure = turningFigure(false);
  // The last step is staccato, not in the run: its own action share.
  assert.equal(smoothTurnCurve(figure, figure.steps[2]), undefined);
  assert.ok(smoothTurnCurve(figure, figure.steps[0]));
  // A run of one step is no run: alone, a smooth step turns evenly.
  const single: Figure = { ...figure, steps: [figure.steps[0]] };
  assert.equal(smoothTurnCurve(single, single.steps[0]), undefined);
  close(facing(single, 0.5), 15);
});

test("smoothTurnCurve: the acceleration is continuous across smooth step boundaries too", () => {
  // A gradual speed-up, as a twist turn's: 77°, 55° and 63°.
  const figure = turningFigure(true, [77, 132, 195]);
  // Change of speed over a small interval either side of each boundary.
  const acceleration = (beat: number, dt = 1e-3) =>
    (speed(figure, beat + dt) - speed(figure, beat - dt)) / (2 * dt);
  for (const boundary of [1, 1.5]) {
    const before = acceleration(boundary - 4e-3);
    const after = acceleration(boundary + 4e-3);
    assert.ok(
      Math.abs(after - before) < 20,
      `acceleration jumps from ${before} to ${after} at beat ${boundary}`,
    );
  }
});

test("smoothTurnCurve: where a spline would turn the body back, the run still never does", () => {
  // A small turn, a big quick one, then a small one again: a spline
  // through these facings would swing back on the slow steps.
  const figure = turningFigure(true, [5, 95, 100], [1, 0.25, 1]);
  close(facing(figure, 1), 5, 1e-9);
  close(facing(figure, 1.25), 95, 1e-9);
  let before = facing(figure, 0);
  for (let beat = 1 / 128; beat <= 2.25 + 1e-9; beat += 1 / 128) {
    const now = facing(figure, beat);
    assert.ok(now >= before - 1e-9, `turns back at beat ${beat}`);
    before = now;
  }
});
