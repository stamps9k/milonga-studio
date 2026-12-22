import { test } from "node:test";
import assert from "node:assert/strict";

import {
  poseAtBeat,
  POINTED_FOOT_DEGREES,
} from "../../src/libs/dance/fold.mts";
import type { DanceStep, Figure } from "../../src/libs/dance/step.mts";

function close(actual: number, expected: number, epsilon = 1e-9) {
  assert.ok(
    Math.abs(actual - expected) < epsilon,
    `expected ${actual} to be close to ${expected}`,
  );
}

/** In waltz (even timing), the lead points his right to the side with no
 *  weight over beat 1, stays on his left over beat 2 (the right still
 *  extended: a second unweighted step on the left in place), then brings
 *  his weight back onto the right over beat 3. */
function extension(pointed = true): Figure {
  const pose = (rightX: number, weightLeft: number) => ({
    left: { position: { x: -0.1, y: 0 }, weight: weightLeft },
    right: { position: { x: rightX, y: 0 }, weight: 1 - weightLeft },
    orientation: 0,
    rise: 0,
  });
  const follow = {
    left: { position: { x: 0.1, y: 0.4 }, weight: 0.5 },
    right: { position: { x: -0.1, y: 0.4 }, weight: 0.5 },
    orientation: 180,
    rise: 0,
  };
  const step = (fields: Partial<DanceStep> & Pick<DanceStep, "id">) =>
    ({
      partner: "lead",
      foot: "right",
      beat: 1,
      duration: 1,
      movement: { type: "straight", direction: 0, distance: 0 },
      contact: "floor",
      weight: 0,
      orientation: 0,
      rise: 0,
      ...fields,
    }) as DanceStep;
  return {
    id: "extension",
    name: "Extension",
    style: "waltz",
    timeSignature: { beatsPerMeasure: 3, beatUnit: 4 },
    startPose: { lead: pose(0.1, 1), follow },
    endPose: { lead: pose(0.4, 0), follow },
    steps: [
      step({
        id: "1",
        movement: { type: "straight", direction: 90, distance: 0.3 },
        ...(pointed ? { pointed: true as const } : {}),
      }),
      step({ id: "2", foot: "left", beat: 2, weight: 1 }),
      step({ id: "3", beat: 3, weight: 1 }),
    ],
  };
}

const pointAt = (figure: Figure, beat: number) =>
  poseAtBeat(figure, beat).lead.right.point ?? 0;

test("pointed: the foot points as it travels, holds the point, and lowers as the weight comes back", () => {
  const figure = extension();
  assert.equal(pointAt(figure, 0), 0);
  const halfway = pointAt(figure, 0.5);
  assert.ok(halfway > 0 && halfway < POINTED_FOOT_DEGREES);
  close(pointAt(figure, 1), POINTED_FOOT_DEGREES);
  // Held while the other foot steps.
  close(pointAt(figure, 1.5), POINTED_FOOT_DEGREES);
  close(pointAt(figure, 2), POINTED_FOOT_DEGREES);
  // Lowered with the weight: half the weight, half the point.
  const back = poseAtBeat(figure, 2.5).lead.right;
  close(back.point ?? 0, POINTED_FOOT_DEGREES * back.weight, 1e-9);
  assert.equal(poseAtBeat(figure, 3).lead.right.point, undefined);
});

test("pointed: left out, nothing is pointed", () => {
  const figure = extension(false);
  for (const beat of [0.5, 1, 1.5, 2.5])
    assert.equal(poseAtBeat(figure, beat).lead.right.point, undefined);
});
