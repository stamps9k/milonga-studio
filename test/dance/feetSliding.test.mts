import { test } from "node:test";
import assert from "node:assert/strict";

import { loadFigures } from "../../db/figures/index.mts";
import {
  defineFigure,
  parseFigureDefinition,
} from "../../src/libs/dance/authoring.mts";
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
const NOT_YET = new Set(["Natural Twist Turn"]);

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
  // step is longer than ordinary and the trailing foot can't wait. Her
  // brush sets off at 1.35, as his left turns on its ball beside her
  // right, so the two feet slide together further there (owner's choice,
  // 2026-12-09).
  "Underturned Natural Spin Turn (4–6)": [
    { partner: "follow", from: 0.33, to: 0.51, max: 0.27 },
    { partner: "follow", from: 1.35, to: 1.67, max: 0.36 },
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

/** Whether a foot is turning round the couple's centre at `beat`: on a
 *  step that moves it while it carries all its dancer's weight. Only a
 *  couple turn on the spot moves a foot under the weight (its pivot
 *  foot goes round the centre with the partner's, see defineFigure), as
 *  interlocked feet turn in a pivot, so that isn't a slide. */
function turnsWithCouple(
  figure: Figure,
  beat: number,
  partner: Partner,
  side: Side,
): boolean {
  return figure.steps.some(
    (step) =>
      step.partner === partner &&
      step.foot === side &&
      step.movement.type === "arc" &&
      step.beat - 1 < beat &&
      beat <= step.beat - 1 + step.duration + 1e-9 &&
      poseAtBeat(figure, step.beat - 1)[partner][side].weight >= 1,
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
      const left = turnsWithCouple(figure, beat, partner, "left")
        ? 0
        : slid(before, after, partner, "left");
      const right = turnsWithCouple(figure, beat, partner, "right")
        ? 0
        : slid(before, after, partner, "right");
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

test("a pivot foot turning round the couple's centre isn't a slide, while the free foot turns with the body", () => {
  // Forward, then a quarter-turn couple pivot on that foot, each free
  // foot held off the floor's weight and carried round with the body.
  const authored = defineFigure(
    parseFigureDefinition(
      {
        name: "Pivot",
        style: "waltz",
        time: "3/4",
        notes: "test",
        skipChecks: ["crossed feet", "own feet", "partner spacing", "hold"],
        steps: [
          { beat: 1, both: "forward", by: 0.4 },
          { beat: 2, both: "pivot", turn: { right: "1/4" } },
          {
            beat: 2,
            lead: {
              go: { forward: -0.1, right: 0.1 },
              foot: "R",
              weight: false,
            },
          },
          {
            beat: 2,
            follow: {
              go: { forward: 0.1, right: -0.1 },
              foot: "L",
              weight: false,
            },
          },
        ],
        expectBeats: 3,
      },
      "test",
    ),
  );
  const figure: Figure = {
    ...authored,
    id: "pivot",
    steps: authored.steps.map((step, index) => ({
      ...step,
      id: String(index),
    })),
  };
  // The pivot feet do go round: they move.
  const pivot = figure.steps.find(
    (step) => step.partner === "lead" && step.movement.type === "arc",
  );
  assert.ok(pivot);
  for (const easing of [false, true])
    assert.equal(worstDoubleSlide(figure, easing).distance, 0);
});
