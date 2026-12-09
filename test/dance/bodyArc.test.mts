import { test } from "node:test";
import assert from "node:assert/strict";

import { FigureError, defineFigure } from "../../src/libs/dance/authoring.mts";
import type { StepRow } from "../../src/libs/dance/authoring.mts";
import {
  bodyArcOffset,
  DEFAULT_BODY_ARC_TURN,
  figureDurationBeats,
  poseAtBeat,
} from "../../src/libs/dance/fold.mts";
import type { Point2D } from "../../src/libs/dance/pose.mts";
import type { Figure } from "../../src/libs/dance/step.mts";
import { bodyPosition } from "../../src/libs/dance/weight.mts";

// A turning step takes the body round an arc that turns with the body:
// by up to an eighth of a turn by default when the partner turns the
// same way, by the whole turn with `bodyArc: true`, or straight from
// where the weighted feet leave it to where they put it with
// `bodyArc: false`. It starts and ends in the same places.

function figure(bodyArc: boolean | undefined): Figure {
  const steps: StepRow[] = [
    {
      lead: {
        go: "forward",
        by: 0.4,
        turn: { right: "1/4" },
        ...(bodyArc === undefined ? {} : { bodyArc }),
      },
      // Turning the same way, so the couple turns together.
      follow: { go: "back", by: 0.4, turn: { right: "1/4" } },
      length: "S",
    },
  ];
  const authored = defineFigure({
    name: "Arc",
    style: "test",
    time: "4/4",
    steps,
    skipChecks: ["crossed feet", "own feet", "partner spacing", "hold"],
  });
  return {
    ...authored,
    id: "arc",
    steps: authored.steps.map((step, index) => ({
      ...step,
      id: String(index),
    })),
  };
}

const body = (f: Figure, beat: number) =>
  bodyPosition(poseAtBeat(f, beat).lead);
const near = (a: Point2D, b: Point2D, tolerance = 1e-9) =>
  assert.ok(
    Math.hypot(a.x - b.x, a.y - b.y) <= tolerance,
    `expected (${b.x}, ${b.y}), got (${a.x}, ${a.y})`,
  );

test("bodyArc: the body starts and ends where the weighted feet put it", () => {
  const curved = figure(true);
  const straight = figure(false);
  const end = figureDurationBeats(curved);
  near(body(curved, 0), body(straight, 0));
  near(body(curved, end), body(straight, end));
  assert.deepEqual(curved.endPose, straight.endPose);
});

test("bodyArc: between, it rounds a circular arc turning with the step", () => {
  const curved = figure(true);
  const straight = figure(false);
  const end = figureDurationBeats(curved);
  const from = body(straight, 0);
  const to = body(straight, end);
  const travel = { x: to.x - from.x, y: to.y - from.y };
  // The weight moves evenly through the step, so halfway in time the
  // body is halfway round.
  const usual = figure(undefined);
  for (const share of [0.25, 0.5, 0.75]) {
    const s = body(straight, share * end);
    const off = bodyArcOffset(travel, 90, share);
    near(body(curved, share * end), { x: s.x + off.x, y: s.y + off.y });
    // Left out, the arc takes only the first eighth of the quarter turn.
    const eighth = bodyArcOffset(travel, DEFAULT_BODY_ARC_TURN, share);
    near(body(usual, share * end), { x: s.x + eighth.x, y: s.y + eighth.y });
  }
  // Halfway round a quarter circle the arc is (chord / 2) · tan(22.5°)
  // off the chord, on the outside of the turn: turning right, the body
  // sets off left of the chord and curves round to the right, so the arc
  // bulges to the left of it (its centre is on the right).
  const chord = Math.hypot(travel.x, travel.y);
  const middle = bodyArcOffset(travel, 90, 0.5);
  assert.ok(
    Math.abs(
      Math.hypot(middle.x, middle.y) -
        (chord / 2) * Math.tan((22.5 * Math.PI) / 180),
    ) < 1e-9,
  );
  assert.ok(middle.x * travel.y - middle.y * travel.x < 0, "bulges left");
});

test("bodyArc: a turn to the left bends the other way", () => {
  const right = bodyArcOffset({ x: 0, y: 1 }, 90, 0.5);
  const left = bodyArcOffset({ x: 0, y: 1 }, -90, 0.5);
  near(left, { x: -right.x, y: right.y });
  near(bodyArcOffset({ x: 0, y: 1 }, 0, 0.5), { x: 0, y: 0 });
});

test("bodyArc: on a step that doesn't turn, it is refused", () => {
  assert.throws(
    () =>
      defineFigure({
        name: "Arc",
        style: "test",
        time: "4/4",
        steps: [
          { lead: { go: "forward", by: 0.4, bodyArc: true }, length: "S" },
        ],
        skipChecks: ["crossed feet", "own feet", "partner spacing", "hold"],
      }),
    (error) =>
      error instanceof FigureError &&
      /needs a step that turns/.test(error.message),
  );
});

test("bodyArc: left out, the body goes straight unless the partner turns the same way", () => {
  const steps = (followTurn: "right" | "left"): StepRow[] => [
    {
      // Standing feet turning flat, so only the arc offsets the body.
      lead: {
        go: "forward",
        by: 0.4,
        turn: { right: "1/4" },
        swivel: "middle",
      },
      follow: {
        go: "back",
        by: 0.4,
        swivel: "middle",
        turn: followTurn === "right" ? { right: "1/8" } : { left: "1/8" },
      },
      length: "S",
    },
  ];
  const lead = (followTurn: "right" | "left", straight = false) => {
    const authored = defineFigure({
      name: "Arc",
      style: "test",
      time: "4/4",
      steps: straight
        ? [
            {
              ...steps(followTurn)[0],
              lead: {
                go: "forward",
                by: 0.4,
                turn: { right: "1/4" },
                swivel: "middle",
                bodyArc: false,
              },
            },
          ]
        : steps(followTurn),
      skipChecks: ["crossed feet", "own feet", "partner spacing", "hold"],
    });
    const f: Figure = {
      ...authored,
      id: "arc",
      steps: authored.steps.map((step, index) => ({
        ...step,
        id: String(index),
      })),
    };
    return bodyPosition(poseAtBeat(f, figureDurationBeats(f) / 2).lead);
  };
  // Against the same steps with `bodyArc: false`: turning together, the
  // couple rotates and his body arcs.
  assert.notDeepEqual(lead("right"), lead("right", true));
  // Turning apart (opening, say), it goes straight.
  assert.deepEqual(lead("left"), lead("left", true));
});
