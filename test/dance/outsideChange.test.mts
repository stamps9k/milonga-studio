import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  defineFigure,
  parseFigureDefinition,
} from "../../src/libs/dance/authoring.mts";
import { poseAtBeat } from "../../src/libs/dance/fold.mts";
import { rotatePoint } from "../../src/libs/dance/heading.mts";
import type { Figure } from "../../src/libs/dance/step.mts";
import { placeEntry } from "../../src/libs/dance/chain.mts";
import { assessJoin } from "../../src/libs/dance/join.mts";
import { onTheCount } from "../support/dance.mts";

function load(file: string): Figure {
  const authored = defineFigure(
    parseFigureDefinition(
      JSON.parse(
        readFileSync(
          new URL(`../../db/figures/${file}.json`, import.meta.url),
          "utf8",
        ),
      ),
      file,
    ),
  );
  return {
    ...authored,
    id: file,
    steps: authored.steps.map((step, index) => ({
      ...step,
      id: String(index),
    })),
  };
}
const openNatural = load("open-natural-turn");
const outsideChange = load("outside-change-promenade");
const weave = load("weave-from-promenade");

test("Outside Change ending in PP joins Open Natural Turn to Weave from Promenade Position exactly", () => {
  const first = placeEntry(openNatural, undefined);
  const into = assessJoin(first.resolvedEndPose, outsideChange);
  assert.equal(into.fits, true);
  assert.ok(into.maxFootGap < 1e-6, `foot gap ${into.maxFootGap}`);
  const second = placeEntry(outsideChange, first);
  const out = assessJoin(second.resolvedEndPose, weave);
  assert.equal(out.fits, true);
  assert.ok(out.maxFootGap < 1e-6, `foot gap ${out.maxFootGap}`);
});

test("Outside Change ending in PP: back, back just past, then into a promenade travelling 1/32 right of his starting facing", () => {
  const start = outsideChange.startPose;
  // In the lead's starting frame: x to his right, y forward.
  const inStart = (p: { x: number; y: number }) =>
    rotatePoint(
      {
        x: p.x - start.lead.left.position.x,
        y: p.y - start.lead.left.position.y,
      },
      -start.lead.orientation,
    );
  // Count 1: his LF straight back, her RF forward.
  const one = poseAtBeat(onTheCount(outsideChange), 1);
  const back = inStart(one.lead.left.position);
  assert.ok(Math.abs(back.x) < 0.02 && back.y < -0.45, "LF straight back");
  assert.equal(one.lead.left.weight, 1);
  // Count 2: his RF goes back just past the LF; she turns into
  // promenade, ending on his right.
  const two = poseAtBeat(onTheCount(outsideChange), 2);
  assert.equal(two.lead.right.weight, 1);
  const past = inStart(two.lead.right.position).y - back.y;
  assert.ok(past < 0 && past > -0.2, `RF ${past} just past the LF`);
  assert.equal(two.follow.left.weight, 1);
  const side = rotatePoint(
    {
      x: two.follow.left.position.x - two.lead.right.position.x,
      y: two.follow.left.position.y - two.lead.right.position.y,
    },
    -two.lead.orientation,
  );
  assert.ok(side.x > 0.3, "She is on his right");
  // Count 3: his body ends 5/32 right of his starting facing, so the
  // promenade (45° left of his facing) travels 1/32 right of it.
  const end = outsideChange.endPose;
  const turn = (a: number, b: number) => ((((a - b) % 360) + 540) % 360) - 180;
  const turned = turn(end.lead.orientation, start.lead.orientation);
  assert.ok(Math.abs(turned - 56.25) < 1e-6, `turned ${turned}`);
  assert.ok(Math.abs(turned - 45 - 11.25) < 1e-6, "travels 1/32 right");
  assert.equal(end.lead.left.weight, 1);
  assert.equal(end.follow.right.weight, 1);
});
