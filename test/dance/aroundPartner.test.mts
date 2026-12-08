import { test } from "node:test";
import assert from "node:assert/strict";
import {
  defineFigure,
  parseFigureDefinition,
} from "../../src/libs/dance/authoring.mts";
import {
  arcRouteLength,
  arcRouteSweep,
  movementEndpoint,
  movementPointAt,
  poseAtBeat,
} from "../../src/libs/dance/fold.mts";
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

/** One lead step from closed hold, standing on his right foot (0.1 m
 *  right of centre): his left foot travels `go` turning `turn`, round
 *  the back of the standing foot and then round the partner. */
function behindThenRound(go: object, turn: string, extra: object = {}) {
  return defineFigure(
    parseFigureDefinition(
      {
        name: "Behind then round",
        style: "waltz",
        time: "3/4",
        notes: "test",
        skipChecks: ["hold", "partner spacing", "crossed feet", "own feet"],
        steps: [
          {
            beat: 1,
            lead: {
              go,
              foot: "L",
              ...(turn === "0" ? {} : { turn: { right: turn } }),
              path: "around the standing foot, then the partner",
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

/** His left foot's route on `figure`'s step `index`, sampled 96 times
 *  from `start`, and how close it comes to `pivot`; every sample at
 *  least `radius` from it. */
function closestApproach(
  movement: ReturnType<typeof behindThenRound>["steps"][number]["movement"],
  start: { x: number; y: number },
  pivot: { x: number; y: number },
  radius: number,
): number {
  let closest = Infinity;
  for (let i = 0; i <= 96; i++) {
    const point = movementPointAt(start, 0, movement, i / 96);
    const from = Math.hypot(point.x - pivot.x, point.y - pivot.y);
    assert.ok(from >= radius - 1e-9, `inside the circle at ${i / 96}`);
    closest = Math.min(closest, from);
  }
  return closest;
}

/** The ball of his right foot (0.1 m right of centre) once it has turned
 *  3/8 right with the body: 6 cm ahead of its middle, heading 135°. */
const BALL = {
  x: 0.1 + 0.06 * Math.sin((135 * Math.PI) / 180),
  y: 0.06 * Math.cos((135 * Math.PI) / 180),
};

test('"around the standing foot, then the partner": circles the standing foot\'s ball, then curves round to where the step lands', () => {
  const go = { forward: -0.1, right: 0.5 };
  const route = behindThenRound(go, "3/8");
  const straight = defineFigure(
    parseFigureDefinition(
      {
        name: "Straight",
        style: "waltz",
        time: "3/4",
        notes: "test",
        skipChecks: ["hold", "partner spacing", "crossed feet", "own feet"],
        steps: [{ beat: 1, lead: { go, foot: "L", turn: { right: "3/8" } } }],
        expectBeats: 3,
      },
      "test",
    ),
  );
  const landed = route.endPose.lead.left.position;
  const target = straight.endPose.lead.left.position;
  assert.ok(Math.hypot(landed.x - target.x, landed.y - target.y) < 1e-9);

  const movement = route.steps[0].movement;
  assert.equal(movement.type, "arc");
  if (movement.type !== "arc") return;
  // The left foot starts closer to the ball than the passing radius, so
  // it circles at its own distance with no way in, then goes out round
  // the partner: both pieces clockwise, the way the couple turns.
  const start = { x: -0.1, y: 0 };
  const radius = Math.hypot(start.x - BALL.x, start.y - BALL.y);
  assert.equal(movement.then?.length, 1);
  assert.ok(Math.abs(movement.curvature - 1 / radius) < 1e-9);
  assert.ok(movement.then![0].curvature > 0);
  closestApproach(movement, start, BALL, radius);
  assert.equal(route.steps[0].bodyArc, true);
});

test('"around the standing foot, then the partner": a foot starting further out draws in to pass just clear of the heel', () => {
  // His left first goes back and out, without weight, so it starts the
  // route about 40 cm from his right foot.
  const route = defineFigure(
    parseFigureDefinition(
      {
        name: "Back then round",
        style: "waltz",
        time: "3/4",
        notes: "test",
        skipChecks: ["hold", "partner spacing", "crossed feet", "own feet"],
        steps: [
          {
            beat: 1,
            lead: {
              go: { forward: -0.3, right: -0.15 },
              foot: "L",
              weight: false,
            },
          },
          {
            beat: 2,
            lead: {
              go: { forward: 0.8, right: 0.4 },
              foot: "L",
              turn: { right: "3/8" },
              path: "around the standing foot, then the partner",
            },
          },
        ],
        expectBeats: 3,
      },
      "test",
    ),
  );
  const movement = route.steps[1].movement;
  assert.ok(movement.type === "arc");
  // A way in, the circle and the way out.
  assert.equal(movement.then?.length, 2);
  // The circle is just clear of the heel whichever way the passing foot
  // points: the heel's 19 cm behind the ball, plus half a footprint
  // (13 cm) and 5 mm.
  const radius = 0.13 + 0.06 + 0.13 + 0.005;
  assert.ok(Math.abs(movement.then![0].curvature - 1 / radius) < 1e-9);
  const start = { x: -0.25, y: -0.3 };
  const closest = closestApproach(movement, start, BALL, radius);
  assert.ok(Math.abs(closest - radius) < 1e-9);
});

test('"around the standing foot, then the partner": needs a turn, and chooses its own set-off', () => {
  const go = { forward: -0.1, right: 0.5 };
  assert.throws(
    () => behindThenRound(go, "0"),
    /goes round the way the body turns/,
  );
  assert.throws(
    () => behindThenRound(go, "3/8", { pathSetOff: 30 }),
    /"around the standing foot, then the partner"/,
  );
});

test("an arc route's pieces follow on from each other: two halves of an arc trace the whole arc", () => {
  const whole = {
    type: "arc" as const,
    curvature: 2,
    arcLength: 0.6,
    setOff: 20,
  };
  const halves = {
    ...whole,
    arcLength: 0.3,
    then: [{ curvature: 2, arcLength: 0.3 }],
  };
  assert.ok(Math.abs(arcRouteSweep(halves) - arcRouteSweep(whole)) < 1e-9);
  assert.equal(arcRouteLength(halves), 0.6);
  const start = { x: 0.3, y: -0.2 };
  for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
    const a = movementPointAt(start, 45, whole, progress);
    const b = movementPointAt(start, 45, halves, progress);
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-9, `at ${progress}`);
  }
  const end = movementEndpoint(start, 45, halves);
  const wholeEnd = movementEndpoint(start, 45, whole);
  assert.ok(Math.hypot(end.x - wholeEnd.x, end.y - wholeEnd.y) < 1e-9);
});

test('"around the standing foot, then the partner": a foot landed short for a swivel bends only the last piece', () => {
  // He lands on his left and then turns on it as his right steps, so the
  // left is put down short of its place by that swivel.
  const twoSteps = (path?: string) =>
    defineFigure(
      parseFigureDefinition(
        {
          name: "Then swivel",
          style: "waltz",
          time: "3/4",
          notes: "test",
          skipChecks: ["hold", "partner spacing", "crossed feet", "own feet"],
          steps: [
            {
              beat: 1,
              lead: {
                go: { forward: -0.1, right: 0.5 },
                foot: "L",
                turn: { right: "3/8" },
                ...(path === undefined ? {} : { path }),
              },
            },
            {
              beat: 2,
              lead: { go: { right: 0.2 }, foot: "R", turn: { right: "1/4" } },
            },
          ],
          expectBeats: 3,
        },
        "test",
      ),
    );
  const route = twoSteps("around the standing foot, then the partner");
  const plain = twoSteps();
  const landed = route.endPose.lead.left.position;
  const target = plain.endPose.lead.left.position;
  assert.ok(Math.hypot(landed.x - target.x, landed.y - target.y) < 1e-9);
  const swivelFree = behindThenRound({ forward: -0.1, right: 0.5 }, "3/8")
    .steps[0].movement;
  const movement = route.steps[0].movement;
  assert.ok(movement.type === "arc" && swivelFree.type === "arc");
  assert.equal(movement.curvature, swivelFree.curvature);
  assert.equal(movement.arcLength, swivelFree.arcLength);
  assert.equal(movement.setOff, swivelFree.setOff);
  const pieces = movement.then!;
  const freePieces = swivelFree.then!;
  assert.equal(pieces.length, freePieces.length);
  const last = pieces.length - 1;
  assert.deepEqual(pieces.slice(0, last), freePieces.slice(0, last));
  assert.notEqual(pieces[last].curvature, freePieces[last].curvature);
});
