import { test } from "node:test";
import assert from "node:assert/strict";

import { FigureError, defineFigure } from "../../src/libs/dance/authoring.mts";
import type {
  FigureDefinition,
  StepRow,
} from "../../src/libs/dance/authoring.mts";
import { applyTransform } from "../../src/libs/dance/floor.mts";
import { figureDurationBeats, poseAtBeat } from "../../src/libs/dance/fold.mts";
import type { Figure } from "../../src/libs/dance/step.mts";

// A step's "lean" tips the upper body from the hips: DanceStep.lean, in
// degrees forward (negative back) and to the right of the chest.

const SKIP = ["crossed feet", "own feet", "partner spacing", "hold"] as const;

function define(steps: StepRow[]): Figure {
  const definition: FigureDefinition = {
    name: "Lean",
    style: "test",
    time: "4/4",
    steps,
    skipChecks: [...SKIP],
  };
  const authored = defineFigure(definition);
  return {
    ...authored,
    id: "lean",
    steps: authored.steps.map((step, index) => ({
      ...step,
      id: String(index),
    })),
  };
}

const close = (actual: number | undefined, expected: number) =>
  assert.ok(
    Math.abs((actual ?? 0) - expected) < 1e-9,
    `${actual} is not ${expected}`,
  );

// Step back leaning back 12° and 4° left, hold it on the free foot for a
// slow, then step forward upright.
const leaning: StepRow[] = [
  {
    follow: { go: "back", by: 0.3, lean: { forward: -12, right: -4 } },
    length: "S",
  },
  {
    follow: {
      go: "in place",
      weight: false,
      lean: { forward: -12, right: -4 },
    },
    length: "S",
  },
  { follow: { go: "forward", by: 0.3 }, length: "S" },
];

test("lean: grows steadily over its step, holds on an in-place step and goes back over the next that leaves it out", () => {
  const figure = define(leaning);
  const slow = figureDurationBeats(figure) / 3;
  const at = (beat: number) => poseAtBeat(figure, beat).follow.lean;
  assert.equal(at(0), undefined);
  close(at(slow / 2)?.forward, -6);
  close(at(slow / 2)?.right, -2);
  for (const share of [1, 1.5, 2]) {
    close(at(share * slow)?.forward, -12);
    close(at(share * slow)?.right, -4);
  }
  close(at(2.5 * slow)?.forward, -6);
  assert.equal(at(3 * slow), undefined);
  assert.equal(figure.endPose.follow.lean, undefined);
  // The lead, who has no steps, stays upright throughout.
  assert.equal(poseAtBeat(figure, slow).lead.lean, undefined);
});

test("lean: placing a pose on the floor keeps it, since it is measured from the chest", () => {
  const figure = define(leaning);
  const pose = poseAtBeat(figure, figureDurationBeats(figure) / 3);
  const placed = applyTransform(
    { position: { x: 1, y: 2 }, rotation: 90 },
    pose,
  );
  assert.deepEqual(placed.follow.lean, pose.follow.lean);
});

test("lean: refused on a step that neither takes weight nor holds the body, beyond 30°, and left leaning at the end", () => {
  const refused = (steps: StepRow[], message: RegExp) =>
    assert.throws(
      () => define(steps),
      (error) => error instanceof FigureError && message.test(error.message),
    );
  refused(
    [
      {
        follow: {
          go: "back",
          by: 0.3,
          weight: false,
          lean: { forward: -10 },
        },
        length: "S",
      },
    ],
    /needs a step that takes weight/,
  );
  refused(
    [
      { follow: { go: "back", by: 0.3, lean: { forward: -35 } }, length: "S" },
      { follow: { go: "forward", by: 0.3 }, length: "S" },
    ],
    /at most 30° either way/,
  );
  refused(
    [{ follow: { go: "back", by: 0.3, lean: { right: 5 } }, length: "S" }],
    /ends leaning 0° forward and 5° right/,
  );
});
