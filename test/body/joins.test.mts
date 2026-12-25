import assert from "node:assert/strict";
import test from "node:test";
import { loadFigures } from "../../db/figures/index.mts";
import { sequenceHipLowering } from "../../src/libs/body/hipLowering.mts";
import { sequenceKneeSwings } from "../../src/libs/body/kneeEasing.mts";
import { solveSkeleton } from "../../src/libs/body/skeleton.mts";
import { holdForStyle } from "../../src/libs/dance/authoring.mts";
import { placeEntry } from "../../src/libs/dance/chain.mts";
import {
  figureDurationBeats,
  footEase,
  sequencePoseAtBeat,
} from "../../src/libs/dance/fold.mts";
import { assessJoin } from "../../src/libs/dance/join.mts";
import type { SequenceEntry } from "../../src/libs/dance/sequence.mts";
import type { Figure } from "../../src/libs/dance/step.mts";

/**
 * Wherever the library offers one figure after another of the same style
 * (assessJoin finds nothing wrong), the couple drawn in 3D must carry on
 * without a jump. Every such pair is danced, not only the seeded routines,
 * because a user can chain any of them. A failure means either a figure
 * doesn't end in the stance it says, or assessJoin misses a mismatch.
 */

/** Furthest any joint may move across a join, in metres. The two samples
 *  are 2e-6 beats apart, so anything beyond rounding is a jump. */
const JUMP_TOLERANCE = 0.001;
const EITHER_SIDE = 1e-6;

const figures: Figure[] = loadFigures().map((figure) => ({
  ...figure,
  id: figure.name,
  steps: figure.steps.map((step, index) => ({ ...step, id: String(index) })),
}));

/** The joint that jumps furthest between the end of `first` and the start
 *  of `second`, drawn as the 3D view draws them. */
function worstJump(first: Figure, second: Figure) {
  const start = placeEntry(first, undefined);
  const entries: SequenceEntry[] = [start, placeEntry(second, start)];
  const join = figureDurationBeats(first);
  let worst = { jump: 0, where: "" };
  for (const options of [{}, { footEasing: footEase }]) {
    const drawn = (beat: number, style: string) => {
      const pose = sequencePoseAtBeat(entries, beat, options);
      assert.ok(pose);
      return solveSkeleton(
        pose,
        undefined,
        holdForStyle(style),
        sequenceHipLowering(entries, beat, options),
        sequenceKneeSwings(entries, beat, options),
      );
    };
    const before = drawn(join - EITHER_SIDE, first.style);
    const after = drawn(join + EITHER_SIDE, second.style);
    for (const partner of ["lead", "follow"] as const) {
      const from = before[partner].joints;
      const to = after[partner].joints;
      for (const joint of Object.keys(from) as (keyof typeof from)[]) {
        const jump = Math.hypot(
          to[joint].x - from[joint].x,
          to[joint].y - from[joint].y,
          to[joint].z - from[joint].z,
        );
        if (jump > worst.jump) worst = { jump, where: `${partner} ${joint}` };
      }
    }
  }
  return worst;
}

test("joins: no body jumps wherever one figure can follow another of its style", async (t) => {
  for (const first of figures) {
    const followers = figures.filter(
      (second) =>
        second.style === first.style && assessJoin(first.endPose, second).fits,
    );
    await t.test(first.name, () => {
      const jumps = followers
        .map((second) => ({ second, ...worstJump(first, second) }))
        .filter(({ jump }) => jump > JUMP_TOLERANCE)
        .map(
          ({ second, jump, where }) =>
            `into ${second.name}: ${where} jumps ${(jump * 100).toFixed(1)} cm`,
        );
      assert.deepEqual(jumps, []);
    });
  }
});
