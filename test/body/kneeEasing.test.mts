import { test } from "node:test";
import assert from "node:assert/strict";

import { loadFigures } from "../../db/figures/index.mts";
import {
  KNEE_EASING_WINDOW,
  figureKneeSwings,
  figureSkeletonAt,
} from "../../src/libs/body/kneeEasing.mts";
import { slideKnees } from "../../src/libs/body/legContact.mts";
import { solveSkeleton } from "../../src/libs/body/skeleton.mts";
import { stancePose } from "../../src/libs/dance/authoring.mts";
import { figureDurationBeats } from "../../src/libs/dance/fold.mts";
import type { Figure } from "../../src/libs/dance/step.mts";

const closed = solveSkeleton(
  stancePose("closed", { lead: "right", follow: "left" }),
);
const none = { left: 0, right: 0 };

test("slideKnees: a knee holds an eased swing where its legs are clear", () => {
  const eased = { lead: { left: 0, right: 6 }, follow: none };
  const after = slideKnees(closed, undefined, eased);
  assert.ok(Math.abs(after.lead.kneeSwing.right - 6) < 1e-9);
  assert.equal(after.lead.kneeSwing.left, 0);
  assert.deepEqual(after.follow, closed.follow);
});

test("slideKnees: without eased swings nothing changes", () => {
  assert.deepEqual(slideKnees(closed), closed);
});

const figures: Figure[] = loadFigures().map((figure) => ({
  ...figure,
  id: figure.name,
  steps: figure.steps.map((step, i) => ({ ...step, id: String(i) })),
}));

test("knee easing: a knee gives way before the legs meet and comes back after", () => {
  // His right knee in the Back Corté, where the right thighs meet.
  const figure = figures.find((f) => f.name === "Back Corté")!;
  const duration = figureDurationBeats(figure);
  let peak = { beat: 0, swing: 0 };
  for (let beat = 0; beat <= duration; beat += 1 / 128) {
    const swing = Math.abs(figureSkeletonAt(figure, beat).lead.kneeSwing.right);
    if (swing > peak.swing) peak = { beat, swing };
  }
  assert.ok(peak.swing > 0);
  const half = KNEE_EASING_WINDOW / 2;
  for (const beat of [peak.beat - half, peak.beat + half]) {
    // Half way across the window a cos² bump keeps half the swing.
    const eased = Math.abs(figureKneeSwings(figure, beat).lead.right);
    assert.ok(eased >= peak.swing / 2 - 1e-6, `${eased} at ${beat}`);
  }
});
