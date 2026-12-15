import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  defineFigure,
  parseFigureDefinition,
  stancePose,
} from "../../src/libs/dance/authoring.mts";
import {
  poseAtBeat,
  sequencePoseAtBeat,
  figureDurationBeats,
  footprintGap,
  footEase,
} from "../../src/libs/dance/fold.mts";
import {
  chestFacing,
  footHeading,
  type Pose,
} from "../../src/libs/dance/pose.mts";
import type { Figure } from "../../src/libs/dance/step.mts";
import { bodyPosition } from "../../src/libs/dance/weight.mts";
import { placeEntry } from "../../src/libs/dance/chain.mts";
import { applyTransform } from "../../src/libs/dance/floor.mts";
import { assessJoin } from "../../src/libs/dance/join.mts";
import { solveSkeleton } from "../../src/libs/body/skeleton.mts";
import { assessLateralBalance } from "../../src/libs/body/balance.mts";
import { segmentDistance } from "../support/legClearance.mts";
import { onTheCount } from "../support/dance.mts";

function load(file: string) {
  const definition = parseFigureDefinition(
    JSON.parse(
      readFileSync(
        new URL(`../../db/figures/${file}.json`, import.meta.url),
        "utf8",
      ),
    ),
    file,
  );
  const authored = defineFigure(definition);
  const figure: Figure = {
    ...authored,
    id: file,
    steps: authored.steps.map((step, index) => ({
      ...step,
      id: String(index),
    })),
  };
  return { definition, figure };
}
const { definition: checkDefinition, figure: check } = load("contra-check");
const { definition: recoveryDefinition, figure: recovery } = load(
  "contra-check-recovery",
);
const { definition: promenadeDefinition, figure: promenade } = load(
  "contra-check-recovery-promenade",
);
const close = (a: number, b: number) =>
  assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
function poseClose(a: Pose, b: Pose) {
  for (const partner of ["lead", "follow"] as const) {
    close(a[partner].orientation, b[partner].orientation);
    close(a[partner].chestTurn ?? 0, b[partner].chestTurn ?? 0);
    close(a[partner].lean?.forward ?? 0, b[partner].lean?.forward ?? 0);
    close(a[partner].lean?.right ?? 0, b[partner].lean?.right ?? 0);
    close(a[partner].head?.turn ?? 0, b[partner].head?.turn ?? 0);
    close(a[partner].head?.tilt ?? 0, b[partner].head?.tilt ?? 0);
    close(a[partner].rise, b[partner].rise);
    assert.deepEqual(a[partner].bodyOffset, b[partner].bodyOffset);
    for (const foot of ["left", "right"] as const) {
      close(a[partner][foot].position.x, b[partner][foot].position.x);
      close(a[partner][foot].position.y, b[partner][foot].position.y);
      close(a[partner][foot].weight, b[partner][foot].weight);
      close(footHeading(a[partner], foot), footHeading(b[partner], foot));
    }
  }
}

test("Contra Check pair: all authoring checks run, with separate three-count figures", () => {
  for (const definition of [
    checkDefinition,
    recoveryDefinition,
    promenadeDefinition,
  ]) {
    assert.deepEqual(definition.skipChecks ?? [], []);
    assert.equal(definition.style, "waltz");
    assert.equal(definition.time, "3/4");
  }
  close(figureDurationBeats(check), 3);
  close(figureDurationBeats(recovery), 3);
  poseClose(
    check.startPose,
    stancePose("closed", { lead: "right", follow: "left" }),
  );
  assert.deepEqual(
    check.steps.map((s) => [s.partner, s.foot, s.beat, s.duration, s.weight]),
    [
      ["lead", "left", 1, 1, 1],
      ["follow", "right", 1, 1, 1],
      ["lead", "right", 2, 2, 0],
      // Her check held in three parts, so her shape comes in order: the
      // sway held through the first half of 2, the head in the second,
      // then held.
      ["follow", "left", 2, 0.5, 0],
      ["follow", "left", 2.5, 0.5, 0],
      ["follow", "left", 3, 1, 0],
    ],
  );
});

test("Contra Check: a full forward/back CBMP check, modest contra rotation and a held finish", () => {
  const p = poseAtBeat(check, 1);
  close(p.lead.left.position.x, 0.04);
  close(p.lead.left.position.y, 0.5);
  close(p.lead.right.position.x, 0.1);
  close(p.lead.right.position.y, 0);
  close(p.follow.right.position.x, 0.14);
  close(p.follow.right.position.y, 0.9);
  close(p.follow.left.position.x, 0.2);
  close(p.follow.left.position.y, 0.4);
  // The contra rotation is in the upper bodies: the hips and feet keep
  // facing the line, and the chests turn 15° left from them.
  close(p.lead.orientation, 0);
  close(p.follow.orientation, 180);
  close(chestFacing(p.lead), 345);
  close(chestFacing(p.follow), 165);
  // Over 1 she steps back leaning back and swaying strongly to the left,
  // and he sways a little to the left as he supports her (owner,
  // 2026-12-15); the heads stay neutral.
  assert.deepEqual(p.follow.lean, { forward: -8, right: -15 });
  assert.equal(p.follow.head, undefined);
  assert.deepEqual(p.lead.lean, { forward: 0, right: -5 });
  assert.equal(p.lead.head, undefined);
  for (const partner of ["lead", "follow"] as const)
    for (const foot of ["left", "right"] as const)
      close(footHeading(p[partner], foot), partner === "lead" ? 0 : 180);
  // The feet stay put while she shapes the check.
  for (const beat of [1.5, 2, 2.5, 3])
    for (const partner of ["lead", "follow"] as const)
      for (const foot of ["left", "right"] as const) {
        const q = poseAtBeat(check, beat)[partner][foot].position;
        close(q.x, p[partner][foot].position.x);
        close(q.y, p[partner][foot].position.y);
      }
  // Then the sway held, her head still by the middle of 2; the head
  // turned left and tipped back by the end of 2; all of it held through
  // 3, which is the contra check stance.
  const half = poseAtBeat(check, 1.5).follow;
  assert.deepEqual(half.lean, { forward: -8, right: -15 });
  assert.equal(half.head, undefined);
  const stance = stancePose("contra check", {
    lead: "left",
    follow: "right",
  });
  assert.deepEqual(stance.follow.lean, { forward: -8, right: -15 });
  assert.deepEqual(stance.lead.lean, { forward: 0, right: -5 });
  assert.deepEqual(stance.follow.head, { turn: -45, tilt: -10 });
  for (const beat of [2, 2.5, 3]) poseClose(poseAtBeat(check, beat), stance);
  poseClose(check.endPose, recovery.startPose);
});

test("Closed Recovery: replace weight, side, close; finish ready for an LF figure", () => {
  assert.deepEqual(
    recovery.steps.map((s) => [
      s.partner,
      s.foot,
      s.beat,
      s.duration,
      s.weight,
    ]),
    [
      ["lead", "right", 1, 1, 1],
      ["follow", "left", 1, 1, 1],
      ["lead", "left", 2, 1, 1],
      ["follow", "right", 2, 1, 1],
      ["lead", "right", 3, 1, 1],
      ["follow", "left", 3, 1, 1],
    ],
  );
  // Where the feet rest at each count (onTheCount).
  const recovered = poseAtBeat(onTheCount(recovery), 1);
  for (const partner of ["lead", "follow"] as const) {
    for (const foot of ["left", "right"] as const) {
      close(
        recovered[partner][foot].position.x,
        recovery.startPose[partner][foot].position.x,
      );
      close(
        recovered[partner][foot].position.y,
        recovery.startPose[partner][foot].position.y,
      );
    }
    close(recovered[partner].orientation, partner === "lead" ? 0 : 180);
    // Recovering unwinds the upper body square to the hips.
    assert.equal(recovered[partner].chestTurn, undefined);
    assert.equal(recovered[partner].lean, undefined);
    assert.equal(recovered[partner].head, undefined);
  }
  const side = poseAtBeat(onTheCount(recovery), 2);
  close(side.lead.left.position.x, -0.3);
  close(side.lead.left.position.y, 0);
  close(side.follow.right.position.x, -0.2);
  close(side.follow.right.position.y, 0.4);
  const closed = applyTransform(
    { position: { x: -0.2, y: 0 }, rotation: 0 },
    stancePose("closed", { lead: "right", follow: "left" }),
  );
  poseClose(recovery.endPose, closed);
  const closing = recovery.steps.filter((s) => s.beat === 3);
  assert.ok(
    closing.every((s) => s.weightTiming === "late" && s.riseTiming === "late"),
  );
});

test("Contra Check pair: exact connections, including ordinary incoming/outgoing waltz figures", () => {
  const incoming = placeEntry(load("rf-closed-change").figure, undefined);
  assert.equal(assessJoin(incoming.resolvedEndPose, check).fits, true);
  const checked = placeEntry(check, incoming),
    recovered = placeEntry(recovery, checked);
  assert.equal(assessJoin(checked.resolvedEndPose, recovery).fits, true);
  poseClose(checked.resolvedEndPose, recovered.resolvedStartPose);
  assert.equal(
    assessJoin(recovered.resolvedEndPose, load("lf-closed-change").figure).fits,
    true,
  );
  assert.equal(assessJoin(recovered.resolvedEndPose, check).fits, true);
});

for (const [label, target] of [
  ["closed", recovery],
  ["promenade", promenade],
] as const) {
  test(`Contra Check ${label} pair: every footprint and thigh/shin pair clears, with ordinary reach and balance`, () => {
    const first = placeEntry(check, undefined),
      entries = [first, placeEntry(target, first)];
    // No interval is omitted for cross:true. Include all six beats, both easing
    // modes and the join itself. These are mannequin capsule proxies, not meshes.
    for (const options of [{}, { footEasing: footEase }])
      for (let sample = 0; sample <= 6 * 256; sample++) {
        const beat = sample / 256,
          p = sequencePoseAtBeat(entries, beat, options);
        assert.ok(p, `Pair has a pose at beat ${beat}`);
        const skeleton = solveSkeleton(p),
          feet = [],
          bones = [];
        const l = bodyPosition(p.lead),
          f = bodyPosition(p.follow);
        if (label === "closed") {
          close(f.x - l.x, 0.1);
          close(f.y - l.y, 0.4);
        } else {
          // Opening and the curved passing routes change the offset's x/y
          // components. Keep ordinary hold distance throughout, bounded by
          // the existing promenade-apart separation (about 55 cm).
          const separation = Math.hypot(f.x - l.x, f.y - l.y);
          // In the promenade recovery both swivel on their balls on 2,
          // so from the start of 1 their weight moves forward onto the
          // balls of their feet, which face each other, and the hips
          // come up to about 8 cm closer than in closed hold.
          assert.ok(
            separation >= 0.32 && separation <= 0.56,
            `Hold separation at ${beat}`,
          );
        }
        for (const partner of ["lead", "follow"] as const) {
          const s = skeleton[partner];
          assert.deepEqual(s.legShortfall, { left: 0, right: 0 });
          // The full check's long step lowers the hips a little more than
          // its 8 cm of rise alone (about 7 cm at its deepest).
          assert.ok(s.hipDrop <= 0.08, `Hip lowering ${partner} at ${beat}`);
          assert.equal(
            assessLateralBalance(p[partner], s).plausible,
            true,
            `Balance ${partner} at ${beat}`,
          );
          for (const side of ["left", "right"] as const) {
            feet.push({
              p: p[partner][side].position,
              h: footHeading(p[partner], side),
            });
            const j = s.joints;
            bones.push(
              {
                partner,
                side,
                a: j[`${side}UpperLeg`],
                b: j[`${side}LowerLeg`],
                r: 0.06,
              },
              {
                partner,
                side,
                a: j[`${side}LowerLeg`],
                b: j[`${side}Foot`],
                r: 0.045,
              },
            );
          }
        }
        for (let i = 0; i < feet.length; i++)
          for (let k = i + 1; k < feet.length; k++) {
            const a = feet[i],
              b = feet[k];
            assert.ok(
              footprintGap(a.p, a.h, b.p, b.h) >= 0.005,
              `Footprints ${i}/${k} at ${beat}`,
            );
          }
        for (let i = 0; i < bones.length; i++)
          for (let k = i + 1; k < bones.length; k++) {
            const a = bones[i],
              b = bones[k];
            if (a.partner === b.partner && a.side === b.side) continue;
            assert.ok(
              segmentDistance(a.a, a.b, b.a, b.b) - a.r - b.r >= 0.005,
              `Legs ${a.partner} ${a.side}/${b.partner} ${b.side} at ${beat}`,
            );
          }
      }
  });
}

test("Promenade Recovery: shares the checked entry and stationary recovery without changing the closed option", () => {
  poseClose(promenade.startPose, check.endPose);
  poseClose(promenade.startPose, recovery.startPose);
  assert.equal(figureDurationBeats(promenade), 3);
  assert.deepEqual(
    promenade.steps.map((s) => [
      s.partner,
      s.foot,
      s.beat,
      s.duration,
      s.weight,
    ]),
    [
      // Replace weight (his RF and her LF settling for the swivel to
      // come), then his LF and her RF back to closed position on 1&.
      ["lead", "right", 1, 0.5, 1],
      ["follow", "left", 1, 0.5, 1],
      ["lead", "left", 1.5, 0.5, 0],
      ["follow", "right", 1.5, 0.5, 0],
      // Swivel on both feet on 2, the weight shared.
      ["lead", "left", 2, 1, 0.5],
      ["follow", "right", 2, 1, 0.5],
      // Forward into promenade on 3.
      ["lead", "left", 3, 1, 1],
      ["follow", "right", 3, 1, 1],
    ],
  );
  // The settle is a short slide, just what the ball swivel takes back.
  for (const step of promenade.steps.slice(0, 2)) {
    assert.equal(step.movement.type, "straight");
    if (step.movement.type === "straight")
      assert.ok(step.movement.distance < 0.05);
  }
});

test("Promenade Recovery: back to closed position, swivel on both feet, forward into promenade", () => {
  const end = promenade.endPose;
  const expected = applyTransform(
    {
      position: { x: -0.37071067811865477, y: -0.07071067811865477 },
      rotation: 0,
    },
    stancePose("promenade apart", { lead: "left", follow: "right" }),
  );
  poseClose(end, expected);
  close(end.lead.orientation, 315);
  close(end.follow.orientation, 225);
  close(end.lead.left.position.x, -0.37071067811865477);
  close(end.lead.left.position.y, -0.07071067811865477);
  close(end.lead.right.position.x, 0.1);
  close(end.lead.right.position.y, 0);
  close(end.follow.left.position.x, 0.2);
  close(end.follow.left.position.y, 0.4);
  // After 1&, both are in closed position; after the swivel on 2, his RF
  // and her LF are on their promenade spots and every foot points into
  // promenade, before the leading feet step forward on 3.
  const closed = poseAtBeat(promenade, 1);
  close(closed.lead.left.position.x - closed.lead.right.position.x, -0.2);
  close(closed.lead.left.position.y, closed.lead.right.position.y);
  const swivelled = poseAtBeat(promenade, 2);
  close(swivelled.lead.right.position.x, 0.1);
  close(swivelled.lead.right.position.y, 0);
  close(swivelled.follow.left.position.x, 0.2);
  close(swivelled.follow.left.position.y, 0.4);
  for (const partner of ["lead", "follow"] as const) {
    for (const foot of ["left", "right"] as const)
      close(footHeading(swivelled[partner], foot), end[partner].orientation);
    close(footHeading(end[partner], "left"), end[partner].orientation);
    close(footHeading(end[partner], "right"), end[partner].orientation);
  }
});

test("Promenade Recovery: exact check entry and an exact onward Open Natural Turn connection", () => {
  const first = placeEntry(check, undefined),
    second = placeEntry(promenade, first);
  poseClose(first.resolvedEndPose, second.resolvedStartPose);
  assert.equal(assessJoin(first.resolvedEndPose, promenade).fits, true);
  const next = load("open-natural-turn").figure,
    third = placeEntry(next, second);
  assert.equal(assessJoin(second.resolvedEndPose, next).fits, true);
  poseClose(second.resolvedEndPose, third.resolvedStartPose);
});
