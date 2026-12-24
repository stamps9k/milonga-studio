import { test } from "node:test";
import assert from "node:assert/strict";
import { loadFigures } from "../../db/figures/index.mts";
import { stancePose } from "../../src/libs/dance/authoring.mts";
import {
  SWIVEL_POINT_AHEAD,
  figureDurationBeats,
  poseAtBeat,
} from "../../src/libs/dance/fold.mts";
import { headingToUnitVector } from "../../src/libs/dance/heading.mts";
import { chestFacing, footHeading } from "../../src/libs/dance/pose.mts";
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

const ocho = load("Ocho");

test("Ocho: starts and ends closed with the lead on his right, moving straight forward", () => {
  const standing = { lead: "right", follow: "left" } as const;
  const closed = stancePose("closed", standing);
  assert.deepEqual(ocho.startPose, closed);
  assert.equal(figureDurationBeats(ocho), 5);
  for (const partner of ["lead", "follow"] as const)
    for (const foot of ["left", "right"] as const) {
      const at = ocho.endPose[partner][foot];
      close(at.position.x, closed[partner][foot].position.x);
      close(at.position.y, closed[partner][foot].position.y + 0.4);
      close(at.weight, closed[partner][foot].weight);
    }
  close(ocho.endPose.follow.orientation, 180);
});

test("Ocho: her hips pivot a sixth each way while her chest stays towards him", () => {
  close(poseAtBeat(ocho, 1).follow.orientation, 120);
  close(poseAtBeat(ocho, 3).follow.orientation, 240);
  for (let beat = 0; beat <= 5; beat += 1 / 64)
    close(chestFacing(poseAtBeat(ocho, beat).follow), 180);
});

test("Ocho: each pivot turns on the ball of the foot she stands on", () => {
  for (const [from, to, foot] of [
    [0, 1, "left"],
    [2, 3, "right"],
    [4, 5, "left"],
  ] as const) {
    const ball = (beat: number) => {
      const { follow } = poseAtBeat(ocho, beat);
      const along = headingToUnitVector(footHeading(follow, foot));
      close(follow[foot].weight, 1);
      return {
        x: follow[foot].position.x + SWIVEL_POINT_AHEAD.ball * along.x,
        y: follow[foot].position.y + SWIVEL_POINT_AHEAD.ball * along.y,
      };
    };
    close(ball(from).x, ball(to).x);
    close(ball(from).y, ball(to).y);
  }
});

test("Ocho: both back steps travel behind her hips and away from him, one to each side", () => {
  for (const [beat, standing, stepping] of [
    [1, "left", "right"],
    [3, "right", "left"],
  ] as const) {
    const before = poseAtBeat(ocho, beat).follow;
    const after = poseAtBeat(ocho, beat + 1).follow;
    const facing = headingToUnitVector(before.orientation);
    const dx = after[stepping].position.x - before[standing].position.x;
    const dy = after[stepping].position.y - before[standing].position.y;
    assert.ok(dx * facing.x + dy * facing.y < -0.2, `Back at ${beat}`);
    assert.ok(dy > 0, `Away from him at ${beat}`);
    assert.equal(Math.sign(dx), stepping === "right" ? -1 : 1);
  }
});
