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
