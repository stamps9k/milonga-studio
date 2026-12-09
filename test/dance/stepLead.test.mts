import { test } from "node:test";
import assert from "node:assert/strict";

import { defineFigure } from "../../src/libs/dance/authoring.mts";
import type { StepRow } from "../../src/libs/dance/authoring.mts";
import {
  footTravelSpans,
  poseAtBeat,
  STEP_LEAD_SHARE,
} from "../../src/libs/dance/fold.mts";
import type { Figure } from "../../src/libs/dance/step.mts";
import { bodyPosition } from "../../src/libs/dance/weight.mts";

function figure(steps: StepRow[]): Figure {
  const authored = defineFigure({
    name: "Lead",
    style: "test",
    time: "4/4",
    steps,
    skipChecks: ["own feet", "partner spacing", "hold"],
  });
  return {
    ...authored,
    id: "lead",
    steps: authored.steps.map((step, index) => ({
      ...step,
      id: String(index),
    })),
  };
}

test("step lead: a step back's foot arrives early and a step forward's sets off late, side steps keep their count", () => {
  // In closed hold he walks forward on his left as she walks back on her
  // right, over one beat (a quick), then both step to the side.
  const walk = figure([
    { both: "forward", by: 0.5, foot: "L", length: "Q" },
    // Waiting for its count, so his left isn't cut short by it.
    { lead: { go: "side right", by: 0.3, earlySetOff: false }, length: "Q" },
  ]);
  const spans = footTravelSpans(walk);
  const index = (partner: string, beat: number) =>
    walk.steps.findIndex(
      (step) => step.partner === partner && step.beat === beat,
    );
  // A quick is one beat. Her foot is a tenth of its travel ahead: done at
  // 0.9. His starts a tenth late, at 0.1 (both on their own counts, as
  // nothing released either foot just before).
  assert.deepEqual(spans[index("follow", 1)], {
    from: 0,
    to: 1 - STEP_LEAD_SHARE,
  });
  assert.deepEqual(spans[index("lead", 1)], { from: STEP_LEAD_SHARE, to: 1 });
  // His side step on the next count keeps its timing.
  assert.deepEqual(spans[index("lead", 2)], { from: 1, to: 2 });
});

test("step lead: only the foot moves; the body keeps to the step's count", () => {
  const walk = figure([{ both: "forward", by: 0.5, foot: "L", length: "Q" }]);
  // Half way through the count each body is where it would be had the
  // feet kept the count: half the weight on the standing foot and half on
  // the stepping foot, half way along its walk.
  const start = poseAtBeat(walk, 0);
  const middle = poseAtBeat(walk, 0.5);
  const end = poseAtBeat(walk, 1);
  for (const [partner, standing, stepping] of [
    ["lead", "right", "left"],
    ["follow", "left", "right"],
  ] as const) {
    const still = start[partner][standing].position;
    const from = start[partner][stepping].position;
    const to = end[partner][stepping].position;
    const expected = {
      x: (still.x + (from.x + to.x) / 2) / 2,
      y: (still.y + (from.y + to.y) / 2) / 2,
    };
    const now = bodyPosition(middle[partner]);
    assert.ok(
      Math.hypot(now.x - expected.x, now.y - expected.y) < 1e-9,
      `${partner} body at (${now.x}, ${now.y})`,
    );
  }
  // His foot, setting off late, is behind half way; hers, leading, ahead.
  const leadFoot = middle.lead.left.position.y - start.lead.left.position.y;
  const followFoot =
    middle.follow.right.position.y - start.follow.right.position.y;
  assert.ok(leadFoot < 0.25 - 1e-6, `his foot ${leadFoot}`);
  assert.ok(followFoot > 0.25 + 1e-6, `her foot ${followFoot}`);
  // At the end nothing is left over.
  assert.equal(end.lead.bodyOffset, undefined);
  assert.equal(end.follow.bodyOffset, undefined);
});
