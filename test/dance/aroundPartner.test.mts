import { test } from "node:test";
import assert from "node:assert/strict";
import {
  defineFigure,
  parseFigureDefinition,
} from "../../src/libs/dance/authoring.mts";
import { poseAtBeat } from "../../src/libs/dance/fold.mts";
import { bodyPosition } from "../../src/libs/dance/weight.mts";

/** One lead step from closed hold: his left foot travels `go` while he
 *  turns `turn` (clockwise positive, as a fraction string). The follow
 *  doesn't move, so the hold and partner checks are left out; this tests
 *  one dancer's foot and body route, so the feet checks are left out too. */
function walkRound(turn: string, right: boolean, extra: object = {}) {
  return defineFigure(
    parseFigureDefinition(
      {
        name: "Walk round",
        style: "waltz",
        time: "3/4",
        notes: "test",
        skipChecks: ["hold", "partner spacing", "crossed feet", "own feet"],
        steps: [
          {
            beat: 1,
            lead: {
              go: { forward: 0.2, right: -0.5 },
              foot: "L",
              ...(turn === "0"
                ? {}
                : { turn: right ? { right: turn } : { left: turn } }),
              path: "around the partner",
              ...extra,
            },
          },
        ],
        expectBeats: 3,
      },
      "test",
    ),
  );
}

function playable(authored: ReturnType<typeof walkRound>) {
  return {
    ...authored,
    id: "t",
    steps: authored.steps.map((step, index) => ({
      ...step,
      id: String(index),
    })),
  };
}

test('"around the partner": lands where the step says, on an arc turning through the whole turn', () => {
  const straight = defineFigure(
    parseFigureDefinition(
      {
        name: "Straight",
        style: "waltz",
        time: "3/4",
        notes: "test",
        skipChecks: ["hold", "partner spacing", "crossed feet", "own feet"],
        steps: [
          {
            beat: 1,
            lead: {
              go: { forward: 0.2, right: -0.5 },
              foot: "L",
              turn: { left: "3/8" },
            },
          },
        ],
        expectBeats: 3,
      },
      "test",
    ),
  );
  const round = walkRound("3/8", false);
  const landed = (f: typeof round) => f.endPose.lead.left.position;
  assert.ok(Math.abs(landed(round).x - landed(straight).x) < 1e-9);
  assert.ok(Math.abs(landed(round).y - landed(straight).y) < 1e-9);
  const step = round.steps[0];
  assert.equal(step.movement.type, "arc");
  if (step.movement.type !== "arc") return;
  // Turning left, the route curves left, and its direction turns through
  // the step's 3/8 turn: curvature times length is 135°.
  assert.ok(step.movement.curvature < 0);
  const swept =
    (-step.movement.curvature * step.movement.arcLength * 180) / Math.PI;
  assert.ok(Math.abs(swept - 135) < 1e-9, `swept ${swept}`);
  // It sets off half the turn right of the straight line to where it
  // lands (straight: 0.2 forward, 0.5 left, so 68.2° left of his facing),
  // the outside of the turn.
  const chord = (Math.atan2(-0.5, 0.2) * 180) / Math.PI;
  assert.ok(Math.abs((step.movement.setOff ?? 0) - (chord + 67.5)) < 1e-9);
});

test('"around the partner": the body goes round with the foot, and the step can say otherwise', () => {
  const round = walkRound("3/8", false);
  assert.equal(round.steps[0].bodyArc, true);
  assert.equal(
    walkRound("3/8", false, { bodyArc: false }).steps[0].bodyArc,
    false,
  );
  // Halfway through, the body is off the straight line to the same side
  // as the foot (to the right, the outside of a left turn).
  const figure = playable(round);
  const start = bodyPosition(poseAtBeat(figure, 0).lead);
  const end = bodyPosition(poseAtBeat(figure, 3).lead);
  const middle = bodyPosition(poseAtBeat(figure, 1.5).lead);
  const foot = poseAtBeat(figure, 1.5).lead.left.position;
  const side = (p: { x: number; y: number }) =>
    (end.x - start.x) * (p.y - start.y) - (end.y - start.y) * (p.x - start.x);
  assert.ok(side(middle) < 0, "body bulges right of its straight line");
  assert.ok(side(foot) < 0, "foot bulges right of the body's straight line");
});

test('"around the partner": needs a turn, and chooses its own set-off', () => {
  assert.throws(
    () => walkRound("0", false),
    /"around the partner" goes round the way the couple turns/,
  );
  assert.throws(
    () => walkRound("3/8", false, { pathSetOff: 30 }),
    /"around the partner" sets off where the arc does/,
  );
});
