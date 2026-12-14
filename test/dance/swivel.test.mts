import { test } from "node:test";
import assert from "node:assert/strict";

import { FigureError, defineFigure } from "../../src/libs/dance/authoring.mts";
import type { StepRow } from "../../src/libs/dance/authoring.mts";
import {
  SWIVEL_POINT_AHEAD,
  figureDurationBeats,
  figureFootTrails,
  footEase,
  poseAtBeat,
} from "../../src/libs/dance/fold.mts";
import { headingToUnitVector } from "../../src/libs/dance/heading.mts";
import { footHeading } from "../../src/libs/dance/pose.mts";
import { bodyPosition } from "../../src/libs/dance/weight.mts";
import type { PartnerPose, Point2D } from "../../src/libs/dance/pose.mts";
import type { Figure, Foot, SwivelPoint } from "../../src/libs/dance/step.mts";

// A foot turning on the floor about its ball or heel (`swivel`) keeps
// that point still, so the middle of the foot (its position) moves.
// Closed hold: the lead's feet at (-0.1, 0) and (0.1, 0) facing north,
// the follow's left at (0.2, 0.4) and right at (0, 0.4) facing south.

function figure(steps: StepRow[]): Figure {
  const authored = defineFigure({
    name: "Swivel",
    style: "test",
    time: "4/4",
    steps,
    skipChecks: ["crossed feet", "own feet", "partner spacing", "hold"],
  });
  return {
    ...authored,
    id: "swivel",
    steps: authored.steps.map((step, index) => ({
      ...step,
      id: String(index),
    })),
  };
}

/** The point of a foot `about` sits on: its ball or heel. */
function pivotPoint(
  partner: PartnerPose,
  foot: Foot,
  about: SwivelPoint,
): Point2D {
  const along = headingToUnitVector(footHeading(partner, foot));
  const ahead = SWIVEL_POINT_AHEAD[about];
  return {
    x: partner[foot].position.x + ahead * along.x,
    y: partner[foot].position.y + ahead * along.y,
  };
}

function near(actual: Point2D, expected: Point2D, tolerance = 1e-9) {
  assert.ok(
    Math.hypot(actual.x - expected.x, actual.y - expected.y) <= tolerance,
    `expected (${expected.x}, ${expected.y}), got (${actual.x}, ${actual.y})`,
  );
}

/** poseAtBeat at many moments from `from` to `to`, linear and eased. */
function* samples(f: Figure, from: number, to: number) {
  for (const options of [{}, { footEasing: footEase }])
    for (let i = 0; i <= 32; i++)
      yield poseAtBeat(f, from + ((to - from) * i) / 32, options);
}

/** The trails end where poseAtBeat ends every foot. */
function trailsAgree(f: Figure) {
  const trails = figureFootTrails(f, { position: { x: 0, y: 0 }, rotation: 0 });
  const end = poseAtBeat(f, figureDurationBeats(f));
  for (const partner of ["lead", "follow"] as const)
    for (const foot of ["left", "right"] as const)
      near(trails[partner][foot].at(-1)!, end[partner][foot].position);
}

test("swivel: a pivot on the ball keeps the ball still, a pivot on the heel the heel", () => {
  for (const about of ["ball", "heel"] as const) {
    const f = figure([
      {
        follow: { go: "pivot", turn: { left: "1/4" }, swivel: about },
        length: "Q",
      },
    ]);
    const before = pivotPoint(f.startPose.follow, "left", about);
    for (const pose of samples(f, 0, figureDurationBeats(f)))
      near(pivotPoint(pose.follow, "left", about), before);
    // She ends facing east, so her foot's middle is that far west of
    // the point it turned on.
    const ahead = SWIVEL_POINT_AHEAD[about];
    near(f.endPose.follow.left.position, {
      x: before.x - ahead,
      y: before.y,
    });
    trailsAgree(f);
  }
  // Left out, the foot turns about its ball; "middle" turns it flat,
  // keeping its position.
  const pivot = (swivel?: SwivelPoint) =>
    figure([
      {
        follow: {
          go: "pivot",
          turn: { left: "1/4" },
          ...(swivel ? { swivel } : {}),
        },
        length: "Q",
      },
    ]).endPose.follow.left.position;
  near(pivot(), pivot("ball"));
  near(pivot("middle"), { x: 0.2, y: 0.4 });
});

test("swivel: the weight is over the ball while the foot turns on it, and moves there and back gradually", () => {
  // She stands on her left foot while he walks: a beat, then a quarter
  // turn left on its ball over the next, then two more beats.
  const rows = (swivel: "ball" | "middle"): StepRow[] => [
    { beat: 1, lead: { go: "forward", by: 0.1 } },
    {
      beat: 2,
      follow: {
        go: "pivot",
        turn: { left: "1/4" },
        duration: 1,
        swivel,
      },
    },
    { beat: 3, lead: { go: "forward", by: 0.1 } },
  ];
  const f = figure(rows("ball"));
  const end = figureDurationBeats(f);
  const body = (beat: number) => bodyPosition(poseAtBeat(f, beat).follow);
  // All her weight is on the left foot, whose ball is 6 cm in front of
  // its middle (0.2, 0.4) as she faces south.
  const ball = { x: 0.2, y: 0.4 - SWIVEL_POINT_AHEAD.ball };
  for (let i = 0; i <= 16; i++) near(body(1 + i / 16), ball);
  // Over the middle at the start and at the end, as the stances are.
  near(body(0), { x: 0.2, y: 0.4 });
  near(body(end), f.endPose.follow.left.position);
  // Half way there and half way back.
  near(body(0.5), { x: 0.2, y: 0.4 - SWIVEL_POINT_AHEAD.ball / 2 });
  // Continuous: no sample jumps more than the steady ramp moves.
  let previous = body(0);
  for (let i = 1; i <= 96; i++) {
    const now = body((end * i) / 96);
    assert.ok(
      Math.hypot(now.x - previous.x, now.y - previous.y) <=
        SWIVEL_POINT_AHEAD.ball / 24 + 1e-9,
      `the body jumps at beat ${(end * i) / 96}`,
    );
    previous = now;
  }
  // Turning about the middle, the weight stays over the middle.
  const plain = figure(rows("middle"));
  for (let i = 0; i <= 32; i++)
    near(
      bodyPosition(poseAtBeat(plain, i / 8).follow),
      poseAtBeat(plain, i / 8).follow.left.position,
    );
});

test("swivel: in a couple pivot the weight is over the ball of each pivot foot", () => {
  // Forward on a beat, then a quarter-turn couple pivot on those feet
  // over the next, then a step on the other feet. Each dancer turns on
  // the ball of the pivot foot, which stays where it stands, as in any
  // other pivot: as the pivot starts each body is over its pivot foot's
  // ball, or over the middle of the foot with `swivel: "middle"`. (As it
  // goes on the bodies go round the couple's centre, off their feet.)
  const rows = (swivel: "ball" | "middle"): StepRow[] => [
    { beat: 1, both: "forward", by: 0.3 },
    { beat: 2, both: "pivot", turn: { right: "1/4" }, swivel },
    { beat: 3, both: "forward", by: 0.3 },
  ];
  for (const swivel of ["ball", "middle"] as const) {
    const f = figure(rows(swivel));
    for (const partner of ["lead", "follow"] as const) {
      const pivot = f.steps.find(
        (step) => step.partner === partner && step.beat === 2,
      )!;
      for (const options of [{}, { footEasing: footEase }]) {
        const start = poseAtBeat(f, 1, options)[partner];
        assert.equal(start[pivot.foot].weight, 1);
        near(bodyPosition(start), pivotPoint(start, pivot.foot, swivel));
        const end = poseAtBeat(f, 2, options)[partner];
        near(
          pivotPoint(end, pivot.foot, swivel),
          pivotPoint(start, pivot.foot, swivel),
        );
      }
      // The weight moves there and back without a jump: every 1/32 beat
      // the body moves no more than walking and the ramp onto the ball
      // take it (about 2 cm), where a jump onto the ball would be 6 cm.
      let previous = bodyPosition(poseAtBeat(f, 0)[partner]);
      for (let i = 1; i <= 128; i++) {
        const now = bodyPosition(
          poseAtBeat(f, (figureDurationBeats(f) * i) / 128)[partner],
        );
        assert.ok(
          Math.hypot(now.x - previous.x, now.y - previous.y) < 0.025,
          `the body jumps at sample ${i}`,
        );
        previous = now;
      }
    }
  }
});

test("swivel: the standing foot turns about its ball as the body turns over it", () => {
  const f = figure([
    {
      lead: {
        go: "forward",
        foot: "R",
        by: 0.3,
        turn: { right: "1/4" },
        swivel: "ball",
      },
      length: "S",
    },
  ]);
  const ball = { x: -0.1, y: SWIVEL_POINT_AHEAD.ball };
  for (const pose of samples(f, 0, figureDurationBeats(f)))
    near(pivotPoint(pose.lead, "left", "ball"), ball);
  near(f.endPose.lead.left.position, {
    x: -0.1 - SWIVEL_POINT_AHEAD.ball,
    y: SWIVEL_POINT_AHEAD.ball,
  });
  trailsAgree(f);
});

test("swivel: standingSwivel turns the standing foot about its own point, as in a twist turn on the ball of the RF and heel of the LF", () => {
  // He shifts onto his right foot where it stands, turning a quarter
  // right: the right foot turns on its ball (swivel) and the standing
  // left on its heel (standingSwivel).
  const f = figure([
    {
      lead: {
        go: "in place",
        foot: "R",
        turn: { right: "1/4" },
        swivel: "ball",
        standingSwivel: "heel",
      },
      length: "S",
    },
  ]);
  const start = poseAtBeat(f, 0).lead;
  const ball = pivotPoint(start, "right", "ball");
  const heel = pivotPoint(start, "left", "heel");
  for (const pose of samples(f, 0, figureDurationBeats(f))) {
    near(pivotPoint(pose.lead, "right", "ball"), ball);
    near(pivotPoint(pose.lead, "left", "heel"), heel);
  }
  trailsAgree(f);
});

test("swivel: the weight moves smoothly between a foot's swivels on different points", () => {
  // His left foot stands through two turning steps: turning on its ball
  // under the first, on its heel under the second. The weight on it
  // moves from the ball to the heel between them instead of jumping.
  const f = figure([
    {
      beat: 1,
      lead: {
        go: "forward",
        foot: "R",
        by: 0.2,
        weight: 0.5,
        turn: { right: "1/8" },
      },
    },
    {
      beat: 2,
      lead: {
        go: "in place",
        foot: "R",
        weight: 0.75,
        turn: { right: "1/8" },
        standingSwivel: "heel",
      },
    },
  ]);
  const end = figureDurationBeats(f);
  for (const options of [{}, { footEasing: footEase }]) {
    let previous = bodyPosition(poseAtBeat(f, 0, options).lead);
    for (let i = 1; i <= 256; i++) {
      const now = bodyPosition(poseAtBeat(f, (end * i) / 256, options).lead);
      assert.ok(
        Math.hypot(now.x - previous.x, now.y - previous.y) < 0.01,
        `the body jumps at beat ${(end * i) / 256}`,
      );
      previous = now;
    }
  }
});

test("swivel: a standing foot stops turning about its ball once it moves off on its own", () => {
  // He turns a quarter right on his right foot over a beat; half way
  // through, his left foot moves off forward without weight. It turned
  // about its ball for the first eighth of a turn only, then follows its
  // own step.
  const f = figure([
    {
      beat: 1,
      lead: {
        go: "in place",
        foot: "R",
        turn: { right: "1/4" },
        swivel: "ball",
        duration: 1,
      },
    },
    {
      beat: 1.5,
      lead: {
        go: { forward: 0.2 },
        foot: "L",
        weight: false,
        duration: 0.5,
      },
    },
  ]);
  const ball = { x: -0.1, y: SWIVEL_POINT_AHEAD.ball };
  for (const pose of samples(f, 0, 0.5))
    near(pivotPoint(pose.lead, "left", "ball"), ball);
  // An eighth of a turn about the ball: pointing north-east.
  const along = headingToUnitVector(45);
  near(poseAtBeat(f, 0.5).lead.left.position, {
    x: ball.x - SWIVEL_POINT_AHEAD.ball * along.x,
    y: ball.y - SWIVEL_POINT_AHEAD.ball * along.y,
  });
  trailsAgree(f);
});

test("swivel: a foot is put down short of its place by the swivels to come, and comes to rest there", () => {
  // He steps forward onto his left foot, then turns a quarter right on
  // its ball. The file puts the foot at (-0.1, 0.3).
  const f = figure([
    { lead: { go: "forward", foot: "L", by: 0.3 }, length: "Q" },
    {
      lead: { go: "pivot", foot: "L", turn: { right: "1/4" } },
      length: "Q",
    },
  ]);
  // Turning from north to east about a ball 6 cm ahead moves the middle
  // 6 cm west and 6 cm north, so it lands that far short.
  const ahead = SWIVEL_POINT_AHEAD.ball;
  near(poseAtBeat(f, 1).lead.left.position, {
    x: -0.1 + ahead,
    y: 0.3 - ahead,
  });
  near(f.endPose.lead.left.position, { x: -0.1, y: 0.3 });
  // The ball stays where it was put down while he turns.
  for (const pose of samples(f, 1, 2))
    near(pivotPoint(pose.lead, "left", "ball"), { x: -0.1 + ahead, y: 0.3 });
  trailsAgree(f);
});

test("swivel: a foot standing from the start of the figure moves off its stance spot", () => {
  // His left foot stands from the start while he steps forward onto his
  // right, turning a quarter right. The figure never puts it down, so it
  // can't be placed for the swivel: it ends a ball's turn from where the
  // stance has it.
  const f = figure([
    {
      lead: { go: "forward", foot: "R", by: 0.3, turn: { right: "1/4" } },
      length: "Q",
    },
  ]);
  near(f.endPose.lead.left.position, {
    x: -0.1 - SWIVEL_POINT_AHEAD.ball,
    y: SWIVEL_POINT_AHEAD.ball,
  });
  trailsAgree(f);
});

test("swivel: a standing foot can settle as the weight comes onto it, so its swivel ends on its spot", () => {
  // He starts on his right. He replaces weight onto his left, then turns
  // an eighth left on both balls with the weight shared. Without
  // "settle" his left, standing since the start, ends a ball's turn off
  // its spot; with it, the left eases short as the weight comes onto it
  // and the swivel carries it back to (-0.1, 0).
  const rows = (settle: boolean): StepRow[] => [
    {
      lead: { go: "in place", foot: "L", ...(settle ? { settle } : {}) },
      length: "Q",
    },
    {
      lead: { go: "in place", foot: "R", weight: 0.5, turn: { left: "1/8" } },
      length: "Q",
    },
  ];
  const settled = figure(rows(true));
  near(settled.endPose.lead.left.position, { x: -0.1, y: 0 });
  const first = settled.steps[0].movement;
  assert.equal(first.type, "straight");
  if (first.type === "straight")
    assert.ok(
      Math.abs(first.distance - 2 * 0.06 * Math.sin(Math.PI / 8)) < 1e-9,
      `settled ${first.distance}`,
    );
  trailsAgree(settled);
  const unsettled = figure(rows(false));
  assert.ok(
    Math.hypot(
      unsettled.endPose.lead.left.position.x + 0.1,
      unsettled.endPose.lead.left.position.y,
    ) > 0.01,
  );
  // Only on an "in place" step that takes weight and doesn't turn.
  for (const lead of [
    { go: "forward", by: 0.3, settle: true },
    { go: "in place", foot: "L", weight: false, settle: true },
    { go: "in place", foot: "L", turn: { left: "1/8" }, settle: true },
  ] as const)
    assert.throws(
      () => figure([{ lead, length: "Q" }]),
      (error) => error instanceof FigureError && /settle/.test(error.message),
    );
});

test("swivel: on a step that turns neither foot, it is refused", () => {
  assert.throws(
    () =>
      figure([
        { lead: { go: "forward", by: 0.3, swivel: "ball" }, length: "Q" },
      ]),
    (error) =>
      error instanceof FigureError && /turns neither foot/.test(error.message),
  );
});

test("swivel: a foot that sets off early is put down where it would be if it waited", () => {
  // His left foot swivels on its ball as he turns on count 2, then sets
  // off early for count 3. Where it rests is measured before it sets off,
  // so its landing is the same as when it waits for count 3.
  const walk = (earlySetOff?: false): StepRow[] => [
    { lead: { go: "forward", by: 0.5, turn: { right: "1/8" } }, length: "Q" },
    { lead: { go: "forward", by: 0.5, turn: { right: "1/8" } }, length: "Q" },
    {
      lead: {
        go: "forward",
        by: 0.5,
        ...(earlySetOff === false ? { earlySetOff } : {}),
      },
      length: "Q",
    },
  ];
  const define = (steps: StepRow[]) =>
    defineFigure({
      name: "Walks",
      style: "test",
      time: "4/4",
      steps,
      skipChecks: ["crossed feet", "own feet", "partner spacing", "hold"],
    });
  const early = define(walk());
  const waiting = define(walk(false));
  early.steps.forEach((step, index) =>
    assert.deepEqual(step.movement, waiting.steps[index].movement),
  );
});

test("swivel: a turn doesn't swivel a free foot already on its way", () => {
  // His right foot sets off, without weight, during his step onto the
  // left and is still travelling as he pivots a quarter on the left. It
  // isn't standing, so the pivot neither turns it nor moves it about the
  // swivel point: its own path carries it, the same whatever the swivel.
  const figure = (swivel: SwivelPoint): Figure => {
    const authored = defineFigure({
      name: "Free",
      style: "test",
      time: "4/4",
      steps: [
        { beat: 1, lead: { go: "forward", by: 0.4, foot: "L", duration: 1 } },
        {
          beat: 1.5,
          lead: {
            go: "forward",
            by: 0.6,
            foot: "R",
            weight: false,
            duration: 1,
          },
        },
        {
          beat: 2,
          lead: {
            go: "pivot",
            foot: "L",
            turn: { right: "1/4" },
            duration: 1,
            swivel,
          },
        },
      ],
      skipChecks: ["crossed feet", "own feet", "partner spacing", "hold"],
    });
    return {
      ...authored,
      id: "free",
      steps: authored.steps.map((step, index) => ({
        ...step,
        id: String(index),
      })),
    };
  };
  const ball = figure("ball");
  const flat = figure("middle");
  for (let beat = 0; beat <= 2 + 1e-9; beat += 1 / 64) {
    const a = poseAtBeat(ball, beat).lead.right;
    const b = poseAtBeat(flat, beat).lead.right;
    assert.ok(
      Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y) <
        1e-9,
      `right foot at ${beat}`,
    );
    assert.equal(a.direction, b.direction, `direction at ${beat}`);
  }
});
