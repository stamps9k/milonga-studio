import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CROSS_ACROSS,
  CROSS_BEHIND,
  stancePose,
} from "../../src/libs/dance/authoring/stances.mts";
import {
  defineFigure,
  parseFigureDefinition,
} from "../../src/libs/dance/authoring.mts";
import {
  FOOTPRINT_LENGTH,
  FOOTPRINT_WIDTH,
} from "../../src/libs/dance/fold/passing.mts";

const near = (a: number, b: number) => Math.abs(a - b) < 1e-12;

test("wing finish: the follow stands outside partner, her left foot just outside his left and 15 cm ahead of his toes", () => {
  const wing = stancePose("wing finish", { lead: "right", follow: "left" });
  const closed = stancePose("closed", { lead: "right", follow: "left" });

  // The lead is as in closed position, his left closed beside his right.
  assert.deepEqual(wing.lead.left.position, closed.lead.left.position);
  assert.deepEqual(wing.lead.right.position, closed.lead.right.position);
  assert.equal(wing.lead.orientation, 0);
  assert.equal(wing.follow.orientation, 180);

  // Her left foot is beside his left on his outside (negative x), 3 cm
  // between the footprints' edges, and its middle 15 cm ahead of his toes.
  const his = wing.lead.left.position;
  const hers = wing.follow.left.position;
  assert.ok(near(his.x - hers.x - FOOTPRINT_WIDTH, 0.03));
  assert.ok(near(hers.y - his.y - FOOTPRINT_LENGTH / 2, 0.15));
});

test("wing finish: the follow's right foot is crossed behind her left, as in a whisk", () => {
  const wing = stancePose("wing finish", { lead: "right", follow: "left" });
  const { left, right } = wing.follow;
  // Facing 180, her left is +x and behind her is +y.
  assert.ok(near(right.position.x - left.position.x, CROSS_ACROSS));
  assert.ok(near(right.position.y - left.position.y, CROSS_BEHIND));
});

// A figure from the wing finish whose one row moves her free right foot
// back without weight, so the couple stays as the stance has them.
function holdingStill(hold?: "outside partner, left") {
  return defineFigure(
    parseFigureDefinition(
      {
        name: "Holding the wing finish",
        style: "waltz",
        time: "3/4",
        start: "wing finish",
        steps: [
          {
            beat: 1,
            ...(hold ? { hold } : {}),
            follow: { foot: "R", go: { forward: -0.05 }, weight: false },
          },
        ],
      },
      "test",
    ),
  );
}

test("wing finish: the hold check accepts it as the outside-partner hold, and only when a row names that hold", () => {
  assert.doesNotThrow(() => holdingStill("outside partner, left"));
  assert.throws(() => holdingStill(), /aren't in hold/);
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
