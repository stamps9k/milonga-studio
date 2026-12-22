import { test } from "node:test";
import assert from "node:assert/strict";

import { holdForStyle, stancePose } from "../../src/libs/dance/authoring.mts";
import { applyTransform } from "../../src/libs/dance/floor.mts";
import type { PartnerPose } from "../../src/libs/dance/pose.mts";
import { DEFAULT_PROPORTIONS } from "../../src/libs/body/proportions.mts";
import {
  headFrame,
  JOINT_NAMES,
  solvePartnerSkeleton,
  standingHipHeight,
  solveSkeleton,
} from "../../src/libs/body/skeleton.mts";
import type { PartnerSkeleton } from "../../src/libs/body/skeleton.mts";
import type { Point3D } from "../../src/libs/body/vector3.mts";
import { loadFigures } from "../../db/figures/index.mts";
import {
  figureDurationBeats,
  poseAtBeat,
  POINTED_FOOT_DEGREES,
} from "../../src/libs/dance/fold.mts";
import { distance, sub } from "../../src/libs/body/vector3.mts";
import { segmentDistance } from "../../src/libs/body/legContact.mts";

const LEAD = DEFAULT_PROPORTIONS.lead;

function close(actual: number, expected: number, tolerance = 1e-9) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `expected ${expected}, got ${actual}`,
  );
}

/** The bones keep their lengths, whatever the pose. */
function assertBoneLengths(skeleton: PartnerSkeleton) {
  const { joints } = skeleton;
  for (const side of ["left", "right"] as const) {
    close(
      distance(joints[`${side}UpperLeg`], joints[`${side}LowerLeg`]),
      LEAD.thigh,
    );
    close(
      distance(joints[`${side}LowerLeg`], joints[`${side}Foot`]),
      LEAD.shin,
    );
    close(
      distance(joints[`${side}UpperArm`], joints[`${side}LowerArm`]),
      LEAD.upperArm,
    );
    close(
      distance(joints[`${side}LowerArm`], joints[`${side}Hand`]),
      LEAD.forearm,
    );
  }
}

/** A lead standing with his feet at the given floor spots, facing north,
 *  with `weightLeft` of his weight on the left foot. */
function lead(
  left: [number, number],
  right: [number, number],
  weightLeft: number,
  rise = 0,
  orientation = 0,
): PartnerPose {
  return {
    left: { position: { x: left[0], y: left[1] }, weight: weightLeft },
    right: { position: { x: right[0], y: right[1] }, weight: 1 - weightLeft },
    orientation,
    rise,
  };
}

test("solvePartnerSkeleton: standing in closed stance, the legs are straight and the hips at standing height", () => {
  const skeleton = solvePartnerSkeleton(
    lead([-0.1, 0], [0.1, 0], 0.5),
    LEAD,
    "lead",
  );
  assert.deepEqual(Object.keys(skeleton.joints), [...JOINT_NAMES]);
  // The hips are at standing height, within a millimetre (the feet are
  // a touch wider than the hips).
  close(skeleton.joints.hips.z, standingHipHeight(LEAD), 1e-3);
  close(skeleton.hipDrop, 0, 1e-3);
  assert.deepEqual(skeleton.legShortfall, { left: 0, right: 0 });
  // Hips over the middle of the feet; head straight above.
  close(skeleton.joints.hips.x, 0);
  close(skeleton.joints.head.x, 0);
  close(
    skeleton.joints.head.z - skeleton.joints.hips.z,
    LEAD.headHeight - standingHipHeight(LEAD),
  );
  // Feet flat on the floor, the toes pointing north.
  close(skeleton.feet.left.heel.z, 0);
  close(skeleton.joints.leftToes.z, 0);
  assert.ok(skeleton.joints.leftToes.y > skeleton.joints.leftFoot.y);
  assertBoneLengths(skeleton);
});

test("solvePartnerSkeleton: knees bend forwards, the way the body faces", () => {
  // Lowered by a rise of -0.1 (a knee bend), facing east (90).
  const skeleton = solvePartnerSkeleton(
    lead([0, 0.1], [0, -0.1], 0.5, -0.1, 90),
    LEAD,
    "lead",
  );
  for (const side of ["left", "right"] as const) {
    const knee = skeleton.joints[`${side}LowerLeg`];
    const hip = skeleton.joints[`${side}UpperLeg`];
    const ankle = skeleton.joints[`${side}Foot`];
    // Facing east, the knee is east of the line from hip to ankle.
    assert.ok(knee.x > (hip.x + ankle.x) / 2 + 0.01);
  }
  assertBoneLengths(skeleton);
});

test("solvePartnerSkeleton: a rise lifts the body and the heels; the balls of the feet stay down", () => {
  const flat = solvePartnerSkeleton(
    lead([-0.1, 0], [0.1, 0], 0.5),
    LEAD,
    "lead",
  );
  const risen = solvePartnerSkeleton(
    lead([-0.1, 0], [0.1, 0], 0.5, 0.1),
    LEAD,
    "lead",
  );
  close(risen.joints.hips.z - flat.joints.hips.z, 0.1);
  close(risen.joints.head.z - flat.joints.head.z, 0.1);
  close(risen.feet.left.heel.z, 0.1);
  close(risen.joints.leftToes.z, 0);
  close(risen.feet.left.toeTip.z, 0);
});

test("solvePartnerSkeleton: a lowering bends the knees and leaves the feet flat on the floor", () => {
  const flat = solvePartnerSkeleton(
    lead([-0.1, 0], [0.1, 0], 0.5),
    LEAD,
    "lead",
  );
  const lowered = solvePartnerSkeleton(
    lead([-0.1, 0], [0.1, 0], 0.5, -0.08),
    LEAD,
    "lead",
  );
  // The feet are a little apart, so the flat stance's hips already sit
  // a fraction of a millimetre low to reach them.
  close(lowered.joints.hips.z - flat.joints.hips.z, -0.08, 0.001);
  for (const side of ["left", "right"] as const) {
    close(lowered.feet[side].heel.z, 0);
    close(lowered.feet[side].toeTip.z, 0);
    close(lowered.joints[`${side}Foot`].z, flat.joints[`${side}Foot`].z);
  }
  assertBoneLengths(lowered);
});

test("solvePartnerSkeleton: in a long stride the back heel releases and the hips sink a little", () => {
  // All the weight on the left foot, 0.5 ahead of the right (a waltz
  // forward step just completed).
  const skeleton = solvePartnerSkeleton(
    lead([-0.1, 0.5], [0.1, 0], 1),
    LEAD,
    "lead",
  );
  // The back foot rolls onto its ball: heel up, ball down.
  assert.ok(skeleton.feet.right.heel.z > 0.05);
  close(skeleton.joints.rightToes.z, 0);
  // The standing foot stays flat.
  close(skeleton.feet.left.heel.z, 0);
  // The hips sink, but only a few centimetres.
  assert.ok(skeleton.hipDrop > 0 && skeleton.hipDrop < 0.1);
  assert.deepEqual(skeleton.legShortfall, { left: 0, right: 0 });
  // The legs still join hip and ankle with their own lengths.
  assertBoneLengths(skeleton);
});

test("solvePartnerSkeleton: in a long back step the front foot's toes lift at most 15°, and the hips lower instead", () => {
  // All the weight on the right foot, the left 0.6 in front (a back step
  // just completed, the front foot not yet drawn in).
  const skeleton = solvePartnerSkeleton(
    lead([-0.1, 0.6], [0.1, 0], 0),
    LEAD,
    "lead",
  );
  const { heel, toeTip } = skeleton.feet.left;
  const toesUp =
    (Math.atan2(
      toeTip.z - heel.z,
      Math.hypot(toeTip.x - heel.x, toeTip.y - heel.y),
    ) *
      180) /
    Math.PI;
  // Rolled back on its heel, heel on the floor, as far as allowed.
  close(heel.z, 0);
  close(toesUp, 15, 1e-6);
  // The rest of the reach comes from lowering the hips.
  assert.ok(skeleton.hipDrop > 0);
  assert.deepEqual(skeleton.legShortfall, { left: 0, right: 0 });
  assertBoneLengths(skeleton);
});

test("solvePartnerSkeleton: the back heel releases gradually as the weight leaves it, so the hips don't jump", () => {
  // A long stride with the weight moving forward off the back (right)
  // foot. Sampled finely through the weight change, the hips may move
  // only a little between neighbouring samples: no snap as the back
  // foot's weight passes half.
  let previous: number | null = null;
  let biggest = 0;
  for (let back = 0.7; back >= 0.1 - 1e-9; back -= 0.005) {
    const skeleton = solvePartnerSkeleton(
      lead([-0.1, 0.55], [0.1, 0], 1 - back),
      LEAD,
      "lead",
    );
    if (previous !== null)
      biggest = Math.max(biggest, Math.abs(skeleton.joints.hips.z - previous));
    previous = skeleton.joints.hips.z;
  }
  assert.ok(biggest < 0.005, `hips moved ${biggest} m in one step of weight`);
});

test("solvePartnerSkeleton: a free foot out to the side changes from ball to heel gradually, so the hips don't jump", () => {
  // The weight almost all on the left foot and the free right foot well
  // out to the side, moved from a little behind the hips to well in
  // front. Behind, it rolls over its ball; well in front, back on its
  // heel. Crossing between the two must not drop the hips in a step.
  let previous: number | null = null;
  let biggest = 0;
  for (let ahead = -0.1; ahead <= 0.35 + 1e-9; ahead += 0.005) {
    const skeleton = solvePartnerSkeleton(
      lead([0, 0], [0.55, ahead], 0.9),
      LEAD,
      "lead",
    );
    if (previous !== null)
      biggest = Math.max(biggest, Math.abs(skeleton.joints.hips.z - previous));
    previous = skeleton.joints.hips.z;
  }
  assert.ok(biggest < 0.005, `hips moved ${biggest} m in one 5 mm step`);
});

test("solvePartnerSkeleton: a foot no leg can reach is reported, not hidden", () => {
  const skeleton = solvePartnerSkeleton(
    lead([-0.1, 0], [3, 0], 1),
    LEAD,
    "lead",
  );
  assert.ok(skeleton.legShortfall.right > 1);
  close(skeleton.legShortfall.left, 0);
});

test("solveSkeleton: placing a pose on the floor moves the skeleton with it", () => {
  // Closed hold, then the same pose turned a quarter right and moved:
  // every joint turns and moves the same way, so the solver works in
  // floor space with the model's heading convention.
  const pose = stancePose("closed", { lead: "right", follow: "left" });
  const transform = { position: { x: 2, y: 1 }, rotation: 90 };
  const here = solveSkeleton(pose);
  const there = solveSkeleton(applyTransform(transform, pose));
  for (const partner of ["lead", "follow"] as const) {
    for (const joint of JOINT_NAMES) {
      const a = here[partner].joints[joint];
      const b = there[partner].joints[joint];
      // Turning 90° clockwise takes (x, y) to (y, -x).
      close(b.x, a.y + 2, 1e-9);
      close(b.y, -a.x + 1, 1e-9);
      close(b.z, a.z, 1e-9);
    }
  }
});

test("solveSkeleton: in closed hold the partners face each other, in hold", () => {
  const { lead: him, follow: her } = solveSkeleton(
    stancePose("closed", { lead: "right", follow: "left" }),
  );
  // The follow is in front of the lead (north of him), facing him.
  assert.ok(her.joints.hips.y > him.joints.hips.y);
  close(her.facing, 180);
  // His left hand is out to his left at about head height; his right
  // hand is in front of him, towards her back.
  assert.ok(him.joints.leftHand.x < him.joints.leftUpperArm.x - 0.1);
  assert.ok(him.joints.leftHand.z > him.joints.leftUpperArm.z);
  assert.ok(him.joints.rightHand.y > him.joints.chest.y + 0.2);
  // Each partner's joined hand is on the same side of the couple: his
  // left and her right are both west of the couple's middle.
  assert.ok(him.joints.leftHand.x < 0 && her.joints.rightHand.x < 0);
  // The elbows bend down, below the line from shoulder to hand, except
  // her left: her arm lies along the top of his right arm, so her elbow
  // rests above his.
  for (const [skeleton, side] of [
    [him, "left"],
    [him, "right"],
    [her, "right"],
  ] as const) {
    const shoulder = skeleton.joints[`${side}UpperArm`];
    const hand = skeleton.joints[`${side}Hand`];
    const elbow = skeleton.joints[`${side}LowerArm`];
    assert.ok(elbow.z < (shoulder.z + hand.z) / 2);
  }
  assert.ok(her.joints.leftLowerArm.z > him.joints.rightLowerArm.z + 0.03);
  // Her bones are her own (1.70 m), not his.
  const herThigh = sub(her.joints.leftUpperLeg, her.joints.leftLowerLeg);
  close(
    Math.hypot(herThigh.x, herThigh.y, herThigh.z),
    DEFAULT_PROPORTIONS.follow.thigh,
  );
});

/** How far apart two points are. */
const gap = (a: Point3D, b: Point3D) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

for (const stance of [
  "closed",
  "crossed promenade",
  "promenade apart",
] as const) {
  test(`solveSkeleton: in ${stance} the couple keeps hold`, () => {
    const { lead: him, follow: her } = solveSkeleton(
      stancePose(stance, { lead: "right", follow: "left" }),
    );
    // The joined hands meet: each wrist stops 5 cm short of the meeting
    // point, so they're about 10 cm apart, palm to palm.
    assert.ok(gap(him.joints.leftHand, her.joints.rightHand) < 0.12);
    // His right hand is on her back, just behind and below her left
    // shoulder; hers is on his right upper arm.
    assert.ok(gap(him.joints.rightHand, her.joints.leftUpperArm) < 0.2);
    // Her wrist is on his upper arm, at most about 20 cm from his
    // shoulder, nearer it where his shoulder is close to hers.
    assert.ok(gap(her.joints.leftHand, him.joints.rightUpperArm) < 0.25);
    // Her fingertips rest on him, within 6 cm of the line of his upper
    // arm or of his shoulder (collar to shoulder joint): on its surface,
    // not out in the air beside it.
    const onHim = Math.min(
      segmentDistance(
        her.fingertips.left,
        her.fingertips.left,
        him.joints.rightUpperArm,
        him.joints.rightLowerArm,
      ),
      segmentDistance(
        her.fingertips.left,
        her.fingertips.left,
        him.joints.rightShoulder,
        him.joints.rightUpperArm,
      ),
    );
    assert.ok(onHim < 0.06, `her fingertips ${onHim} m off his arm`);
    // The joined hands are out beyond the line between his left shoulder
    // and her right one, away from the middle of the couple (to his left
    // in closed hold, ahead in the open side of the V in promenade).
    const between = {
      x: (him.joints.leftUpperArm.x + her.joints.rightUpperArm.x) / 2,
      y: (him.joints.leftUpperArm.y + her.joints.rightUpperArm.y) / 2,
    };
    const middle = {
      x: (him.joints.hips.x + her.joints.hips.x) / 2,
      y: (him.joints.hips.y + her.joints.hips.y) / 2,
    };
    const outward =
      (him.joints.leftHand.x - between.x) * (between.x - middle.x) +
      (him.joints.leftHand.y - between.y) * (between.y - middle.y);
    assert.ok(outward > 0);
  });
}

test("solveSkeleton: in closed hold his right hand lies across her back; the joined hands point up", () => {
  const { lead: him, follow: her } = solveSkeleton(
    stancePose("closed", { lead: "right", follow: "left" }),
  );
  /** Unit direction from wrist to fingertip, and its length. */
  const pointing = (skeleton: PartnerSkeleton, side: "left" | "right") => {
    const along = sub(
      skeleton.fingertips[side],
      skeleton.joints[`${side}Hand`],
    );
    const length = Math.hypot(along.x, along.y, along.z);
    return {
      x: along.x / length,
      y: along.y / length,
      z: along.z / length,
      length,
    };
  };
  for (const [skeleton, body] of [
    [him, DEFAULT_PROPORTIONS.lead],
    [her, DEFAULT_PROPORTIONS.follow],
  ] as const) {
    for (const side of ["left", "right"] as const) {
      close(pointing(skeleton, side).length, body.hand, 1e-9);
    }
  }
  // She faces south, so her right (towards her spine from her left
  // shoulder blade) is west: his fingers point west and a little down,
  // not north out past her back the way his forearm points.
  const hisRight = pointing(him, "right");
  assert.ok(hisRight.x < -0.9, `fingers ${JSON.stringify(hisRight)}`);
  assert.ok(hisRight.z < 0 && hisRight.z > -0.5);
  assert.ok(Math.abs(hisRight.y) < 0.1);
  // The joined hands point upwards, crossed: each leans 20° from
  // upright, his out to the west (away from the couple) and hers in.
  const hisJoined = pointing(him, "left");
  const herJoined = pointing(her, "right");
  for (const hand of [hisJoined, herJoined]) {
    close(hand.z, Math.cos((20 * Math.PI) / 180), 1e-6);
  }
  assert.ok(hisJoined.x < -0.3 && herJoined.x > 0.3);
  // They clasp palm to palm: his palm faces north towards her hand, hers
  // south towards his, and both close their fingers round the other.
  assert.ok(him.palms.left.y > 0.9 && her.palms.right.y < -0.9);
  assert.equal(him.grips.left, 0.6);
  assert.equal(her.grips.right, 0.6);
  // His right palm is on her back (facing south, the way she faces);
  // her left palm is down on his arm. Both hands stay nearly open.
  assert.ok(him.palms.right.y < -0.9);
  assert.ok(her.palms.left.z < -0.8);
  assert.equal(him.grips.right, 0.15);
  assert.equal(her.grips.left, 0.15);
  // Every palm is a unit vector at right angles to the way its hand
  // points.
  for (const skeleton of [him, her]) {
    for (const side of ["left", "right"] as const) {
      const palm = skeleton.palms[side];
      const hand = pointing(skeleton, side);
      close(Math.hypot(palm.x, palm.y, palm.z), 1, 1e-9);
      close(palm.x * hand.x + palm.y * hand.y + palm.z * hand.z, 0, 1e-9);
    }
  }
  // Her left hand lies along his upper arm, fingers towards his
  // shoulder: from her wrist the fingers go up and back (south), and
  // the fingertips stay outside his shoulder, not in on his neck.
  const herLeft = pointing(her, "left");
  assert.ok(herLeft.z > 0 && herLeft.y < 0, `${JSON.stringify(herLeft)}`);
  assert.ok(her.fingertips.left.x > him.joints.rightUpperArm.x - 0.02);
  // His fingertips end near her spine (the line through her neck and
  // hips), not out beyond her right side.
  const spineX = her.joints.neck.x;
  assert.ok(Math.abs(him.fingertips.right.x - spineX) < 0.05);
});

test("solveSkeleton: the hold changes smoothly from closed to promenade and back", () => {
  // The Whisk goes from closed hold into crossed promenade.
  const whisk = loadFigures().find((figure) => figure.name === "Whisk");
  assert.ok(whisk);
  const figure = {
    ...whisk,
    id: "whisk",
    steps: whisk.steps.map((step, index) => ({ ...step, id: String(index) })),
  };
  let previous = solveSkeleton(poseAtBeat(figure, 0));
  for (let beat = 1 / 64; beat <= figureDurationBeats(figure); beat += 1 / 64) {
    const now = solveSkeleton(poseAtBeat(figure, beat));
    for (const partner of ["lead", "follow"] as const) {
      for (const joint of [
        "leftHand",
        "rightHand",
        "leftLowerArm",
        "rightLowerArm",
      ] as const) {
        assert.ok(
          gap(previous[partner].joints[joint], now[partner].joints[joint]) <
            0.03,
          `${partner} ${joint} jumps at beat ${beat}`,
        );
      }
      for (const side of ["left", "right"] as const) {
        assert.ok(
          gap(
            previous[partner].fingertips[side],
            now[partner].fingertips[side],
          ) < 0.03,
          `${partner} ${side} fingertip jumps at beat ${beat}`,
        );
        assert.ok(
          gap(previous[partner].palms[side], now[partner].palms[side]) < 0.1,
          `${partner} ${side} palm turns suddenly at beat ${beat}`,
        );
      }
    }
    assert.ok(
      gap(now.lead.joints.leftHand, now.follow.joints.rightHand) < 0.12,
    );
    previous = now;
  }
});

test("solveSkeleton: partners out of reach let go, back to the solo hold shape", () => {
  const pose = stancePose("closed", { lead: "right", follow: "left" });
  // Move the follow 3 m away.
  for (const foot of ["left", "right"] as const) {
    pose.follow[foot].position = {
      x: pose.follow[foot].position.x,
      y: pose.follow[foot].position.y + 3,
    };
  }
  const together = solveSkeleton(pose);
  const alone = solvePartnerSkeleton(pose.lead, LEAD, "lead");
  for (const joint of ["leftHand", "rightHand"] as const) {
    assert.ok(gap(together.lead.joints[joint], alone.joints[joint]) < 1e-9);
  }
  // The hands point straight on from the forearms again, palms in and
  // open, as when alone.
  for (const side of ["left", "right"] as const) {
    assert.ok(gap(together.lead.palms[side], alone.palms[side]) < 1e-9);
    assert.equal(together.lead.grips[side], 0);
    assert.equal(alone.grips[side], 0);
    assert.ok(
      gap(together.lead.fingertips[side], alone.fingertips[side]) < 1e-9,
    );
  }
});

test("solvePartnerSkeleton: a pointed foot lies along its direction, and its knee bends that way", () => {
  // The lead stands on his left with his right foot pointing 45° right
  // of his facing (0).
  const pose = lead([-0.1, 0], [0.1, 0.1], 1);
  pose.right.direction = 45;
  const skeleton = solvePartnerSkeleton(pose, LEAD, "lead");
  const { heel, toeTip } = skeleton.feet.right;
  const along = sub(toeTip, heel);
  close(Math.atan2(along.x, along.y) * (180 / Math.PI), 45, 1e-6);
  // The left foot still points the way he faces.
  const left = sub(skeleton.feet.left.toeTip, skeleton.feet.left.heel);
  close(left.x, 0, 1e-9);
  // The knee is ahead of the line from hip to ankle along the foot's
  // direction, not straight ahead.
  const knee = skeleton.joints.rightLowerLeg;
  const ankle = skeleton.joints.rightFoot;
  const hip = skeleton.joints.rightUpperLeg;
  const mid = { x: (hip.x + ankle.x) / 2, y: (hip.y + ankle.y) / 2 };
  const out = { x: knee.x - mid.x, y: knee.y - mid.y };
  if (Math.hypot(out.x, out.y) > 1e-6) {
    close(Math.atan2(out.x, out.y) * (180 / Math.PI), 45, 1);
  }
});

test("solvePartnerSkeleton: a landing foot's pitch tips it toes up (heel lead) or heel up (toe lead)", () => {
  for (const [pitch, up] of [
    [20, "toeTip"],
    [-20, "heel"],
  ] as const) {
    // Weight shared, feet level, so the leg reaches without peeling
    // further and only the pitch tips the foot.
    const pose = lead([-0.1, 0], [0.1, 0], 0.5);
    pose.right.pitch = pitch;
    const { heel, toeTip } = solvePartnerSkeleton(pose, LEAD, "lead").feet
      .right;
    const raised = up === "toeTip" ? toeTip : heel;
    const down = up === "toeTip" ? heel : toeTip;
    assert.ok(raised.z > down.z + 0.05, `${up} up for pitch ${pitch}`);
    // Tipped by 20°: the raised end is the foot's length times sin 20°
    // above the other, within the ball's offset.
    close(raised.z - down.z, Math.sin((20 * Math.PI) / 180) * 0.26, 0.04);
  }
});

test("solveSkeleton: his upper body turns right as she passes level with his right side", () => {
  // In the Open Natural Turn she turns out of promenade past his right
  // side on count 2; her left shoulder blade, where his right hand
  // rests, is then behind his right shoulder unless his upper body
  // turns towards her.
  const found = loadFigures().find(
    (figure) => figure.name === "Open Natural Turn",
  );
  assert.ok(found);
  const figure = {
    ...found,
    id: "ont",
    steps: found.steps.map((step, index) => ({ ...step, id: String(index) })),
  };
  const turnOf = (beat: number) => {
    const { lead } = solveSkeleton(poseAtBeat(figure, beat));
    return ((lead.chestFacing - lead.facing + 540) % 360) - 180;
  };
  // At the start, in promenade with her in front of his frame: no turn.
  close(turnOf(0), 0);
  // At count 2: a turn to the right (clockwise), within the limit.
  const turned = turnOf(1);
  assert.ok(turned > 10 && turned <= 45, `turned ${turned}`);
  const { lead, follow } = solveSkeleton(poseAtBeat(figure, 1));
  // The shoulder line turns with it.
  const across = sub(lead.joints.rightUpperArm, lead.joints.leftUpperArm);
  close(
    (Math.atan2(-across.y, across.x) * 180) / Math.PI,
    ((lead.chestFacing + 540) % 360) - 180,
    1e-6,
  );
  // Her blade is no longer behind his right shoulder.
  const forward = {
    x: Math.sin((lead.chestFacing * Math.PI) / 180),
    y: Math.cos((lead.chestFacing * Math.PI) / 180),
  };
  const toHand = sub(lead.joints.rightHand, lead.joints.rightUpperArm);
  assert.ok(toHand.x * forward.x + toHand.y * forward.y > -0.05);
  // The follow's upper body keeps her facing.
  close(follow.chestFacing, follow.facing);
});

test("solveSkeleton: in closed hold his upper body faces the way he does", () => {
  const couple = solveSkeleton(
    stancePose("closed", { lead: "right", follow: "left" }),
  );
  close(couple.lead.chestFacing, couple.lead.facing);
  close(couple.follow.chestFacing, couple.follow.facing);
});

test("solveSkeleton: her left hand slides back down his arm smoothly as her shoulder moves clear of it", () => {
  // Tango promenade, with the follow moved 2 mm at a time forward and to
  // the left of the lead's facing, 25 cm in all. Her left shoulder starts
  // too near her hand's usual place on his right upper arm, so the hand
  // rests further up towards his shoulder, and moves clear of it on the
  // way: the hand must come back down a little at a time, not snap back
  // once the usual place is far enough away.
  const hold = holdForStyle("tango");
  const step = 0.002;
  let previous: Point3D | undefined;
  for (let moved = 0; moved <= 0.25 + 1e-9; moved += step) {
    const pose = stancePose(
      "tango promenade",
      { lead: "right", follow: "left" },
      "tango",
    );
    for (const foot of ["left", "right"] as const) {
      const { x, y } = pose.follow[foot].position;
      pose.follow[foot].position = {
        x: x - moved * Math.SQRT1_2,
        y: y + moved * Math.SQRT1_2,
      };
    }
    const { follow } = solveSkeleton(pose, DEFAULT_PROPORTIONS, hold);
    const hand = sub(follow.joints.leftHand, follow.joints.chest);
    if (previous)
      assert.ok(
        distance(hand, previous) < 0.01,
        `her left hand moves ${distance(hand, previous).toFixed(3)} m after ${moved.toFixed(3)} m`,
      );
    previous = hand;
  }
});

test("solvePartnerSkeleton: a chest turn turns the chest, shoulders and arms from the hips", () => {
  const square = lead([-0.1, 0], [0.1, 0], 0.5);
  const turned = { ...square, chestTurn: 90 };
  const before = solvePartnerSkeleton(square, LEAD, "lead");
  const after = solvePartnerSkeleton(turned, LEAD, "lead");
  close(after.facing, 0);
  close(after.hipFacing, before.hipFacing);
  close(after.chestFacing, 90);
  // The hips and legs stay where they were.
  for (const joint of ["hips", "leftUpperLeg", "rightLowerLeg"] as const)
    assert.ok(gap(after.joints[joint], before.joints[joint]) < 1e-9);
  // The shoulder line now runs front to back: the right shoulder, out to
  // the side when square, is behind the chest after a quarter turn right.
  const across = sub(after.joints.rightUpperArm, after.joints.leftUpperArm);
  assert.ok(Math.abs(across.x) < 1e-6 && across.y < -0.2);
  assertBoneLengths(after);
});

test("solvePartnerSkeleton: a lean back tips the upper body about the hip joint, and a sway bends it at the waist and ribs", () => {
  const upright = lead([-0.1, 0], [0.1, 0], 0.5);
  const before = solvePartnerSkeleton(upright, LEAD, "lead");
  const back = solvePartnerSkeleton(
    { ...upright, lean: { forward: -15, right: 0 } },
    LEAD,
    "lead",
  );
  // The hips, legs and feet stay where they were, and so do the facings.
  for (const joint of [
    "hips",
    "leftUpperLeg",
    "leftLowerLeg",
    "rightFoot",
  ] as const)
    assert.ok(gap(back.joints[joint], before.joints[joint]) < 1e-9);
  close(back.chestFacing, before.chestFacing);
  assert.deepEqual(back.lean, { forward: -15, right: 0 });
  // Facing +y, leaning back 15° swings the head round the hips: from
  // straight above them to 15° behind (-y), keeping its distance.
  const above = (s: PartnerSkeleton) => sub(s.joints.head, s.joints.hips);
  const height = above(before).z;
  close(above(before).y, 0);
  close(above(back).y, -height * Math.sin((15 * Math.PI) / 180), 1e-9);
  close(above(back).z, height * Math.cos((15 * Math.PI) / 180), 1e-9);
  close(above(back).x, 0);
  // Swaying right 10° bends the upper body to +x, half at the waist (the
  // spine joint) and half through the ribs (the chest joint): the hips,
  // legs and the spine joint stay put, the chest tips 5° from the waist
  // and above it the neck line is 10° from upright.
  const right = solvePartnerSkeleton(
    { ...upright, lean: { forward: 0, right: 10 } },
    LEAD,
    "lead",
  );
  for (const joint of ["hips", "spine", "leftUpperLeg", "rightFoot"] as const)
    assert.ok(gap(right.joints[joint], before.joints[joint]) < 1e-9);
  const tilt = (from: Point3D, to: Point3D) =>
    (Math.atan2(to.x - from.x, to.z - from.z) * 180) / Math.PI;
  close(tilt(right.joints.spine, right.joints.chest), 5, 1e-9);
  close(tilt(right.joints.chest, right.joints.neck), 10, 1e-9);
  close(right.joints.head.y - right.joints.hips.y, 0);
  assert.ok(right.joints.head.x > 0);
  // Less of the head's sideways travel than a tip about the hips would
  // give: the bend starts higher up.
  assert.ok(
    right.joints.head.x - right.joints.hips.x <
      height * Math.sin((10 * Math.PI) / 180),
  );
  assertBoneLengths(back);
  assertBoneLengths(right);
});

test("solveSkeleton: in hold, a lean back keeps the joined hands and her hand on his arm together", () => {
  const pose = stancePose("closed", { lead: "right", follow: "left" });
  const leaning = {
    ...pose,
    follow: { ...pose.follow, lean: { forward: -12, right: 0 } },
  };
  const upright = solveSkeleton(pose);
  const couple = solveSkeleton(leaning);
  // Her head goes back, away from him; his doesn't move.
  const back = sub(couple.follow.joints.head, upright.follow.joints.head);
  assert.ok(back.y > 0.1, `her head moved ${back.y} m`);
  assert.ok(gap(couple.lead.joints.hips, upright.lead.joints.hips) < 1e-9);
  // The joined hands still meet, as upright (connectHold reaches them
  // from wherever the shoulders are).
  const joined = (c: ReturnType<typeof solveSkeleton>) =>
    gap(c.lead.joints.leftHand, c.follow.joints.rightHand);
  close(joined(couple), joined(upright), 0.01);
});

test("headFrame: the head looks the way the chest faces, then turns about the neck and tips", () => {
  const upright = lead([-0.1, 0], [0.1, 0], 0.5);
  const frame = (head?: { turn: number; tilt: number }) =>
    headFrame(solvePartnerSkeleton({ ...upright, head }, LEAD, "lead"));
  // Facing +y, upright: up is +z and the face looks along +y.
  const neutral = frame();
  close(neutral.up.z, 1);
  close(neutral.forward.y, 1);
  // Turned 45° to the left, it looks half way to -x.
  const left = frame({ turn: -45, tilt: 0 });
  close(left.forward.x, -Math.SQRT1_2);
  close(left.forward.y, Math.SQRT1_2);
  close(left.up.z, 1);
  // Tipped back 20°, the crown goes back (-y) and the face looks up.
  const back = frame({ turn: 0, tilt: -20 });
  const r = (20 * Math.PI) / 180;
  close(back.up.y, -Math.sin(r));
  close(back.up.z, Math.cos(r));
  close(back.forward.z, Math.sin(r));
  // The joints don't move: only the head's direction does.
  const plain = solvePartnerSkeleton(upright, LEAD, "lead");
  const turned = solvePartnerSkeleton(
    { ...upright, head: { turn: -45, tilt: -20 } },
    LEAD,
    "lead",
  );
  for (const name of JOINT_NAMES)
    assert.ok(gap(turned.joints[name], plain.joints[name]) < 1e-12);
});

test("solvePartnerSkeleton: a pointed foot keeps its toe tip on the floor with the heel well up", () => {
  const pose = lead([-0.1, 0], [0.25, 0], 1);
  const pointed: PartnerPose = {
    ...pose,
    right: { ...pose.right, point: POINTED_FOOT_DEGREES },
  };
  const flat = solvePartnerSkeleton(pose, LEAD, "lead");
  const skeleton = solvePartnerSkeleton(pointed, LEAD, "lead");
  // Rolled forward about the toe tip: the tip stays where a flat foot's
  // would be (half a foot ahead of the foot's middle), on the floor; the
  // heel rises by the foot's length times the sine.
  close(skeleton.feet.right.toeTip.x, 0.25, 1e-9);
  close(skeleton.feet.right.toeTip.y, LEAD.footLength / 2, 1e-9);
  close(skeleton.feet.right.toeTip.z, 0, 1e-9);
  close(
    skeleton.feet.right.heel.z,
    LEAD.footLength * Math.sin((POINTED_FOOT_DEGREES * Math.PI) / 180),
    1e-9,
  );
  assert.ok(skeleton.joints.rightToes.z > 0.01, "the ball lifts too");
  assertBoneLengths(skeleton);
  // The other foot, standing, is untouched.
  close(skeleton.feet.left.heel.z, flat.feet.left.heel.z, 1e-9);
});
