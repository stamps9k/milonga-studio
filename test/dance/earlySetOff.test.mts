import { test } from "node:test";
import assert from "node:assert/strict";

import { FigureError, defineFigure } from "../../src/libs/dance/authoring.mts";
import type { StepRow } from "../../src/libs/dance/authoring.mts";
import {
  figureDurationBeats,
  footEase,
  poseAtBeat,
} from "../../src/libs/dance/fold.mts";
import { footHeading } from "../../src/libs/dance/pose.mts";
import type { Figure } from "../../src/libs/dance/step.mts";

// A foot released by a step that takes all the weight onto the other
// foot sets off on its next step during the last quarter of that step,
// rather than waiting, fully extended, for its own count. Its path,
// landing and weight timing stay the step's own. `earlySetOff: false`
// keeps it waiting.

const SKIP = ["crossed feet", "own feet", "partner spacing", "hold"] as const;

function walks(earlySetOff?: false): Figure {
  const steps: StepRow[] = [
    { lead: { go: "forward", by: 0.5 }, length: "Q" },
    {
      lead: {
        go: "forward",
        by: 0.5,
        ...(earlySetOff === false ? { earlySetOff } : {}),
      },
      length: "Q",
    },
  ];
  const authored = defineFigure({
    name: "Walks",
    style: "test",
    time: "4/4",
    steps,
    skipChecks: [...SKIP],
  });
  return {
    ...authored,
    id: "walks",
    steps: authored.steps.map((step, index) => ({
      ...step,
      id: String(index),
    })),
  };
}

const gap = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);

test("earlySetOff: a released foot sets off in the last quarter of the step before, along its own path", () => {
  const early = walks();
  const waiting = walks(false);
  const second = early.steps[1];
  const foot = second.foot;
  const start = early.startPose.lead[foot].position;
  const first = early.steps[0].duration;
  // At rest until the last quarter of the first step...
  assert.ok(
    gap(poseAtBeat(early, 0.74 * first).lead[foot].position, start) < 1e-9,
  );
  // ...then on its way by the first step's end, where the waiting foot
  // still rests.
  const atCount = poseAtBeat(early, first).lead[foot].position;
  assert.ok(gap(atCount, start) > 0.05, `moved ${gap(atCount, start)}`);
  assert.ok(gap(poseAtBeat(waiting, first).lead[foot].position, start) < 1e-9);
  // Ahead of the waiting foot all the way, and on the same landing.
  const end = figureDurationBeats(early);
  for (let beat = first; beat < end; beat += 1 / 16) {
    const a = poseAtBeat(early, beat).lead[foot].position;
    const b = poseAtBeat(waiting, beat).lead[foot].position;
    assert.ok(gap(a, start) >= gap(b, start) - 1e-9, `at ${beat}`);
  }
  assert.deepEqual(early.endPose, waiting.endPose);
  // The weight keeps the steps' own counts.
  for (const beat of [0.5, 0.9, 1, 1.5])
    assert.ok(
      Math.abs(
        poseAtBeat(early, beat).lead[foot].weight -
          poseAtBeat(waiting, beat).lead[foot].weight,
      ) < 1e-9,
      `weight at ${beat}`,
    );
});

test("earlySetOff: a foot held where it is doesn't set off", () => {
  // The released foot's next step holds it in place (a check held through
  // its count), so it stays put.
  const authored = defineFigure({
    name: "Held",
    style: "test",
    time: "4/4",
    steps: [
      { lead: { go: "forward", by: 0.5 }, length: "Q" },
      { lead: { go: "in place", weight: false }, length: "Q" },
    ],
    skipChecks: [...SKIP],
  });
  const held: Figure = {
    ...authored,
    id: "held",
    steps: authored.steps.map((step, index) => ({
      ...step,
      id: String(index),
    })),
  };
  const foot = held.steps[1].foot;
  const start = held.startPose.lead[foot].position;
  for (let beat = 0; beat <= 2; beat += 1 / 16)
    assert.ok(
      gap(poseAtBeat(held, beat).lead[foot].position, start) < 1e-9,
      `at ${beat}`,
    );
});

test("earlySetOff: refused on a step that doesn't move the foot on the floor", () => {
  assert.throws(
    () =>
      defineFigure({
        name: "Held",
        style: "test",
        time: "4/4",
        steps: [
          { lead: { go: "forward", by: 0.5 }, length: "Q" },
          {
            lead: { go: "in place", weight: false, earlySetOff: false },
            length: "Q",
          },
        ],
        skipChecks: [...SKIP],
      }),
    (error) =>
      error instanceof FigureError &&
      /needs a step that moves the foot on the floor/.test(error.message),
  );
});

test("earlySetOff: a foot setting off early turns as it travels, without a snap as its step starts", () => {
  const authored = defineFigure({
    name: "Turning walks",
    style: "test",
    time: "4/4",
    steps: [
      { lead: { go: "forward", by: 0.5, turn: { right: "1/8" } }, length: "Q" },
      { lead: { go: "forward", by: 0.5, turn: { right: "1/8" } }, length: "Q" },
    ],
    skipChecks: [...SKIP],
  });
  const figure: Figure = {
    ...authored,
    id: "turning",
    steps: authored.steps.map((step, index) => ({
      ...step,
      id: String(index),
    })),
  };
  const foot = figure.steps[1].foot;
  for (const options of [{}, { footEasing: footEase }]) {
    const heading = (beat: number) =>
      footHeading(poseAtBeat(figure, beat, options).lead, foot);
    const jump = Math.abs(heading(1 + 1e-6) - heading(1 - 1e-6));
    assert.ok(jump < 0.01, `heading jumps ${jump}° as the step starts`);
  }
});
