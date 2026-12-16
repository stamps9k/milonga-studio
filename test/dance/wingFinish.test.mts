import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CROSS_ACROSS,
  CROSS_BEHIND,
  HOLD_OFFSET,
  PARTNER_DISTANCE,
  WING_FINISH_LEFT_SHIFT,
  stancePose,
} from "../../src/libs/dance/authoring/stances.mts";
import {
  defineFigure,
  parseFigureDefinition,
} from "../../src/libs/dance/authoring.mts";

// The hold check keeps the follow within this distance of where closed
// hold puts her (checks.mts); the wing finish must stay inside it.
const HOLD_TOLERANCE = 0.2;

const near = (a: number, b: number) => Math.abs(a - b) < 1e-12;

test("wing finish: the follow stands to the lead's left of closed hold, within the hold", () => {
  const wing = stancePose("wing finish", { lead: "right", follow: "left" });
  const closed = stancePose("closed", { lead: "right", follow: "left" });

  // The lead is as in closed position, his left closed beside his right.
  assert.deepEqual(wing.lead.left.position, closed.lead.left.position);
  assert.deepEqual(wing.lead.right.position, closed.lead.right.position);
  assert.equal(wing.lead.orientation, 0);
  assert.equal(wing.follow.orientation, 180);

  // Her standing left foot is moved to his left (negative x) by the shift,
  // the same distance in front.
  assert.ok(
    near(
      closed.follow.left.position.x - wing.follow.left.position.x,
      WING_FINISH_LEFT_SHIFT,
    ),
  );
  assert.equal(wing.follow.left.position.y, PARTNER_DISTANCE);

  // Measured as the hold check does, from his standing right foot to her
  // standing left foot against the closed-hold spot.
  const spot = { x: HOLD_OFFSET, y: PARTNER_DISTANCE };
  const rel = {
    x: wing.follow.left.position.x - wing.lead.right.position.x,
    y: wing.follow.left.position.y - wing.lead.right.position.y,
  };
  const off = Math.hypot(rel.x - spot.x, rel.y - spot.y);
  assert.ok(off <= HOLD_TOLERANCE, `${off.toFixed(3)} m from the closed spot`);
});

test("wing finish: the follow's right foot is crossed behind her left, as in a whisk", () => {
  const wing = stancePose("wing finish", { lead: "right", follow: "left" });
  const { left, right } = wing.follow;
  // Facing 180, her left is +x and behind her is +y.
  assert.ok(near(right.position.x - left.position.x, CROSS_ACROSS));
  assert.ok(near(right.position.y - left.position.y, CROSS_BEHIND));
});

// A figure starting in the wing finish starts with her feet crossed, so
// the crossed-feet check lets her right foot leave behind her left but not
// come out in front of it. Partner spacing and hold are skipped: only the
// crossed-feet rule is under test.
function fromWingFinish(forward: number) {
  return defineFigure(
    parseFigureDefinition(
      {
        name: "From wing finish",
        style: "waltz",
        time: "3/4",
        start: "wing finish",
        skipChecks: ["partner spacing", "hold"],
        steps: [{ beat: 1, follow: { foot: "R", go: { forward } } }],
      },
      "test",
    ),
  );
}

test("wing finish: a figure may start with her feet crossed and step the right foot back", () => {
  assert.doesNotThrow(() => fromWingFinish(-0.3));
});

test("wing finish: her right foot may not come out in front while the feet are crossed", () => {
  assert.throws(() => fromWingFinish(0.4), /come out in front/);
});
