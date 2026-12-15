import { test } from "node:test";
import assert from "node:assert/strict";

import { loadFigures } from "../../db/figures/index.mts";
import {
  defineFigure,
  PARTNER_FEET_TOLERANCE,
} from "../../src/libs/dance/authoring.mts";
import type { StepRow } from "../../src/libs/dance/authoring.mts";
import {
  figureDurationBeats,
  footEase,
  footprintGap,
  poseAtBeat,
} from "../../src/libs/dance/fold.mts";
import { footHeading } from "../../src/libs/dance/pose.mts";
import type { Figure } from "../../src/libs/dance/step.mts";

/*
 * The partners' feet mustn't overlap by more than PARTNER_FEET_TOLERANCE
 * (each foot drawn as its footprint, pointing the way the foot points;
 * footprintGap). The authoring check applies the same rule at every
 * sixteenth of a beat and every step's end, through linear playback; this
 * samples every figure more finely, every 1/128 beat, linear and eased.
 */

/** The closest a lead footprint and a follow footprint come, through
 *  linear and eased playback every 1/128 beat, where, and which feet. */
function worstPartnerFeetGap(figure: Figure): {
  gap: number;
  beat: number;
  feet: string;
} {
  let worst = { gap: Infinity, beat: 0, feet: "" };
  const end = figureDurationBeats(figure);
  for (const options of [{}, { footEasing: footEase }])
    for (let beat = 0; beat <= end + 1e-9; beat += 1 / 128) {
      const pose = poseAtBeat(figure, beat, options);
      for (const lead of ["left", "right"] as const)
        for (const follow of ["left", "right"] as const) {
          const gap = footprintGap(
            pose.lead[lead].position,
            footHeading(pose.lead, lead),
            pose.follow[follow].position,
            footHeading(pose.follow, follow),
          );
          if (gap < worst.gap)
            worst = {
              gap,
              beat: beat + 1,
              feet: `his ${lead} and her ${follow}`,
            };
        }
    }
  return worst;
}

function asFigure(authored: ReturnType<typeof defineFigure>): Figure {
  return {
    ...authored,
    id: authored.name,
    steps: authored.steps.map((step, index) => ({
      ...step,
      id: String(index),
    })),
  };
}

test("partner feet: the partners' footprints never overlap, in every figure", async (t) => {
  for (const authored of loadFigures()) {
    const figure = asFigure(authored);
    await t.test(figure.name, () => {
      const { gap, beat, feet } = worstPartnerFeetGap(figure);
      assert.ok(
        gap >= -PARTNER_FEET_TOLERANCE,
        `${feet} overlap by ${(-gap * 100).toFixed(1)} cm at beat ${beat.toFixed(3)} (at most ${PARTNER_FEET_TOLERANCE * 100} cm)`,
      );
    });
  }
});

function figure(steps: StepRow[]): Figure {
  return asFigure(
    defineFigure({
      name: "Feet",
      style: "test",
      time: "4/4",
      steps,
      skipChecks: ["own feet", "partner spacing", "hold"],
    }),
  );
}

test("partner feet: toes on toes are caught even with the feet's middles 20 cm apart", () => {
  // From closed hold (his left at (-0.1, 0), her right at (0, 0.4)) his
  // left steps 0.1 right and 0.2 forward, to (0, 0.2): in line with her
  // right, both pointing along the line, middles 20 cm apart. The
  // footprints are 26 cm long, so they overlap by 6 cm.
  const { gap } = worstPartnerFeetGap(
    figure([{ lead: { go: { forward: 0.2, right: 0.1 } }, length: "Q" }]),
  );
  assert.ok(Math.abs(gap + 0.06) < 1e-6, `gap ${gap}`);
});

test("partner feet: feet side by side may touch, closer than 10 cm between middles", () => {
  // His left steps 0.01 right, to (-0.09, 0): beside her right's line,
  // 9 cm from it, the two footprints' edges just touching wherever they
  // pass.
  const { gap } = worstPartnerFeetGap(
    figure([{ lead: { go: { forward: 0.4, right: 0.01 } }, length: "Q" }]),
  );
  assert.ok(gap >= -PARTNER_FEET_TOLERANCE, `gap ${gap}`);
});
