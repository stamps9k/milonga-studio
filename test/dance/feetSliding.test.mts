import { test } from "node:test";
import assert from "node:assert/strict";

import { loadFigures } from "../../db/figures/index.mts";
import {
  figureDurationBeats,
  footEase,
  poseAtBeat,
  SWIVEL_POINT_AHEAD,
} from "../../src/libs/dance/fold.mts";
import { footHeading } from "../../src/libs/dance/pose.mts";
import type { Pose } from "../../src/libs/dance/pose.mts";
import type { Figure } from "../../src/libs/dance/step.mts";

// A dancer slides one foot at a time: the moving foot goes while the
// other stays planted. Both feet sliding at once would take great effort
// and slippery shoes (the owner's rule). Where both move together, the
// one moving less may travel at most this far before one of them stops:
// a planted foot settling a little as the other arrives. Provisional
// (owner's starting point), to be tightened.
const MAX_SECOND_FOOT_SLIDE = 0.02;
// Movement smaller than this in one sample counts as standing still.
const STILL = 1e-4;
const SAMPLE = 1 / 128;

// Figures still sliding both feet at once, each to be refitted in its own
// PR, which takes it off this list. The last refit removes the list.
const NOT_YET = new Set([
  "Natural Twist Turn",
  "Outside Change ending in Promenade Position",
  "Weave from Promenade Position",
]);

// Moments where a dancer deliberately moves both feet at once (owner's
// decision), as local beats, with how far the foot moving less may
// travel there.
const STEPS_THROUGH: Record<
  string,
  { partner: Partner; from: number; to: number; max: number }[]
> = {
  // She steps through into the pivot, her left setting off as her right
  // lands between his feet, and out of it on count 5, her right brushing
  // in as her left lands. The pivot puts her feet close to his, so each
  // step is longer than ordinary and the trailing foot can't wait.
  "Underturned Natural Spin Turn (4–6)": [
    { partner: "follow", from: 0.33, to: 0.51, max: 0.27 },
    { partner: "follow", from: 1.45, to: 1.67, max: 0.27 },
  ],
};

type Partner = "lead" | "follow";
type Side = "left" | "right";

/** How far a foot slid between two poses: its ball, middle or heel,
 *  whichever moved least, so a swivel about any of them isn't a slide. */
function slid(before: Pose, after: Pose, partner: Partner, side: Side) {
  const points = (pose: Pose) => {
    const heading = (footHeading(pose[partner], side) * Math.PI) / 180;
    const { x, y } = pose[partner][side].position;
    return Object.values(SWIVEL_POINT_AHEAD).map((ahead) => ({
      x: x + ahead * Math.sin(heading),
      y: y + ahead * Math.cos(heading),
    }));
  };
  const from = points(before);
  return Math.min(
    ...points(after).map((point, index) =>
      Math.hypot(point.x - from[index].x, point.y - from[index].y),
    ),
  );
}

/** The worst stretch where both of a dancer's feet slide together: how
 *  far the foot moving less travels before one of them stops. */
function worstDoubleSlide(figure: Figure, easing: boolean) {
  const through = STEPS_THROUGH[figure.name] ?? [];
  const options = easing ? { footEasing: footEase } : {};
  const end = figureDurationBeats(figure);
  let worst = {
    distance: 0,
    beat: 0,
    partner: "lead" as Partner,
    max: MAX_SECOND_FOOT_SLIDE,
  };
  const together: Record<Partner, [number, number]> = {
    lead: [0, 0],
    follow: [0, 0],
  };
  let before = poseAtBeat(figure, 0, options);
  for (let beat = SAMPLE; beat <= end + 1e-9; beat += SAMPLE) {
    const after = poseAtBeat(figure, beat, options);
    for (const partner of ["lead", "follow"] as const) {
      const left = slid(before, after, partner, "left");
      const right = slid(before, after, partner, "right");
      if (left > STILL && right > STILL) {
        together[partner][0] += left;
        together[partner][1] += right;
        const second = Math.min(...together[partner]);
        const window = through.find(
          (w) => w.partner === partner && w.from <= beat && beat <= w.to,
        );
        const max = window?.max ?? MAX_SECOND_FOOT_SLIDE;
        if (second > max && second - max > worst.distance - worst.max)
          worst = { distance: second, beat: beat + 1, partner, max };
      } else {
        together[partner] = [0, 0];
      }
    }
    before = after;
  }
  return worst;
}

test("figures: a dancer slides one foot at a time", async (t) => {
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
        const worst = worstDoubleSlide(figure, easing);
        const passes = worst.distance <= worst.max;
        if (NOT_YET.has(figure.name)) {
          assert.ok(
            !passes || easing,
            `${figure.name} now slides one foot at a time: take it off NOT_YET`,
          );
          continue;
        }
        assert.ok(
          passes,
          `${worst.partner}'s feet both slide at once around beat ${worst.beat.toFixed(3)}` +
            ` (${easing ? "eased" : "linear"}): the second foot moves ${(worst.distance * 100).toFixed(1)} cm` +
            ` (at most ${worst.max * 100} cm)`,
        );
      }
    });
  }
});
