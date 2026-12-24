import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type BetterSqlite3 from "better-sqlite3";

import { openTestDatabase } from "../support/database.mts";
import { loadFigures } from "../../db/figures/index.mts";
import { placeEntry } from "../../src/libs/dance/chain.mts";
import type { Point2D, Pose } from "../../src/libs/dance/pose.mts";
import type { SequenceEntry } from "../../src/libs/dance/sequence.mts";
import type { Figure } from "../../src/libs/dance/step.mts";

// Tango Routine 1 is a circuit: it ends where it starts (the owner's
// class). Each figure is placed where the one before it ends, so the
// circuit closes only while all their step sizes agree, and resizing one
// figure moves every figure after it. These tests hold the owner's
// landmarks along the way. If one fails after a figure was changed on
// purpose, resize the other figures to match (Five Step and Closed
// Promenade are each danced more than once) or ask the owner.
//
// Positions are the middle of the couple's four feet, in metres: x to the
// right and y up the floor from the lead's starting spot, which he starts
// facing up. Tolerances are provisional.

let cleanup: () => void;
let db: BetterSqlite3.Database;
let placed: SequenceEntry[];

before(async () => {
  ({ db, cleanup } = await openTestDatabase({ seed: true }));
  const names = db
    .prepare(
      `SELECT f.name FROM dances d
        JOIN sequence_entries se ON se.sequence_id = d.sequence_id
        JOIN figures f ON f.id = se.figure_id
        WHERE d.name = 'Tango Routine 1' ORDER BY se.entry_index`,
    )
    .all() as { name: string }[];
  const figures = loadFigures();
  placed = [];
  for (const { name } of names) {
    const authored = figures.find((figure) => figure.name === name);
    assert.ok(authored, name);
    const figure: Figure = {
      ...authored,
      id: name,
      steps: authored.steps.map((step, index) => ({
        ...step,
        id: String(index),
      })),
    };
    placed.push(placeEntry(figure, placed.at(-1)));
  }
});

after(() => cleanup());

function middle(pose: Pose): Point2D {
  const feet = [
    pose.lead.left,
    pose.lead.right,
    pose.follow.left,
    pose.follow.right,
  ];
  return {
    x: feet.reduce((sum, foot) => sum + foot.position.x, 0) / feet.length,
    y: feet.reduce((sum, foot) => sum + foot.position.y, 0) / feet.length,
  };
}

/** The first time the routine dances the named figure. */
function first(name: string): SequenceEntry {
  const entry = placed.find(({ figure }) => figure.name === name);
  assert.ok(entry, `${name} isn't in Tango Routine 1`);
  return entry;
}

test("Tango Routine 1: ends where it starts", () => {
  const start = placed[0].resolvedStartPose;
  const end = placed.at(-1)!.resolvedEndPose;
  const a = middle(start);
  const b = middle(end);
  const gap = Math.hypot(b.x - a.x, b.y - a.y);
  assert.ok(gap <= 0.02, `ends ${gap.toFixed(3)} m from the start`);
  const turned = Math.abs(
    ((end.lead.orientation - start.lead.orientation + 540) % 360) - 180,
  );
  assert.ok(turned <= 5, `ends turned ${turned.toFixed(1)}° from the start`);
});

test("Tango Routine 1: the Back Corté comes back down to the starting line", () => {
  const { y } = middle(first("Back Corté").resolvedEndPose);
  assert.ok(y >= 0.09 && y <= 0.21, `ends ${y.toFixed(3)} m up the floor`);
});

test("Tango Routine 1: the Open Reverse Turn travels sideways", () => {
  const turn = first("Open Reverse Turn, Lady Outside");
  const from = middle(turn.resolvedStartPose);
  const to = middle(turn.resolvedEndPose);
  assert.ok(to.x - from.x <= -1.2, `${(from.x - to.x).toFixed(3)} m left`);
  assert.ok(
    Math.abs(to.y - from.y) <= 0.06,
    `${(to.y - from.y).toFixed(3)} m up the floor`,
  );
});

test("Tango Routine 1: the Natural Twist Turn brings the Five Step back to where it began", () => {
  const from = middle(first("Five Step").resolvedStartPose);
  const to = middle(first("Natural Twist Turn").resolvedEndPose);
  const gap = Math.hypot(to.x - from.x, to.y - from.y);
  assert.ok(gap <= 0.06, `${gap.toFixed(3)} m apart`);
});
