import { test } from "node:test";
import assert from "node:assert/strict";

import { loadFigures } from "../../db/figures/index.mts";
import {
  HIP_LOWERING_WINDOW,
  figureHipLowering,
  sequenceHipLowering,
} from "../../src/libs/body/hipLowering.mts";
import { figureSkeletonAt } from "../../src/libs/body/kneeEasing.mts";
import { DEFAULT_PROPORTIONS } from "../../src/libs/body/proportions.mts";
import { solveSkeleton } from "../../src/libs/body/skeleton.mts";
import { holdForStyle } from "../../src/libs/dance/authoring.mts";
import { figureDurationBeats, poseAtBeat } from "../../src/libs/dance/fold.mts";
import type { Figure } from "../../src/libs/dance/step.mts";

const figures: Figure[] = loadFigures().map((figure) => ({
  ...figure,
  id: figure.name,
  steps: figure.steps.map((step, i) => ({ ...step, id: String(i) })),
}));
const boxTurn = figures.find((f) => f.name === "Box Turn (forward half)")!;

/** How far the legs alone need the hips lowered (no spreading). */
function needed(figure: Figure, beat: number) {
  const couple = solveSkeleton(
    poseAtBeat(figure, beat),
    DEFAULT_PROPORTIONS,
    holdForStyle(figure.style),
  );
  return { lead: couple.lead.hipDrop, follow: couple.follow.hipDrop };
}

test("hip lowering: never less than the legs need, and the deepest lowering is unchanged", () => {
  let deepestNeeded = 0;
  let deepestDrawn = 0;
  const duration = figureDurationBeats(boxTurn);
  for (let beat = 0; beat <= duration + 1e-9; beat += 1 / 64) {
    const need = needed(boxTurn, beat);
    const drawn = figureSkeletonAt(boxTurn, beat);
    for (const partner of ["lead", "follow"] as const) {
      assert.ok(drawn[partner].hipDrop >= need[partner] - 1e-9);
      deepestNeeded = Math.max(deepestNeeded, need[partner]);
      deepestDrawn = Math.max(deepestDrawn, drawn[partner].hipDrop);
    }
  }
  assert.ok(Math.abs(deepestDrawn - deepestNeeded) < 1e-9);
});

test("hip lowering: the hips start lowering before a dip and recover after it", () => {
  // His deepest moment in the box turn's first half.
  let peak = { beat: 0, drop: 0 };
  for (let beat = 0; beat <= 1.5; beat += 1 / 64) {
    const drop = needed(boxTurn, beat).lead;
    if (drop > peak.drop) peak = { beat, drop };
  }
  const half = HIP_LOWERING_WINDOW / 2;
  for (const beat of [peak.beat - half, peak.beat + half]) {
    // Half way across the window a cos² bump keeps half the lowering.
    assert.ok(figureHipLowering(boxTurn, beat).lead >= peak.drop / 2 - 1e-9);
  }
});

test("hip lowering: across a sequence the window reaches into the next figure", () => {
  const entries = [{ figure: boxTurn }, { figure: boxTurn }];
  const end = figureDurationBeats(boxTurn);
  const beat = end - 1 / 16;
  const own = figureHipLowering(boxTurn, beat);
  const next = figureHipLowering(boxTurn, 0);
  const across = sequenceHipLowering(entries, beat);
  for (const partner of ["lead", "follow"] as const) {
    assert.ok(across[partner] >= own[partner] - 1e-12);
    // The next figure's start, 1/16 beat ahead, counts nearly in full.
    assert.ok(
      across[partner] >= next[partner] * Math.cos(Math.PI / 8) ** 2 - 1e-6,
    );
  }
});
