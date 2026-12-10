import { test } from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_TANGO_TIMING } from "../../src/libs/dance/fold.mts";
import {
  isDefaultTangoTiming,
  parseTangoTiming,
} from "../../src/libs/browser/timingSettings.mts";

test("timing settings: nothing stored, or anything unreadable, gives the defaults", () => {
  for (const stored of [null, "", "not json", "42", "null", "[1,2]"])
    assert.deepEqual(parseTangoTiming(stored), DEFAULT_TANGO_TIMING);
});

test("timing settings: stored values come back, each kept within its range", () => {
  assert.deepEqual(
    parseTangoTiming(
      JSON.stringify({ slowShare: 0.75, softArrival: 0.4, softTurn: 0.2 }),
    ),
    { slowShare: 0.75, softArrival: 0.4, softTurn: 0.2 },
  );
  assert.deepEqual(
    parseTangoTiming(
      JSON.stringify({ slowShare: 0.1, softArrival: 3, softTurn: "x" }),
    ),
    { slowShare: 0.5, softArrival: 1, softTurn: DEFAULT_TANGO_TIMING.softTurn },
  );
});

test("timing settings: the defaults are recognised as such", () => {
  assert.ok(isDefaultTangoTiming({ ...DEFAULT_TANGO_TIMING }));
  assert.ok(!isDefaultTangoTiming({ ...DEFAULT_TANGO_TIMING, softTurn: 0.1 }));
});
