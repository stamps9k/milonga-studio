import { test } from "node:test";
import assert from "node:assert/strict";
import { loadFigures } from "../../db/figures/index.mts";
import { stancePose } from "../../src/libs/dance/authoring.mts";
import { poseAtBeat } from "../../src/libs/dance/fold.mts";
import { assessJoin } from "../../src/libs/dance/join.mts";
import type { Figure } from "../../src/libs/dance/step.mts";

// Footprints, legs, hold and balance are checked for these figures in
// argentineSequences.test.mts, danced one after another.

function load(name: string): Figure {
  const authored = loadFigures().find((f) => f.name === name);
  assert.ok(authored, name);
  return {
    ...authored,
    id: name,
    steps: authored.steps.map((s, i) => ({ ...s, id: String(i) })),
  };
}
function close(a: number, b: number) {
  assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
}

const sideStep = load("Side Step and Close");

test("Side Step and Close: joins an open Walking Step exactly", () => {
  const join = assessJoin(load("Walking Step").endPose, sideStep);
  assert.deepEqual(join.issues, []);
  close(join.maxFootGap, 0);
  assert.deepEqual(
    sideStep.startPose,
    stancePose("walking stride", { lead: "left", follow: "right" }),
  );
});

test("Side Step and Close: the stepping feet come level with the standing feet before going out to the side", () => {
  const start = sideStep.startPose;
  for (const [partner, foot, standing] of [
    ["lead", "right", "left"],
    ["follow", "left", "right"],
  ] as const) {
    // Halfway along its travel the foot has gone further forward than
    // sideways, where a straight diagonal would share it evenly.
    const from = start[partner][foot].position;
    const to = poseAtBeat(sideStep, 1)[partner][foot].position;
    const mid = poseAtBeat(sideStep, 0.45)[partner][foot].position;
    const along = (mid.y - from.y) / (to.y - from.y);
    const across = (mid.x - from.x) / (to.x - from.x);
    assert.ok(along > across + 0.1, `${partner}: ${along} along, ${across}`);
    close(to.y, start[partner][standing].position.y);
  }
});
