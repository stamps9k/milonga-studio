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
  footEase,
  footprintGap,
  figureDurationBeats,
} from "../../src/libs/dance/fold.mts";
import { footHeading } from "../../src/libs/dance/pose.mts";
import type { Figure } from "../../src/libs/dance/step.mts";
import type { Pose } from "../../src/libs/dance/pose.mts";
import { placeEntry } from "../../src/libs/dance/chain.mts";
import { assessJoin } from "../../src/libs/dance/join.mts";
import { bodyPosition } from "../../src/libs/dance/weight.mts";
import { rotatePoint } from "../../src/libs/dance/heading.mts";
import { solveSkeleton } from "../../src/libs/body/skeleton.mts";
import { assessLateralBalance } from "../../src/libs/body/balance.mts";
import { segmentDistance } from "../support/legClearance.mts";
import { onTheCount } from "../support/dance.mts";
function definition(file: string) {
  return parseFigureDefinition(
    JSON.parse(
      readFileSync(
        new URL(`../../db/figures/${file}.json`, import.meta.url),
        "utf8",
      ),
    ),
    file,
  );
}
function load(file: string): Figure {
  const a = defineFigure(definition(file));
  return {
    ...a,
    id: file,
    steps: a.steps.map((s, i) => ({ ...s, id: String(i) })),
  };
}
const natural = load("open-natural-turn");
function close(a: number, b: number) {
  assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
}
function connection(actual: Pose, expected: Pose) {
  for (const partner of ["lead", "follow"] as const) {
    close(actual[partner].orientation, expected[partner].orientation);
    assert.equal(actual[partner].rise, expected[partner].rise);
    assert.equal(actual[partner].bodyOffset, undefined);
    for (const foot of ["left", "right"] as const) {
      const a = actual[partner][foot],
        e = expected[partner][foot];
      close(a.position.x, e.position.x);
      close(a.position.y, e.position.y);
      assert.equal(a.weight, e.weight);
      close(
        footHeading(actual[partner], foot),
        footHeading(expected[partner], foot),
      );
    }
  }
}
// The resolved endpoint: exactly closed hold, so closed-start figures join
// with no gap. Pin all four feet, not just an equivalent closed stance or
// rounded expectEnd.
const closedEnd: Pose = {
  lead: {
    left: {
      position: { x: -0.5034819443608074, y: 0.6777751566666487 },
      weight: 0,
    },
    right: {
      position: { x: -0.6145959909647288, y: 0.5114812342061383 },
      weight: 1,
    },
    orientation: 123.75,
    rise: 0,
  },
  follow: {
    left: {
      position: { x: -0.3375651693500579, y: 0.20610617977303958 },
      weight: 1,
    },
    right: {
      position: { x: -0.22645112274613738, y: 0.37240010223354886 },
      weight: 0,
    },
    orientation: 303.75,
    rise: 0,
  },
};

test("Open Natural Turn: entry/exit poses and count-2 landings are pinned", () => {
  connection(
    natural.startPose,
    stancePose("promenade apart", { lead: "left", follow: "right" }),
  );
  connection(natural.endPose, closedEnd);
  connection(poseAtBeat(natural, 3), closedEnd);
  // The count-2 outer feet don't step again: they come to rest where the
  // figure ends (put down short and carried there by their swivel on 3).
  for (const partner of ["lead", "follow"] as const) {
    const outer = partner === "lead" ? "left" : "right";
    assert.ok(
      !natural.steps.some(
        (s) => s.partner === partner && s.foot === outer && s.beat > 2,
      ),
    );
  }
});

test("Open Natural Turn: total turn, foot order, counts and flat rise remain", () => {
  assert.equal(figureDurationBeats(natural), 3);
  for (const partner of ["lead", "follow"] as const) {
    const steps = natural.steps.filter((s) => s.partner === partner);
    assert.deepEqual(
      steps.map((s) => s.beat),
      [1, 2, 3],
    );
    assert.deepEqual(
      steps.map((s) => s.duration),
      [1, 1, 1],
    );
    assert.deepEqual(
      steps.map((s) => s.foot),
      partner === "lead"
        ? ["right", "left", "right"]
        : ["left", "right", "left"],
    );
    assert.deepEqual(
      steps.map((s) => s.orientation),
      partner === "lead" ? [342.5, 93.75, 123.75] : [277.5, 273.75, 303.75],
    );
    assert.deepEqual(
      steps.map((s) => s.rise),
      [0, 0, 0],
    );
    assert.equal(steps[2].weightTiming, "late");
  }
  const first = definition("open-natural-turn").steps[0].lead;
  assert.equal(
    typeof first === "object" && "go" in first ? first.cross : false,
    true,
    "The deeper stride crosses in the body frame; dense clearance tests still cover its entire route",
  );
  const lead = natural.steps[2].movement;
  assert.equal(lead.type, "arc");
  if (lead.type === "arc")
    assert.ok(
      lead.arcLength < 1.25,
      "Uncross should not become a larger backward loop",
    );
});

test("Open Natural Turn: retains joins from Promenade Chassé to closed-start figures", () => {
  const previous = placeEntry(load("promenade-chasse"), undefined),
    middle = placeEntry(natural, previous);
  const incoming = assessJoin(previous.resolvedEndPose, natural);
  assert.equal(incoming.fits, true, JSON.stringify(incoming.issues));
  assert.ok(incoming.maxFootGap < 1e-8);
  for (const file of ["box-turn-backward", "lf-closed-change"]) {
    const join = assessJoin(middle.resolvedEndPose, load(file));
    assert.equal(join.fits, true, JSON.stringify(join.issues));
    assert.ok(join.maxFootGap < 1e-6, `foot gap ${join.maxFootGap}`);
  }
});

test("Open Natural Turn: all authoring checks run and the closed hold has margin on count 2", () => {
  assert.deepEqual(definition("open-natural-turn").skipChecks ?? [], []);
  const p = poseAtBeat(natural, 2),
    l = bodyPosition(p.lead),
    f = bodyPosition(p.follow),
    offset = rotatePoint({ x: 0.1, y: 0.4 }, p.lead.orientation);
  const error = Math.hypot(f.x - l.x - offset.x, f.y - l.y - offset.y);
  assert.ok(
    error < 0.18,
    `Count-2 hold error ${error} m (authoring limit remains .2 m)`,
  );
  assert.equal(poseAtBeat(natural, 3).follow.bodyOffset, undefined);
});

test("Open Natural Turn: both partners’ footprints clear throughout", () => {
  for (const options of [{}, { footEasing: footEase }])
    for (let beat = 0; beat <= 3; beat += 1 / 256) {
      const p = poseAtBeat(natural, beat, options);
      for (const partner of ["lead", "follow"] as const) {
        const a = p[partner];
        assert.ok(
          footprintGap(
            a.left.position,
            footHeading(a, "left"),
            a.right.position,
            footHeading(a, "right"),
          ) >= 0.003,
          `${partner} footprint clearance at ${beat}`,
        );
      }
    }
});

test("Open Natural Turn: reach, hip lowering and lateral balance pass throughout", () => {
  for (const options of [{}, { footEasing: footEase }])
    for (let beat = 0; beat <= 3; beat += 1 / 256) {
      const p = poseAtBeat(natural, beat, options),
        s = solveSkeleton(p);
      for (const partner of ["lead", "follow"] as const) {
        assert.deepEqual(s[partner].legShortfall, { left: 0, right: 0 });
        assert.ok(s[partner].hipDrop <= 0.16);
        assert.equal(
          assessLateralBalance(p[partner], s[partner]).plausible,
          true,
        );
      }
    }
});

test("Open Natural Turn: the whole figure clears full thigh/shin capsules", () => {
  // Check all pairs, including each dancer’s two thighs, throughout the
  // opening passage and the subsequent turn. Use the renderer’s capsule sizes.
  for (const options of [{}, { footEasing: footEase }])
    for (let beat = 0; beat <= 3; beat += 1 / 256) {
      const s = solveSkeleton(poseAtBeat(natural, beat, options)),
        bones = [];
      for (const partner of ["lead", "follow"] as const)
        for (const side of ["left", "right"] as const) {
          const j = s[partner].joints;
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
      for (let i = 0; i < bones.length; i++)
        for (let k = i + 1; k < bones.length; k++) {
          const a = bones[i],
            b = bones[k];
          if (a.partner === b.partner && a.side === b.side) continue;
          assert.ok(
            segmentDistance(a.a, a.b, b.a, b.b) - a.r - b.r >= 0.005,
            `Leg clearance at ${beat}: ${a.partner} ${a.side} / ${b.partner} ${b.side}`,
          );
        }
    }
});

// The original straight passage turned the pelvis across the inner leg. Pin
// the new mechanism as well as the resulting clearance: gather the hips, keep
// the passing foot along travel, and complete the body turn on the next count.
test("Open Natural Turn: inner leg passes beneath close hips before the main body turn", () => {
  const p = poseAtBeat(natural, 1);
  close(footHeading(p.lead, "right"), 292.5);
  close(p.lead.orientation, 342.5);
  close(footHeading(p.follow, "left"), 292.5);
  // Contact is closest during the passage, before either foot finishes landing.
  // Check both the near-contact channel and that the pelvis rods never overlap.
  let nearest = Infinity;
  for (const options of [{}, { footEasing: footEase }])
    for (let beat = 0; beat <= 1; beat += 1 / 256) {
      const s = solveSkeleton(poseAtBeat(natural, beat, options));
      const l = s.lead.joints,
        f = s.follow.joints;
      const gap =
        segmentDistance(
          l.leftUpperLeg,
          l.rightUpperLeg,
          f.leftUpperLeg,
          f.rightUpperLeg,
        ) - 0.16;
      assert.ok(gap >= 0, `Pelvis overlap at ${beat}`);
      nearest = Math.min(nearest, gap);
    }
  // His inner foot lands further across his body than hers (see the depth
  // test below), so his clear of her right as he turns on count 2; the
  // hips come no closer than about 7.4 cm. Pinned just above that.
  assert.ok(nearest < 0.08, `Closest hip gap ${nearest} m`);
});

test("Open Natural Turn: the inner feet step deeper than the accepted clearance repair, his further across", () => {
  // Where the inner feet come to rest, before they set off for count 3
  // (they land short of it on 1 and their swivel on 2 carries them
  // there); the outer feet before they set off for 2 (onTheCount).
  const waiting = onTheCount(natural);
  const rest = poseAtBeat(waiting, 2),
    outer = poseAtBeat(waiting, 1);
  // Along this promenade's line of travel, deeper means further in floor -x.
  // Accepted first landings were lead -0.179289... and follow +0.173298... .
  const deeper = [
    -0.1792893218813452 - rest.lead.right.position.x,
    0.1732988685696799 - rest.follow.left.position.x,
  ];
  // Hers about 14 cm. His about 26 cm: his count-1 foot lands further
  // across his body, so his heel doesn't sweep over her right as
  // he turns on the ball of that foot on count 2 (owner's choice; partner
  // footprints, test/dance/partnerFeet.test.mts).
  for (const [depth, expected] of [
    [deeper[0], 0.26],
    [deeper[1], 0.14],
  ])
    assert.ok(Math.abs(depth - expected) < 0.02, `${depth} m deeper`);
  // The lead passes about 42 cm beyond his outer foot; the follow passes hers too.
  assert.ok(outer.lead.left.position.x - rest.lead.right.position.x > 0.4);
  assert.ok(outer.follow.right.position.x - rest.follow.left.position.x > 0.07);
});
