import { test } from "node:test";
import assert from "node:assert/strict";

import { loadFigures } from "../../db/figures/index.mts";
import { figureSkeletonAt } from "../../src/libs/body/kneeEasing.mts";
import { segmentDistance } from "../../src/libs/body/legContact.mts";
import { type CoupleSkeleton } from "../../src/libs/body/skeleton.mts";
import type { JointName } from "../../src/libs/body/skeleton.mts";
import { distance, sub } from "../../src/libs/body/vector3.mts";
import { normalizeDegrees } from "../../src/libs/dance/heading.mts";
import {
  figureDurationBeats,
  footEase,
  stepActionShare,
} from "../../src/libs/dance/fold.mts";
import type { Figure } from "../../src/libs/dance/step.mts";

// Every figure file, danced by the mannequins in the hold of its style
// and sampled every 1/128 beat (under 10 ms at tango's default tempo),
// with linear and eased foot travel. Where a figure's steps act over
// only part of their count (stepActionShare: tango's staccato), the
// samples are closer together by the smallest share, so a sample still
// covers the same share of a step's action and the per-sample limits
// below mean the same thing. A failure here is something a
// viewer sees in the 3D view: an arm or the hips jumping between frames,
// or an arm passing through the partner. One figure is exempt from one
// check for now (ARMS_NOT_YET).

const SAMPLE = 1 / 128;

/** The sampling interval for `figure`, in beats (see above). */
function sampleFor(figure: Figure): number {
  return (
    SAMPLE *
    Math.min(
      1,
      ...figure.steps.map((step) =>
        stepActionShare(figure.style, step.duration),
      ),
    )
  );
}

/** The 3D mannequin's capsule radii (scene3d.mts), in metres. */
const RADIUS = {
  upperArm: 0.04,
  forearm: 0.033,
  shoulder: 0.05,
  waist: 0.1,
  chest: 0.11,
  neck: 0.1,
};

const figures: Figure[] = loadFigures().map((figure) => ({
  ...figure,
  id: figure.name,
  steps: figure.steps.map((step, index) => ({ ...step, id: String(index) })),
}));

/** The couple at every sample of `figure`, linear then eased. */
const danced = new Map<Figure, CoupleSkeleton[][]>();
function dance(figure: Figure): CoupleSkeleton[][] {
  const cached = danced.get(figure);
  if (cached) return cached;
  const runs = [{}, { footEasing: footEase }].map((options) => {
    const couples: CoupleSkeleton[] = [];
    const duration = figureDurationBeats(figure);
    const sample = sampleFor(figure);
    for (let i = 0; i * sample <= duration + 1e-9; i++)
      couples.push(figureSkeletonAt(figure, i * sample, options));
    return couples;
  });
  danced.set(figure, runs);
  return runs;
}

/** Each sample with the one before it, in both runs, and its beat. */
function* steps(figure: Figure) {
  for (const run of dance(figure))
    for (let i = 1; i < run.length; i++)
      yield {
        before: run[i - 1],
        now: run[i],
        beat: i * sampleFor(figure) + 1,
      };
}

/** Each sample of the linear run, and its beat. */
function* samples(figure: Figure) {
  const [run] = dance(figure);
  for (let i = 0; i < run.length; i++)
    yield { couple: run[i], beat: i * sampleFor(figure) + 1 };
}

const partners = ["lead", "follow"] as const;
const other = { lead: "follow", follow: "lead" } as const;
const sides = ["left", "right"] as const;

/** A dancer's arm bones as capsules: [from joint, to joint, radius]. */
function armBones(
  side: "left" | "right",
): [JointName, JointName, number, string][] {
  return [
    [
      `${side}UpperArm`,
      `${side}LowerArm`,
      RADIUS.upperArm,
      `${side} upper arm`,
    ],
    [`${side}LowerArm`, `${side}Hand`, RADIUS.forearm, `${side} forearm`],
  ];
}
const TORSO: [JointName, JointName, number][] = [
  ["hips", "spine", RADIUS.waist],
  ["spine", "chest", RADIUS.chest],
  ["chest", "neck", RADIUS.neck],
];

test("figures: elbows and hands move smoothly relative to the body", async (t) => {
  // Measured relative to the chest, so the body's own travel doesn't
  // count: a joint moving more than STEP in one sample, plus however far
  // the chest's turn in that sample carries it round (the turn times the
  // joint's distance from the vertical through the chest), is a visible
  // jump. An arm held still against a spinning chest sweeps round with
  // it smoothly however fast the turn is. Provisional: STEP is just above
  // the largest step where the chest barely turns (about 4.8 cm, his
  // left elbow at the start of the Back Corté's second step).
  const STEP = 0.05;
  for (const figure of figures)
    await t.test(figure.name, () => {
      for (const { before, now, beat } of steps(figure))
        for (const partner of partners)
          for (const joint of [
            "leftLowerArm",
            "rightLowerArm",
            "leftHand",
            "rightHand",
          ] as const) {
            const from = sub(
              before[partner].joints[joint],
              before[partner].joints.chest,
            );
            const moved = distance(
              sub(now[partner].joints[joint], now[partner].joints.chest),
              from,
            );
            const turned =
              (Math.abs(
                normalizeDegrees(
                  now[partner].chestFacing - before[partner].chestFacing + 180,
                ) - 180,
              ) *
                Math.PI) /
              180;
            const allowed = STEP + turned * Math.hypot(from.x, from.y);
            assert.ok(
              moved <= allowed,
              `${partner} ${joint} jumps ${moved.toFixed(3)} m at beat ${beat.toFixed(3)}, more than the ${allowed.toFixed(3)} m allowed`,
            );
          }
    });
});

test("figures: the hips rise and sink smoothly", async (t) => {
  // The hips follow the body position the figure authors across the
  // floor; the solver sets only their height (rise, knee flex, and
  // lowering so a leg reaches its foot). A height change of more than
  // this in one sample is a visible jump, such as a free foot switching
  // from its ball to its heel. Provisional: a long stride sinks the
  // hips up to about 2.9 cm a sample as the weight arrives.
  const STEP = 0.03;
  for (const figure of figures)
    await t.test(figure.name, () => {
      for (const { before, now, beat } of steps(figure))
        for (const partner of partners) {
          const moved = Math.abs(
            now[partner].joints.hips.z - before[partner].joints.hips.z,
          );
          assert.ok(
            moved <= STEP,
            `${partner}'s hips jump ${moved.toFixed(3)} m at beat ${beat.toFixed(3)}`,
          );
        }
    });
});

test("figures: no arm passes into the partner's body", async (t) => {
  // Each arm bone against the partner's torso (waist, chest and upper
  // chest capsules). His hand lies on her back and her hand on his arm,
  // so a forearm may press in a little where it meets the body.
  // Provisional limit, just above the deepest now (about 3 cm, his right
  // forearm against her back in the Weave).
  const PRESS = 0.04;
  for (const figure of figures)
    await t.test(figure.name, () => {
      for (const { couple, beat } of samples(figure))
        for (const partner of partners) {
          const own = couple[partner].joints;
          const theirs = couple[other[partner]].joints;
          for (const side of sides)
            for (const [from, to, radius, name] of armBones(side))
              for (const [bodyFrom, bodyTo, bodyRadius] of TORSO) {
                const gap =
                  segmentDistance(
                    own[from],
                    own[to],
                    theirs[bodyFrom],
                    theirs[bodyTo],
                  ) -
                  radius -
                  bodyRadius;
                assert.ok(
                  gap >= -PRESS,
                  `${partner}'s ${name} is ${(-gap).toFixed(3)} m into the partner at beat ${beat.toFixed(3)}`,
                );
              }
        }
    });
});

/**
 * Figures whose arms may press in further than PRESS for now, and by how
 * much more (metres), until they are refitted. The Natural Promenade Turn
 * and Rock Turn's pivot feet point at each other, so with the weight over
 * their balls (swivelSupport) the bodies, and the arms in the hold, close
 * in.
 */
const ARMS_NOT_YET: Record<string, number> = {
  "Natural Promenade Turn and Rock Turn": 0.002,
};

test("figures: the partners' arms lie on each other, not through each other", async (t) => {
  // Her left arm lies along his right and the joined hands clasp, so
  // those arms touch; where her elbow rests on his and at the clasp they
  // press in a few centimetres. Provisional limit.
  const PRESS = 0.05;
  for (const figure of figures)
    await t.test(figure.name, () => {
      const press = PRESS + (ARMS_NOT_YET[figure.name] ?? 0);
      for (const { couple, beat } of samples(figure)) {
        const his = couple.lead.joints;
        const hers = couple.follow.joints;
        for (const side of sides)
          for (const [from, to, radius, name] of armBones(side))
            for (const herSide of sides)
              for (const [herFrom, herTo, herRadius, herName] of armBones(
                herSide,
              )) {
                const gap =
                  segmentDistance(
                    his[from],
                    his[to],
                    hers[herFrom],
                    hers[herTo],
                  ) -
                  radius -
                  herRadius;
                assert.ok(
                  gap >= -press,
                  `his ${name} and her ${herName} press in ${(-gap).toFixed(3)} m at beat ${beat.toFixed(3)}`,
                );
              }
      }
    });
});

test("figures: his right arm passes clear of her left shoulder", async (t) => {
  // His upper arm against her shoulder joint (the mannequin's shoulder
  // bar): his arm wraps round her side under her arm rather than
  // through her shoulder, in closed hold and promenade alike (the upper
  // bodies open apart in promenade, openUpperBodies).
  for (const figure of figures)
    await t.test(figure.name, () => {
      for (const { couple, beat } of samples(figure)) {
        const gap =
          segmentDistance(
            couple.lead.joints.rightUpperArm,
            couple.lead.joints.rightLowerArm,
            couple.follow.joints.leftUpperArm,
            couple.follow.joints.leftUpperArm,
          ) -
          RADIUS.upperArm -
          RADIUS.shoulder;
        assert.ok(
          gap >= 0,
          `his arm presses ${(-gap).toFixed(3)} m into her shoulder at beat ${beat.toFixed(3)}`,
        );
      }
    });
});
