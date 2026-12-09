import { test } from "node:test";
import assert from "node:assert/strict";

import { FigureError, defineFigure } from "../../src/libs/dance/authoring.mts";
import type { StepRow } from "../../src/libs/dance/authoring.mts";
import {
  figureDurationBeats,
  footEase,
  footTravelSpans,
  STEP_LEAD_SHARE,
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

test("earlySetOff: a foot setting off as the body turns a long way turns with the body, not back the short way", () => {
  // As in the book's Weave from Promenade Position (the lady's steps 1-3):
  // the foot of the third step leaves pointing 1/8 right of the body,
  // which is still turning 3/8 left on the second step, and lands 1/8
  // left of the body after another 3/8 left. From where it leaves to
  // where it lands is about half a turn, so the short way round is the
  // wrong way (against the body), and flips as the step starts.
  const authored = defineFigure({
    name: "Turning walks",
    style: "test",
    time: "4/4",
    steps: [
      {
        lead: { go: "forward", by: 0.5, pointing: { right: "1/8" } },
        length: "Q",
      },
      {
        lead: { go: "forward", by: 0.45, turn: { left: "3/8" } },
        length: "Q",
      },
      {
        lead: {
          go: "forward",
          by: 0.45,
          turn: { left: "3/8" },
          pointing: { left: "1/8" },
        },
        length: "Q",
      },
    ],
    skipChecks: [...SKIP],
  });
  const figure: Figure = {
    ...authored,
    id: "turning-far",
    steps: authored.steps.map((step, index) => ({
      ...step,
      id: String(index),
    })),
  };
  const foot = figure.steps[2].foot;
  const { from, to } = footTravelSpans(figure)[2];
  for (const options of [{}, { footEasing: footEase }]) {
    const heading = (beat: number) =>
      footHeading(poseAtBeat(figure, beat, options).lead, foot);
    // Turning left all the way from setting off to landing, in small
    // steps: no snap, and never back to the right.
    for (let beat = from; beat < to - 1e-9; beat += 1 / 128) {
      const turn =
        ((heading(beat + 1 / 128) - heading(beat) + 540) % 360) - 180;
      assert.ok(turn <= 1e-9 && turn > -10, `turns ${turn}° at ${beat}`);
    }
  }
});

test("footTravelSpans: a foot that sets off early travels from then, and the foot before arrives as it leaves", () => {
  const early = walks();
  const first = early.steps[0].duration;
  const second = early.steps[1].duration;
  const leaves = first - first / 4;
  // Each walk is a step forward, so its foot also sets off a share of its
  // travel late (STEP_LEAD_SHARE), after the body has started.
  const late = (from: number, to: number) => ({
    from: from + STEP_LEAD_SHARE * (to - from),
    to,
  });
  assert.deepEqual(footTravelSpans(early), [
    late(0, leaves),
    late(leaves, first + second),
  ]);
  // Waiting, each foot travels over its own count.
  assert.deepEqual(footTravelSpans(walks(false)), [
    late(0, first),
    late(first, first + second),
  ]);
});

test("earlySetOff: a step marked cross may start crossing the feet before its count, as its foot sets off", () => {
  // He steps forward on his left, drawn in a little towards his right,
  // then his right goes forward and across in front of it. Setting off
  // early, the right is already across as his left's count ends; that
  // crossing belongs to the step marked `cross`, not to the left's step.
  const steps = (earlySetOff?: false): StepRow[] => [
    { lead: { go: { forward: 0.4, right: 0.15 } }, length: "Q" },
    {
      lead: {
        go: { forward: 0.4, right: -0.6 },
        cross: true,
        ...(earlySetOff === false ? { earlySetOff } : {}),
      },
      length: "Q",
    },
  ];
  for (const earlySetOff of [undefined, false] as const)
    defineFigure({
      name: "Across",
      style: "test",
      time: "4/4",
      steps: steps(earlySetOff),
      skipChecks: ["own feet", "partner spacing", "hold"],
    });
});
