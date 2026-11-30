import { test } from "node:test";
import assert from "node:assert/strict";

import { FigureError, defineFigure } from "../../src/libs/dance/authoring.mts";
import type { CurvedPath, StepRow } from "../../src/libs/dance/authoring.mts";
import { figureDurationBeats, poseAtBeat } from "../../src/libs/dance/fold.mts";
import type { Figure } from "../../src/libs/dance/step.mts";
import { bodyPosition } from "../../src/libs/dance/weight.mts";

// By default a step's weight waits while the stepping foot curves out (or
// passes the standing foot), so the body keeps near where a straight step
// would put it. `steadyBody: false` moves the weight steadily, and the
// body swings out with the foot.

function figure(path: CurvedPath | undefined, steadyBody: boolean): Figure {
  const steps: StepRow[] = [
    {
      lead: {
        go: "forward",
        by: 0.5,
        turn: { right: "1/4" },
        ...(path ? { path } : {}),
        ...(steadyBody ? {} : { steadyBody: false }),
        // Straight, so the body is where the weighted feet put it, and
        // the standing foot turning flat, so it stays put.
        bodyArc: false,
        swivel: "middle",
      },
      length: "S",
    },
  ];
  const authored = defineFigure({
    name: "Steady",
    style: "test",
    time: "4/4",
    steps,
    skipChecks: ["crossed feet", "own feet", "partner spacing", "hold"],
  });
  return {
    ...authored,
    id: "steady",
    steps: authored.steps.map((step, index) => ({
      ...step,
      id: String(index),
    })),
  };
}

const body = (f: Figure, beat: number) =>
  bodyPosition(poseAtBeat(f, beat).lead);
const gap = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);

test("steadyBody: the weight waits for a curving foot, so the body stays nearer the straight step's", () => {
  const curved = figure("around the standing foot", true);
  const straight = figure(undefined, true);
  const swinging = figure("around the standing foot", false);
  const end = figureDurationBeats(curved);
  let steadyOff = 0,
    swingingOff = 0;
  for (let i = 0; i <= 32; i++) {
    const beat = (i / 32) * end;
    steadyOff = Math.max(
      steadyOff,
      gap(body(curved, beat), body(straight, beat)),
    );
    swingingOff = Math.max(
      swingingOff,
      gap(body(swinging, beat), body(straight, beat)),
    );
    // The body is where the weighted feet put it: no offset is added.
    assert.equal(poseAtBeat(curved, beat).lead.bodyOffset, undefined);
  }
  assert.ok(
    steadyOff < 0.75 * swingingOff,
    `steady ${steadyOff} m against ${swingingOff} m off the straight step's body`,
  );
  // Halfway, the foot is out on its curve carrying less of the weight
  // than if the body followed it, and it still lands in the same place
  // with all of it.
  const middle = end / 2;
  assert.ok(
    poseAtBeat(curved, middle).lead.left.weight <
      poseAtBeat(swinging, middle).lead.left.weight,
  );
  assert.ok(
    gap(
      poseAtBeat(curved, middle).lead.left.position,
      poseAtBeat(straight, middle).lead.left.position,
    ) > 0.05,
  );
  assert.deepEqual(curved.endPose, swinging.endPose);
});

test("steadyBody: refused on a step that takes no weight", () => {
  assert.throws(
    () =>
      defineFigure({
        name: "Steady",
        style: "test",
        time: "4/4",
        steps: [
          {
            lead: {
              go: "forward",
              by: 0.4,
              weight: false,
              steadyBody: false,
            },
            length: "S",
          },
        ],
        skipChecks: ["crossed feet", "own feet", "partner spacing", "hold"],
      }),
    (error) =>
      error instanceof FigureError &&
      /needs a step that takes weight/.test(error.message),
  );
});
