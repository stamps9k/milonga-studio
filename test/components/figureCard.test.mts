import { test } from "node:test";
import assert from "node:assert/strict";

import {
  feetText,
  positionName,
  styleName,
  turnText,
} from "../../src/components/figureCard.mts";
import { loadFigures } from "../../db/figures/index.mts";
import type { Figure } from "../../src/libs/dance/step.mts";

test("turnText: counts turns in fractions, as dancers do", () => {
  assert.equal(turnText(0), "No turn");
  assert.equal(turnText(270), "3/4 to the right");
  assert.equal(turnText(-225), "5/8 to the left");
  assert.equal(turnText(-45), "1/8 to the left");
  assert.equal(turnText(123.75), "11/32 to the right");
  assert.equal(turnText(360), "1 turn to the right");
  assert.equal(turnText(-720), "2 turns to the left");
  assert.equal(turnText(405), "1 1/8 to the right");
});

test("turnText: an amount that isn't a whole number of 32nds is in degrees", () => {
  assert.equal(turnText(50), "50° to the right");
  assert.equal(turnText(-12.34), "12.3° to the left");
});

test("styleName and positionName: dancers' wording", () => {
  assert.equal(styleName("tango"), "Ballroom tango");
  assert.equal(styleName("argentine tango"), "Argentine tango");
  assert.equal(styleName("blues"), "blues");
  assert.equal(positionName("tango promenade"), "Tango promenade");
});

const catalogue = new Map(loadFigures().map((figure) => [figure.name, figure]));
function figure(name: string): Figure {
  const authored = catalogue.get(name);
  assert.ok(authored, name);
  return {
    ...authored,
    id: name,
    steps: authored.steps.map((step, index) => ({ ...step, id: `${index}` })),
  };
}

test("feetText: each partner's first foot and the foot they end on", () => {
  const box = figure("Box Turn (forward half)");
  assert.equal(feetText(box, "lead"), "starts RF, ends on RF");
  assert.equal(feetText(box, "follow"), "starts LF, ends on LF");
});

test("feetText: even weight and no steps", () => {
  const box = figure("Box Turn (forward half)");
  const even = {
    ...box,
    endPose: {
      ...box.endPose,
      lead: {
        ...box.endPose.lead,
        left: { ...box.endPose.lead.left, weight: 0.5 },
        right: { ...box.endPose.lead.right, weight: 0.5 },
      },
    },
  };
  assert.equal(
    feetText(even, "lead"),
    "starts RF, ends with weight on both feet",
  );
  const still = {
    ...box,
    steps: box.steps.filter((s) => s.partner === "lead"),
  };
  assert.equal(feetText(still, "follow"), "doesn't move");
});
