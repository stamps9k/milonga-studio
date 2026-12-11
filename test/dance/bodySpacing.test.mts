import { test } from "node:test";
import assert from "node:assert/strict";

import { loadFigures } from "../../db/figures/index.mts";
import {
  figureDurationBeats,
  footEase,
  poseAtBeat,
} from "../../src/libs/dance/fold.mts";
import { bodyPosition } from "../../src/libs/dance/weight.mts";
import type { Figure } from "../../src/libs/dance/step.mts";

// The partners' bodies (bodyPosition: the weighted point between the feet
// plus any pelvis offset) never come closer than this. Any hold keeps them
// apart, even where she comes in close as she crosses in front of him, so a
// figure whose bodies close in further is mis-placed, however well it
// passes the hold check (whose tolerance alone allows 0 at the "pivot"
// distance). Provisional: set just under the closest accepted figure, the
// owner's Weave from Promenade Position (14.7 cm, where she crosses in front
// of him in "closed, near").
const MIN_BODY_SPACING = 0.14;
const SAMPLE = 1 / 128;

/**
 * Figures whose bodies still come closer, with how close at worst (in
 * metres), to be refitted. A listed figure may not get closer, and the
 * test says when one passes so it can come off the list. The Natural
 * Promenade Turn and Rock Turn's pivot feet point at each other, so with
 * the weight over their balls (swivelSupport) the bodies close in.
 */
const NOT_YET: Record<string, number> = {
  "Natural Promenade Turn and Rock Turn": 0.09,
};

function closest(figure: Figure, easing: boolean) {
  const options = easing ? { footEasing: footEase } : {};
  const end = figureDurationBeats(figure);
  let worst = { distance: Infinity, beat: 0 };
  for (let beat = 0; beat <= end + 1e-9; beat += SAMPLE) {
    const pose = poseAtBeat(figure, beat, options);
    const lead = bodyPosition(pose.lead);
    const follow = bodyPosition(pose.follow);
    const distance = Math.hypot(follow.x - lead.x, follow.y - lead.y);
    if (distance < worst.distance) worst = { distance, beat: beat + 1 };
  }
  return worst;
}

test("figures: the partners' bodies stay apart", async (t) => {
  for (const authored of loadFigures()) {
    const figure: Figure = {
      ...authored,
      id: authored.name,
      steps: authored.steps.map((step, index) => ({
        ...step,
        id: String(index),
      })),
    };
    await t.test(figure.name, () => {
      const known = NOT_YET[figure.name];
      if (known !== undefined) {
        const worst = Math.min(
          closest(figure, false).distance,
          closest(figure, true).distance,
        );
        assert.ok(
          worst >= known,
          `the bodies now come ${(worst * 100).toFixed(1)} cm apart, closer than the ${(known * 100).toFixed(1)} cm listed in NOT_YET`,
        );
        assert.ok(
          worst < MIN_BODY_SPACING,
          `the bodies now keep apart: take ${figure.name} off NOT_YET`,
        );
        return;
      }
      for (const easing of [false, true]) {
        const worst = closest(figure, easing);
        assert.ok(
          worst.distance >= MIN_BODY_SPACING,
          `the bodies come ${(worst.distance * 100).toFixed(1)} cm apart at beat ${worst.beat.toFixed(3)}` +
            ` (${easing ? "eased" : "linear"}; at least ${Math.round(MIN_BODY_SPACING * 100)} cm)`,
        );
      }
    });
  }
});
