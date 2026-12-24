import { test } from "node:test";
import assert from "node:assert/strict";

import { leadTurnDegrees } from "../../src/libs/dance/authoring/define.mts";
import { loadFigures } from "../../db/figures/index.mts";

const lead = (orientation: number) => ({
  partner: "lead" as const,
  orientation,
});
const follow = (orientation: number) => ({
  partner: "follow" as const,
  orientation,
});

test("leadTurnDegrees: adds the lead's turn step by step, past a half turn", () => {
  // Three 3/8 turns to the right: 405°, though the end facing (45°)
  // alone would suggest an eighth.
  assert.equal(leadTurnDegrees([lead(135), lead(270), lead(45)], 0), 405);
  // Left turns are negative, across 0°.
  assert.equal(leadTurnDegrees([lead(270), lead(135)], 0), -225);
  // The follow's steps don't count.
  assert.equal(leadTurnDegrees([follow(90), lead(0), follow(270)], 0), 0);
  assert.equal(leadTurnDegrees([], 90), 0);
});

test("catalogue: every figure names its start position and records the lead's turn", () => {
  const byName = new Map(loadFigures().map((figure) => [figure.name, figure]));
  for (const figure of byName.values()) {
    assert.ok(figure.positions.start, figure.name);
    assert.ok(Number.isFinite(figure.turn), figure.name);
  }
  // Worked examples: a turn past a half, a turn the end facing alone
  // would get the wrong way round, and a promenade that turns the lead
  // an eighth.
  const examples: [string, string, string | undefined, number][] = [
    [
      "Natural Promenade Turn and Rock Turn (book)",
      "tango promenade",
      "closed",
      270,
    ],
    [
      "Weave from Promenade Position (book)",
      "promenade apart",
      undefined,
      -225,
    ],
    ["Whisk", "closed", "crossed promenade", -45],
    ["Box Turn (forward half)", "closed", "closed", 90],
  ];
  for (const [name, start, end, turn] of examples) {
    const figure = byName.get(name);
    assert.ok(figure, name);
    assert.deepEqual(
      figure.positions,
      end === undefined ? { start } : { start, end },
      name,
    );
    assert.equal(figure.turn, turn, name);
  }
});
