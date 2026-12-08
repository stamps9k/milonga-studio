import assert from "node:assert/strict";
import test from "node:test";
import { loadFigures } from "../../db/figures/index.mts";
import { LEG_CONTACT, ownLegGap } from "../../src/libs/body/legContact.mts";
import { DEFAULT_PROPORTIONS } from "../../src/libs/body/proportions.mts";
import { solveSkeleton } from "../../src/libs/body/skeleton.mts";
import {
  defineFigure,
  holdForStyle,
  parseFigureDefinition,
} from "../../src/libs/dance/authoring.mts";
import {
  figureDurationBeats,
  footEase,
  poseAtBeat,
} from "../../src/libs/dance/fold.mts";
import type { Figure, Partner } from "../../src/libs/dance/step.mts";

/**
 * A dancer's own legs mustn't pass through each other. Where the legs
 * cross (a whisk, a cruzada, a step forward and across in CBMP) one goes
 * in front of the other, so at most they brush: the same allowance as
 * the partners' legs in standard hold (LEG_CONTACT, 1 cm). Nothing else
 * checks a dancer's two legs against each other, and footprints may
 * overlap while feet are crossed on purpose, so without this a crossing
 * foot could go straight through the standing leg (the Natural Promenade
 * Turn's step 2 once did, shins crossing by 9 cm). Provisional, like the
 * other contact allowances.
 */
const OWN_LEG_CONTACT = LEG_CONTACT;

const PARTNERS = ["lead", "follow"] as const;

/**
 * Figures whose legs still pass through each other, with how far (in
 * metres, surface to surface) at worst, for the owner's review. They may
 * not get worse, and the test says when one passes so it can come off
 * the list.
 */
const NOT_YET: Record<string, Partial<Record<Partner, number>>> = {
  // Her twist and his cross: thighs 11.8 cm, shins 7.0 cm.
  "Natural Twist Turn": { lead: -0.071, follow: -0.119 },
  // His whisk cross behind on the oversway's ending: shins 5.5 cm.
  "Promenade Sway and Oversway (whisk ending)": { lead: -0.056 },
  // The crosses on counts 3 and 4: shins 3.0 and 4.2 cm.
  "Weave from Promenade Position (book)": { lead: -0.031, follow: -0.043 },
  // The whisk's cross behind: shins 2.7 cm.
  Whisk: { lead: -0.028, follow: -0.028 },
  "Back Whisk": { lead: -0.028, follow: -0.028 },
  // His step 1 closing across: thighs 2.4 cm.
  "Five Step": { lead: -0.025 },
};

/** The closest each dancer's own legs come, through linear and eased
 *  playback every 1/128 beat, and where. */
function worstOwnLegGap(
  figure: Figure,
): Record<Partner, { gap: number; beat: number }> {
  const hold = holdForStyle(figure.style);
  const worst = {
    lead: { gap: Infinity, beat: 0 },
    follow: { gap: Infinity, beat: 0 },
  };
  const end = figureDurationBeats(figure);
  for (const options of [{}, { footEasing: footEase }]) {
    for (let beat = 0; beat <= end + 1e-9; beat += 1 / 128) {
      const couple = solveSkeleton(
        poseAtBeat(figure, beat, options),
        DEFAULT_PROPORTIONS,
        hold,
      );
      for (const partner of PARTNERS) {
        const gap = ownLegGap(couple[partner]);
        if (gap < worst[partner].gap) worst[partner] = { gap, beat };
      }
    }
  }
  return worst;
}

test("own legs: each dancer's legs pass each other no closer than brushing, in every figure", async (t) => {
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
      const worst = worstOwnLegGap(figure);
      for (const partner of PARTNERS) {
        const { gap, beat } = worst[partner];
        const known = NOT_YET[figure.name]?.[partner];
        if (known !== undefined) {
          assert.ok(
            gap >= known,
            `${partner}'s legs now pass ${(-gap * 100).toFixed(1)} cm into each other at beat ${beat.toFixed(3)}, worse than the ${(-known * 100).toFixed(1)} cm listed in NOT_YET`,
          );
          assert.ok(
            gap < -OWN_LEG_CONTACT,
            `${figure.name}: the ${partner}'s legs now keep apart: take it off NOT_YET`,
          );
          continue;
        }
        assert.ok(
          gap >= -OWN_LEG_CONTACT,
          `${partner}'s legs pass ${(-gap * 100).toFixed(1)} cm into each other at beat ${beat.toFixed(3)} (at most ${OWN_LEG_CONTACT * 100} cm)`,
        );
      }
    });
  }
});

test("own legs: a foot stepping straight through the standing leg is caught", () => {
  // A forward step that crosses the right foot straight over in front of
  // the left, the way the Natural Promenade Turn's step 2 once did.
  const authored = defineFigure(
    parseFigureDefinition(
      {
        name: "Through",
        style: "waltz",
        time: "3/4",
        notes: "test",
        skipChecks: ["crossed feet", "own feet", "partner spacing", "hold"],
        steps: [
          {
            beat: 1,
            lead: {
              go: { forward: 0.1, right: -0.35 },
              foot: "R",
              cross: true,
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
    id: "through",
    steps: authored.steps.map((step, index) => ({
      ...step,
      id: String(index),
    })),
  };
  assert.ok(worstOwnLegGap(figure).lead.gap < -OWN_LEG_CONTACT);
});
