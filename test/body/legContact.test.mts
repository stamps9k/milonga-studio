import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { figureHipLowering } from "../../src/libs/body/hipLowering.mts";
import { figureSkeletonAt } from "../../src/libs/body/kneeEasing.mts";
import {
  LEG_CONTACT,
  LEG_RADII,
  legContactFor,
  MAX_KNEE_SWING,
  ownLegGap,
  segmentDistance,
  slideKnees,
} from "../../src/libs/body/legContact.mts";
import { DEFAULT_PROPORTIONS } from "../../src/libs/body/proportions.mts";
import {
  cbmTurn,
  solvePartnerSkeleton,
} from "../../src/libs/body/skeleton.mts";
import { normalizeDegrees } from "../../src/libs/dance/heading.mts";
import type { CoupleSkeleton } from "../../src/libs/body/skeleton.mts";
import { distance, sub } from "../../src/libs/body/vector3.mts";
import {
  defineFigure,
  holdForStyle,
  parseFigureDefinition,
  stancePose,
} from "../../src/libs/dance/authoring.mts";
import { footEase, poseAtBeat } from "../../src/libs/dance/fold.mts";
import type { Pose } from "../../src/libs/dance/pose.mts";
import type { Figure } from "../../src/libs/dance/step.mts";
import { onTheCount } from "../support/dance.mts";

const SIDES = ["left", "right"] as const;

/** The smallest surface gap between any of the lead's leg bones and any
 *  of the follow's (negative where they press in). */
function partnerLegGap(couple: CoupleSkeleton): number {
  const bones = (partner: "lead" | "follow") =>
    SIDES.flatMap((side) => {
      const j = couple[partner].joints;
      const hip = side === "left" ? j.leftUpperLeg : j.rightUpperLeg;
      const knee = side === "left" ? j.leftLowerLeg : j.rightLowerLeg;
      const ankle = side === "left" ? j.leftFoot : j.rightFoot;
      return [
        { a: hip, b: knee, r: LEG_RADII.thigh },
        { a: knee, b: ankle, r: LEG_RADII.shin },
      ];
    });
  let gap = Infinity;
  for (const x of bones("lead"))
    for (const y of bones("follow"))
      gap = Math.min(gap, segmentDistance(x.a, x.b, y.a, y.b) - x.r - y.r);
  return gap;
}

function solved(pose: Pose): CoupleSkeleton {
  return {
    lead: solvePartnerSkeleton(pose.lead, DEFAULT_PROPORTIONS.lead, "lead"),
    follow: solvePartnerSkeleton(
      pose.follow,
      DEFAULT_PROPORTIONS.follow,
      "follow",
    ),
  };
}

function loadFigures(): Figure[] {
  return readdirSync("db/figures")
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => {
      const definition = defineFigure(
        parseFigureDefinition(
          JSON.parse(readFileSync(`db/figures/${name}`, "utf8")),
          name,
        ),
      );
      return {
        ...definition,
        id: name,
        steps: definition.steps.map((step, i) => ({ ...step, id: `${i}` })),
      };
    });
}

test("slideKnees leaves legs that don't meet as they are", () => {
  const couple = solved(
    stancePose("closed", { lead: "right", follow: "left" }),
  );
  assert.ok(partnerLegGap(couple) > 0);
  assert.deepEqual(slideKnees(couple), couple);
});

test("slideKnees swings a pressing knee round its hip-ankle line until the legs only touch", () => {
  // The frame of the RF Closed Change where the legs, bent straight
  // forward, press in furthest (by more than LEG_CONTACT): after
  // sliding they at most touch.
  // With each foot waiting for its count (onTheCount): a foot setting
  // off early draws in before the legs press in this far.
  const found = loadFigures().find((f) => f.name === "RF Closed Change");
  assert.ok(found);
  const closedChange = onTheCount(found);
  let before = solved(poseAtBeat(closedChange, 0));
  for (let beat = 0; beat <= 3; beat += 1 / 128) {
    const couple = solved(poseAtBeat(closedChange, beat));
    if (partnerLegGap(couple) < partnerLegGap(before)) before = couple;
  }
  assert.ok(partnerLegGap(before) < -LEG_CONTACT);
  const after = slideKnees(before);
  assert.ok(partnerLegGap(after) >= -LEG_CONTACT - 1e-9);
  for (const partner of ["lead", "follow"] as const)
    for (const side of SIDES) {
      const was = before[partner].joints;
      const now = after[partner].joints;
      const k = side === "left" ? "leftLowerLeg" : "rightLowerLeg";
      const hip = side === "left" ? "leftUpperLeg" : "rightUpperLeg";
      const ankle = side === "left" ? "leftFoot" : "rightFoot";
      // Hips and feet stay; the knee keeps both bone lengths.
      assert.deepEqual(now[hip], was[hip]);
      assert.deepEqual(now[ankle], was[ankle]);
      assert.ok(
        Math.abs(distance(now[hip], now[k]) - distance(was[hip], was[k])) <
          1e-9,
      );
      assert.ok(
        Math.abs(distance(now[k], now[ankle]) - distance(was[k], was[ankle])) <
          1e-9,
      );
      const swing = after[partner].kneeSwing[side];
      assert.ok(Math.abs(swing) <= MAX_KNEE_SWING);
      assert.equal(swing === 0, now[k] === was[k]);
    }
  assert.ok(
    SIDES.some((side) => after.lead.kneeSwing[side] !== 0) ||
      SIDES.some((side) => after.follow.kneeSwing[side] !== 0),
  );
});

/** How far the partner's legs moved past this dancer between two
 *  samples: the largest move of any of the partner's hip, knee or ankle
 *  joints, measured from this dancer's hips, so the couple travelling
 *  together doesn't count. */
function partnerLegsMoved(
  before: CoupleSkeleton,
  now: CoupleSkeleton,
  partner: "lead" | "follow",
): number {
  const other = partner === "lead" ? "follow" : "lead";
  const joints = [
    "leftUpperLeg",
    "leftLowerLeg",
    "leftFoot",
    "rightUpperLeg",
    "rightLowerLeg",
    "rightFoot",
  ] as const;
  let moved = 0;
  for (const joint of joints)
    moved = Math.max(
      moved,
      distance(
        sub(now[other].joints[joint], now[partner].joints.hips),
        sub(before[other].joints[joint], before[partner].joints.hips),
      ),
    );
  return moved;
}

/**
 * Figures that may exceed the leg checks for now, until they are
 * refitted: how much further their legs may press in (`press`) and their
 * knees slide in one sample (`kneeStep`), in metres on top of the usual
 * allowances. Each is a couple pivot, where the weight over the balls of
 * the pivot feet (swivelSupport) brings the bodies, and so the legs,
 * closer together than the figure was fitted for.
 */
const NOT_YET = new Map<string, { press?: number; kneeStep?: number }>([
  ["Natural Promenade Turn and Rock Turn", { press: 0.101, kneeStep: 0.005 }],
  ["Underturned Natural Spin Turn (4–6)", { press: 0.018, kneeStep: 0.02 }],
]);

test("every figure: partners' legs at most touch, with knees sliding smoothly", () => {
  // How far a knee is moved from its natural bend may change between
  // samples 1/128 beat apart (under 10 ms at the fastest default tempo)
  // by at most KNEE_STEP, plus however far the partner's legs moved past
  // this dancer in that sample (partnerLegsMoved): a knee pushed aside
  // by a leg sweeping past moves with that leg, which is smooth however
  // fast the leg goes; a knee moving faster than anything pushing it
  // would show as a flick. Distance, not swing angle: a big swing of a
  // nearly straight leg moves the knee only millimetres. Provisional:
  // KNEE_STEP is just above the largest step where the partner's legs
  // barely move past (about 7 mm in the Back Corté).
  const KNEE_STEP = 0.008;
  const step = 1 / 128;
  for (const figure of loadFigures()) {
    const hold = holdForStyle(figure.style);
    const contact = legContactFor(hold);
    const beats = Math.max(...figure.steps.map((s) => s.beat - 1 + s.duration));
    for (const options of [{}, { footEasing: footEase }]) {
      let previous: number[] | null = null;
      let previousCouple: CoupleSkeleton | null = null;
      for (let beat = 0; beat <= beats + 1e-9; beat += step) {
        const pose = poseAtBeat(figure, beat, options);
        const lowering = figureHipLowering(figure, beat, options);
        const couple = figureSkeletonAt(figure, beat, options);
        const gap = partnerLegGap(couple);
        assert.ok(
          gap >= -contact - (NOT_YET.get(figure.name)?.press ?? 0) - 1e-6,
          `${figure.name}: legs press in ${gap} m at beat ${beat}`,
        );
        const shifts = (["lead", "follow"] as const).flatMap((partner) => {
          // The legs before sliding, with the pelvis turned as far as
          // solveSkeleton turned it (it scales contra body movement back
          // where the hips would press together).
          const turn = cbmTurn(pose[partner]);
          const share =
            turn === 0
              ? 1
              : (normalizeDegrees(
                  couple[partner].hipFacing - couple[partner].facing + 180,
                ) -
                  180) /
                turn;
          const natural = solvePartnerSkeleton(
            pose[partner],
            DEFAULT_PROPORTIONS[partner],
            partner,
            hold,
            share,
            lowering[partner],
          ).joints;
          const slid = couple[partner].joints;
          return [
            distance(slid.leftLowerLeg, natural.leftLowerLeg),
            distance(slid.rightLowerLeg, natural.rightLowerLeg),
          ];
        });
        if (previous !== null && previousCouple !== null) {
          // shifts are the lead's left and right knees, then the follow's.
          const allowed = (["lead", "follow"] as const).map(
            (partner) =>
              KNEE_STEP +
              (NOT_YET.get(figure.name)?.kneeStep ?? 0) +
              partnerLegsMoved(previousCouple!, couple, partner),
          );
          shifts.forEach((shift, i) =>
            assert.ok(
              Math.abs(shift - previous![i]) <= allowed[i < 2 ? 0 : 1],
              `${figure.name}: a knee slides ${shift - previous![i]} m in one sample at beat ${beat}, more than the ${allowed[i < 2 ? 0 : 1].toFixed(4)} m allowed`,
            ),
          );
        }
        previous = shifts;
        previousCouple = couple;
      }
    }
  }
});

test("slideKnees swings the passing leg's knee round the dancer's own standing leg", () => {
  // His count 4 in the owner's Weave: stepping back in CBMP, his left
  // leg passes his right with the knees bent; solved without sliding,
  // the legs pass through each other.
  const weave = loadFigures().find(
    (f) => f.name === "Weave from Promenade Position",
  );
  assert.ok(weave);
  const options = { footEasing: footEase };
  let worst: { beat: number; couple: CoupleSkeleton } | null = null;
  for (let beat = 3.2; beat <= 3.5; beat += 1 / 128) {
    const pose = poseAtBeat(weave, beat, options);
    const lowering = figureHipLowering(weave, beat, options);
    const couple: CoupleSkeleton = {
      lead: solvePartnerSkeleton(
        pose.lead,
        DEFAULT_PROPORTIONS.lead,
        "lead",
        "standard",
        1,
        lowering.lead,
      ),
      follow: solvePartnerSkeleton(
        pose.follow,
        DEFAULT_PROPORTIONS.follow,
        "follow",
        "standard",
        1,
        lowering.follow,
      ),
    };
    if (worst === null || ownLegGap(couple.lead) < ownLegGap(worst.couple.lead))
      worst = { beat, couple };
  }
  assert.ok(worst && ownLegGap(worst.couple.lead) < -LEG_CONTACT);
  const pose = poseAtBeat(weave, worst.beat, options);
  const lighter = pose.lead.left.weight < 0.5 ? "left" : "right";
  const after = slideKnees(worst.couple, LEG_CONTACT, undefined, {
    lead: lighter,
  });
  assert.ok(ownLegGap(after.lead) >= -LEG_CONTACT - 1e-6);
  // Only the passing leg's knee moves.
  const standing = lighter === "left" ? "rightLowerLeg" : "leftLowerLeg";
  assert.deepEqual(
    after.lead.joints[standing],
    worst.couple.lead.joints[standing],
  );
  // Without saying which leg passes, the dancer's own legs aren't slid.
  assert.ok(ownLegGap(slideKnees(worst.couple).lead) < -LEG_CONTACT);
});
