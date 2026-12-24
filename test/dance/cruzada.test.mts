import { test } from "node:test";
import assert from "node:assert/strict";
import { loadFigures } from "../../db/figures/index.mts";
import { stancePose } from "../../src/libs/dance/authoring.mts";
import { poseAtBeat } from "../../src/libs/dance/fold.mts";
import type { Figure } from "../../src/libs/dance/step.mts";
import { bodyPosition } from "../../src/libs/dance/weight.mts";
import { onTheCount } from "../support/dance.mts";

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

const cruzada = load("Cruzada");
const resolution = load("Cruzada Resolution");

test("Cruzada: counts 2 to 5 of the eight-count basic, foot by foot", () => {
  assert.deepEqual(
    cruzada.steps.map((s) => [s.beat, s.partner, s.foot]),
    [
      [1, "lead", "left"],
      [1, "follow", "right"],
      [2, "lead", "right"],
      [2, "follow", "left"],
      [3, "lead", "left"],
      [3, "follow", "right"],
      [4, "lead", "right"],
      [4, "follow", "left"],
    ],
  );
});

test("Cruzada: the lead walks outside her right side, and the cross brings her back in line", () => {
  // How far she is to his right. Closed hold puts her 10 cm there.
  const offset = (beat: number) => {
    const pose = poseAtBeat(onTheCount(cruzada), beat);
    return bodyPosition(pose.follow).x - bodyPosition(pose.lead).x;
  };
  assert.ok(offset(2) > 0.2, `${offset(2)} on count 3 of the basic`);
  assert.ok(offset(4) < 0.1, `${offset(4)} at the cross`);
  // His right foot lands past the outside of the foot she stands on.
  const pose = poseAtBeat(onTheCount(cruzada), 2);
  assert.ok(pose.lead.right.position.x < pose.follow.right.position.x - 0.09);
});

test("cruzada stance: her left is crossed in front of her right, weight on it, both feet turned out", () => {
  const { lead, follow } = stancePose("cruzada", {
    lead: "right",
    follow: "left",
  });
  // Facing 180: her right is -x and her front is -y.
  assert.ok(follow.left.position.x < follow.right.position.x);
  assert.ok(follow.left.position.y < follow.right.position.y - 0.2);
  assert.equal(follow.left.weight, 1);
  assert.equal(lead.right.weight, 1);
  assert.equal(follow.left.direction, 150);
  assert.equal(follow.right.direction, 210);
});

test("Cruzada Resolution: starts from the cross and ends closed on the other feet", () => {
  assert.deepEqual(
    resolution.startPose,
    stancePose("cruzada", { lead: "right", follow: "left" }),
  );
  assert.deepEqual(
    resolution.steps.map((s) => [s.beat, s.partner, s.foot]),
    [
      [1, "lead", "left"],
      [1, "follow", "right"],
      [2, "lead", "right"],
      [2, "follow", "left"],
      [3, "lead", "left"],
      [3, "follow", "right"],
    ],
  );
  close(resolution.endPose.lead.left.weight, 1);
  close(resolution.endPose.follow.right.weight, 1);
});
