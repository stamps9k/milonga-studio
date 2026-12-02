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

// A step's "head" turns the head from the chest and tips it on the neck:
// DanceStep.head, in degrees (turn clockwise, tilt forward).

const SKIP = ["crossed feet", "own feet", "partner spacing", "hold"] as const;

function define(steps: StepRow[]): Figure {
  const definition: FigureDefinition = {
    name: "Head",
    style: "test",
    time: "4/4",
    steps,
    skipChecks: [...SKIP],
  };
  const authored = defineFigure(definition);
  return {
    ...authored,
    id: "head",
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

// Step back looking an eighth to the left, hold it on the free foot while
// the head tips back 10°, then step forward with the head neutral.
const looking: StepRow[] = [
  {
    follow: { go: "back", by: 0.3, head: { turn: { left: "1/8" } } },
    length: "S",
  },
  {
    follow: {
      go: "in place",
      weight: false,
      head: { turn: { left: "1/8" }, tilt: -10 },
    },
    length: "S",
  },
  { follow: { go: "forward", by: 0.3 }, length: "S" },
];

test("head: turns and tips steadily over its steps, and comes back over the next that leaves it out", () => {
  const figure = define(looking);
  const slow = figureDurationBeats(figure) / 3;
  const at = (beat: number) => poseAtBeat(figure, beat).follow.head;
  assert.equal(at(0), undefined);
  close(at(slow / 2)?.turn, -22.5);
  close(at(slow)?.turn, -45);
  close(at(slow)?.tilt, 0);
  close(at(1.5 * slow)?.tilt, -5);
  close(at(2 * slow)?.turn, -45);
  close(at(2 * slow)?.tilt, -10);
  close(at(2.5 * slow)?.turn, -22.5);
  assert.equal(at(3 * slow), undefined);
  // The chest and hips don't move with it.
  assert.equal(poseAtBeat(figure, slow).follow.chestTurn, undefined);
  assert.equal(poseAtBeat(figure, slow).follow.orientation, 180);
});

test("head: placing a pose on the floor keeps it, since it is measured from the chest", () => {
  const figure = define(looking);
  const pose = poseAtBeat(figure, (2 * figureDurationBeats(figure)) / 3);
  const placed = applyTransform(
    { position: { x: 1, y: 2 }, rotation: 90 },
    pose,
  );
  assert.deepEqual(placed.follow.head, pose.follow.head);
});

test("head: refused on a step that neither takes weight nor holds the body, beyond its limits, and left turned at the end", () => {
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
          head: { tilt: -10 },
        },
        length: "S",
      },
    ],
    /needs a step that takes weight/,
  );
  refused(
    [
      {
        follow: { go: "back", by: 0.3, head: { turn: { left: "3/8" } } },
        length: "S",
      },
      { follow: { go: "forward", by: 0.3 }, length: "S" },
    ],
    /at most 90° either way/,
  );
  refused(
    [
      { follow: { go: "back", by: 0.3, head: { tilt: -40 } }, length: "S" },
      { follow: { go: "forward", by: 0.3 }, length: "S" },
    ],
    /at most 30° either way/,
  );
  refused(
    [{ follow: { go: "back", by: 0.3, head: { tilt: 5 } }, length: "S" }],
    /head ends turned 0° and tilted 5°/,
  );
});
