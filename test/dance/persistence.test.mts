import { test } from "node:test";
import assert from "node:assert/strict";
import { sampleDance } from "../support/dance.mts";
import {
  emptyDance,
  parseDance,
  parseDanceJSON,
  MAX_DANCE_BYTES,
  DANCE_SCHEMA_VERSION,
} from "../../src/libs/dance/persistence.mts";
import { loadFigures } from "../../db/figures/index.mts";
import { placeEntry } from "../../src/libs/dance/chain.mts";

test("persistence: a full Dance round trip retains metadata, Unicode and optional step fields", () => {
  const dance = sampleDance();
  assert.deepEqual(parseDanceJSON(JSON.stringify(dance)), dance);
});
/** The sample dance as an older save would have it: every step that
 *  followed the weighted feet says so by leaving steadyBody out. */
function asVersion1(dance: ReturnType<typeof sampleDance>) {
  return {
    ...dance,
    schemaVersion: 1,
    sequence: {
      ...dance.sequence,
      entries: dance.sequence.entries.map((entry) => ({
        ...entry,
        figure: {
          ...entry.figure,
          steps: entry.figure.steps.map(({ steadyBody, ...step }) =>
            steadyBody === false ? step : { ...step, steadyBody: true },
          ),
        },
      })),
    },
  };
}
test("persistence: an arc route's further pieces survive a round trip", () => {
  const dance = sampleDance();
  dance.sequence.entries[0].figure.steps[0].movement = {
    type: "arc",
    curvature: 5,
    arcLength: 0.3,
    setOff: 90,
    then: [{ curvature: 0.2, arcLength: 0.4 }],
  };
  const parsed = parseDanceJSON(JSON.stringify(dance));
  assert.deepEqual(parsed.sequence.entries[0].figure.steps[0].movement, {
    type: "arc",
    curvature: 5,
    arcLength: 0.3,
    setOff: 90,
    then: [{ curvature: 0.2, arcLength: 0.4 }],
  });
});
test("persistence: legacy Sequence exports import with a default tempo", () => {
  const dance = sampleDance();
  const parsed = parseDance(asVersion1(dance).sequence);
  assert.equal(parsed.schemaVersion, DANCE_SCHEMA_VERSION);
  assert.equal(parsed.tempo, 60);
  assert.deepEqual(parsed.sequence, dance.sequence);
});
test("persistence: a version 1 dance keeps its bodies following the weighted feet", () => {
  // Version 1 stepped the body with the weighted feet unless a step said
  // steadyBody: true; version 2 steadies it unless a step says false.
  const old = { ...sampleDance(), schemaVersion: 1 };
  const step = old.sequence.entries[0].figure.steps[0];
  delete step.steadyBody;
  const followsFeet = parseDance(structuredClone(old));
  assert.equal(followsFeet.schemaVersion, DANCE_SCHEMA_VERSION);
  assert.equal(
    followsFeet.sequence.entries[0].figure.steps[0].steadyBody,
    false,
  );
  Object.assign(step, { steadyBody: true });
  const steadied = parseDance(old);
  assert.equal(
    "steadyBody" in steadied.sequence.entries[0].figure.steps[0],
    false,
  );
});
test("persistence: a version 2 dance keeps its bodies going straight", () => {
  // Before version 3 a turning step went straight unless it said
  // bodyArc: true; now it arcs by default unless it says false.
  const old = { ...sampleDance(), schemaVersion: 2 };
  const step = old.sequence.entries[0].figure.steps[0];
  delete step.bodyArc;
  const parsed = parseDance(structuredClone(old));
  assert.equal(parsed.schemaVersion, DANCE_SCHEMA_VERSION);
  assert.equal(parsed.sequence.entries[0].figure.steps[0].bodyArc, false);
  Object.assign(step, { bodyArc: true });
  assert.equal(
    parseDance(old).sequence.entries[0].figure.steps[0].bodyArc,
    true,
  );
});
test("persistence: a step's standing-foot swivel point is kept and checked", () => {
  const dance = sampleDance();
  const step = dance.sequence.entries[0].figure.steps[0];
  Object.assign(step, { standingSwivel: "heel" });
  assert.equal(
    parseDance(structuredClone(dance)).sequence.entries[0].figure.steps[0]
      .standingSwivel,
    "heel",
  );
  Object.assign(step, { standingSwivel: "toe" });
  assert.throws(() => parseDance(structuredClone(dance)));
});

test("persistence: a version 3 dance keeps its feet turning flat", () => {
  // Before version 4 a foot turned about its middle unless the step said
  // "ball" or "heel"; now it turns about its ball unless it says otherwise.
  const old = { ...sampleDance(), schemaVersion: 3 };
  const step = old.sequence.entries[0].figure.steps[0];
  delete step.swivel;
  const parsed = parseDance(structuredClone(old));
  assert.equal(parsed.schemaVersion, DANCE_SCHEMA_VERSION);
  assert.equal(parsed.sequence.entries[0].figure.steps[0].swivel, "middle");
  Object.assign(step, { swivel: "heel" });
  assert.equal(
    parseDance(structuredClone(old)).sequence.entries[0].figure.steps[0].swivel,
    "heel",
  );
  // A current dance leaves the default out.
  const current = sampleDance();
  delete current.sequence.entries[0].figure.steps[0].swivel;
  assert.equal(
    "swivel" in parseDance(current).sequence.entries[0].figure.steps[0],
    false,
  );
});
test("persistence: a version 4 dance keeps each foot waiting for its count", () => {
  // Before version 5 a foot set off on its step's own count; now a foot
  // released by the step before sets off early unless it says false.
  const old = { ...sampleDance(), schemaVersion: 4 };
  const step = old.sequence.entries[0].figure.steps[0];
  delete step.earlySetOff;
  const parsed = parseDance(structuredClone(old));
  assert.equal(parsed.schemaVersion, DANCE_SCHEMA_VERSION);
  assert.equal(parsed.sequence.entries[0].figure.steps[0].earlySetOff, false);
  // A current dance leaves the default out.
  const current = sampleDance();
  delete current.sequence.entries[0].figure.steps[0].earlySetOff;
  assert.equal(
    "earlySetOff" in parseDance(current).sequence.entries[0].figure.steps[0],
    false,
  );
});
test("persistence: a smooth step stays smooth; one without it is left out", () => {
  const dance = sampleDance();
  Object.assign(dance.sequence.entries[0].figure.steps[0], { smooth: true });
  assert.equal(
    parseDance(dance).sequence.entries[0].figure.steps[0].smooth,
    true,
  );
  assert.equal(
    "smooth" in parseDance(sampleDance()).sequence.entries[0].figure.steps[0],
    false,
  );
});
test("persistence: a pointed step stays pointed; one without it is left out", () => {
  const dance = sampleDance();
  Object.assign(dance.sequence.entries[0].figure.steps[0], { pointed: true });
  assert.equal(
    parseDance(dance).sequence.entries[0].figure.steps[0].pointed,
    true,
  );
  assert.equal(
    "pointed" in parseDance(sampleDance()).sequence.entries[0].figure.steps[0],
    false,
  );
});
test("persistence: derived poses are recomputed from saved placement, not trusted from input", () => {
  const dance = sampleDance();
  dance.sequence.entries[0].transform = {
    position: { x: 2, y: 3 },
    rotation: 90,
  };
  const parsed = parseDance(dance);
  const foot = parsed.sequence.entries[0].resolvedStartPose.lead.left.position;
  assert.ok(Math.abs(foot.x - 2) < 1e-9);
  assert.ok(Math.abs(foot.y - 3.1) < 1e-9);
  assert.equal(
    parsed.sequence.entries[0].resolvedStartPose.lead.orientation,
    90,
  );
  assert.equal(dance.sequence.entries[0].resolvedStartPose.lead.orientation, 0);
});
test("persistence: rejects corrupt, future, excessive and non-finite data", () => {
  assert.throws(() => parseDanceJSON("{"), /not valid JSON/);
  assert.throws(() => parseDanceJSON(" ".repeat(MAX_DANCE_BYTES + 1)), /2 MB/);
  assert.throws(
    () =>
      parseDance({ ...sampleDance(), schemaVersion: DANCE_SCHEMA_VERSION + 1 }),
    /Unsupported dance version/,
  );
  assert.throws(() => parseDance({ ...sampleDance(), tempo: NaN }), /tempo/);
  assert.throws(() => parseDance({ ...sampleDance(), name: " " }), /name/);
  assert.throws(
    () => parseDance({ ...sampleDance(), createdAt: "yesterday" }),
    /createdAt/,
  );
  const dance = sampleDance();
  dance.sequence.entries[0].figure.steps[0].duration = 0;
  assert.throws(() => parseDance(dance), /duration/);
  dance.sequence.entries[0].figure.steps[0].duration = 10001;
  assert.throws(() => parseDance(dance), /duration/);
});
test("persistence: validates movements, weights, poses and timing before renderer use", () => {
  const invalid: [string, (dance: ReturnType<typeof sampleDance>) => void][] = [
    [
      "curvature",
      (dance) => {
        dance.sequence.entries[0].figure.steps[0].movement = {
          type: "arc",
          curvature: 0,
          arcLength: 0.5,
        };
      },
    ],
    [
      "empty route pieces",
      (dance) => {
        dance.sequence.entries[0].figure.steps[0].movement = {
          type: "arc",
          curvature: 2,
          arcLength: 0.5,
          then: [],
        };
      },
    ],
    [
      "straight route piece",
      (dance) => {
        dance.sequence.entries[0].figure.steps[0].movement = {
          type: "arc",
          curvature: 2,
          arcLength: 0.5,
          then: [{ curvature: 0, arcLength: 0.2 }],
        };
      },
    ],
    [
      "weight",
      (dance) => {
        dance.sequence.entries[0].figure.startPose.lead.left.weight = 2;
      },
    ],
    [
      "position",
      (dance) => {
        dance.sequence.entries[0].transform.position.x = Infinity;
      },
    ],
    [
      "overlap",
      (dance) => {
        const steps = dance.sequence.entries[0].figure.steps;
        steps.push({ ...steps[0], id: "duplicate" });
      },
    ],
    [
      "swivel",
      (dance) => {
        Object.assign(dance.sequence.entries[0].figure.steps[0], {
          swivel: "toe",
        });
      },
    ],
    [
      "bodyArc",
      (dance) => {
        Object.assign(dance.sequence.entries[0].figure.steps[0], {
          bodyArc: "yes",
        });
      },
    ],
    [
      "steadyBody",
      (dance) => {
        Object.assign(dance.sequence.entries[0].figure.steps[0], {
          steadyBody: 1,
        });
      },
    ],
    [
      "earlySetOff",
      (dance) => {
        Object.assign(dance.sequence.entries[0].figure.steps[0], {
          earlySetOff: "no",
        });
      },
    ],
    [
      "smooth",
      (dance) => {
        Object.assign(dance.sequence.entries[0].figure.steps[0], {
          smooth: false,
        });
      },
    ],
    [
      "pointed",
      (dance) => {
        Object.assign(dance.sequence.entries[0].figure.steps[0], {
          pointed: 1,
        });
      },
    ],
    [
      "chestTurn",
      (dance) => {
        dance.sequence.entries[0].figure.steps[0].chestTurn = 120;
      },
    ],
    [
      "pose chestTurn",
      (dance) => {
        Object.assign(dance.sequence.entries[0].figure.startPose.follow, {
          chestTurn: "quarter",
        });
      },
    ],
    [
      "lean",
      (dance) => {
        dance.sequence.entries[0].figure.steps[0].lean = {
          forward: -45,
          right: 0,
        };
      },
    ],
    [
      "pose lean",
      (dance) => {
        Object.assign(dance.sequence.entries[0].figure.startPose.follow, {
          lean: { forward: "back" },
        });
      },
    ],
    [
      "head",
      (dance) => {
        dance.sequence.entries[0].figure.steps[0].head = {
          turn: -120,
          tilt: 0,
        };
      },
    ],
    [
      "airborne",
      (dance) => {
        dance.sequence.entries[0].figure.steps[0].contact = "air";
      },
    ],
  ];
  for (const [reason, change] of invalid) {
    const dance = sampleDance();
    change(dance);
    assert.throws(() => parseDance(dance), /Invalid dance/, reason);
  }
});
test("persistence: bounds total render/metronome work, including repeated entries", () => {
  const dance = sampleDance();
  dance.sequence.entries = Array(501).fill(dance.sequence.entries[0]);
  assert.throws(() => parseDance(dance), /entries/);
  dance.sequence.entries = Array(400).fill(sampleDance().sequence.entries[0]);
  dance.sequence.entries[0].figure.steps[0].duration = 100;
  assert.throws(() => parseDance(dance), /too large/);
});
test("persistence: every authored catalogue figure survives the validation boundary", () => {
  const dance = emptyDance();
  for (const authored of loadFigures()) {
    const figure = {
      ...authored,
      id: authored.name,
      steps: authored.steps.map((step, index) => ({
        ...step,
        id: String(index),
      })),
    };
    dance.sequence.entries.push(
      placeEntry(figure, dance.sequence.entries.at(-1)),
    );
  }
  assert.equal(
    parseDanceJSON(JSON.stringify(dance)).sequence.entries.length,
    dance.sequence.entries.length,
  );
});

test("persistence: a figure's named positions and turn survive a round trip and may be absent", () => {
  const dance = sampleDance();
  const [first] = dance.sequence.entries;
  const described = {
    ...dance,
    sequence: {
      ...dance.sequence,
      entries: [
        {
          ...first,
          figure: {
            ...first.figure,
            positions: { start: "tango promenade", end: "closed" },
            turn: 270,
          },
        },
      ],
    },
  };
  const parsed = parseDanceJSON(JSON.stringify(described));
  assert.deepEqual(parsed.sequence.entries[0].figure.positions, {
    start: "tango promenade",
    end: "closed",
  });
  assert.equal(parsed.sequence.entries[0].figure.turn, 270);

  const undescribed: Partial<(typeof described.sequence.entries)[0]["figure"]> =
    { ...described.sequence.entries[0].figure };
  delete undescribed.positions;
  delete undescribed.turn;
  const older = parseDanceJSON(
    JSON.stringify({
      ...described,
      sequence: {
        ...described.sequence,
        entries: [{ ...described.sequence.entries[0], figure: undescribed }],
      },
    }),
  );
  assert.equal("positions" in older.sequence.entries[0].figure, false);
  assert.equal("turn" in older.sequence.entries[0].figure, false);

  assert.throws(() =>
    parseDanceJSON(
      JSON.stringify({
        ...described,
        sequence: {
          ...described.sequence,
          entries: [
            {
              ...described.sequence.entries[0],
              figure: { ...described.sequence.entries[0].figure, turn: "¾" },
            },
          ],
        },
      }),
    ),
  );
});

test("persistence: a figure's syllabus survives a round trip and may be absent", () => {
  const dance = sampleDance();
  const [first] = dance.sequence.entries;
  const withFigure = (figure: unknown) =>
    JSON.stringify({
      ...dance,
      sequence: { ...dance.sequence, entries: [{ ...first, figure }] },
    });

  const parsed = parseDanceJSON(
    withFigure({ ...first.figure, syllabus: ["ISTD", "JDSF"] }),
  );
  assert.deepEqual(parsed.sequence.entries[0].figure.syllabus, [
    "ISTD",
    "JDSF",
  ]);

  const older = parseDanceJSON(withFigure(first.figure));
  assert.equal("syllabus" in older.sequence.entries[0].figure, false);

  assert.throws(() =>
    parseDanceJSON(withFigure({ ...first.figure, syllabus: "ISTD" })),
  );
});
