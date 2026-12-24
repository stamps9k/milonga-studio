import { test } from "node:test";
import assert from "node:assert/strict";

import {
  SEGMENT_GAP,
  beatAtOffset,
  labelLeft,
  segmentContent,
  segmentIndexAtBeat,
} from "../../src/components/timelineLabels.mts";

// Widths roughly as the segment bar's 0.7rem font measures them.
const TWO_DIGITS = 13;

test("segmentContent: a number that fits shows whole, centred", () => {
  assert.equal(segmentContent(200, TWO_DIGITS), "number");
  // Down to its own width plus the painted gap.
  assert.equal(segmentContent(TWO_DIGITS + SEGMENT_GAP, TWO_DIGITS), "number");
});

test("segmentContent: a number wider than its segment is clipped, keeping its last digits", () => {
  assert.equal(
    segmentContent(TWO_DIGITS + SEGMENT_GAP - 0.5, TWO_DIGITS),
    "number clipped",
  );
  assert.equal(segmentContent(12, 19.5), "number clipped");
});

test("beatAtOffset: maps a pointer offset to a beat, clamped to the bar", () => {
  assert.equal(beatAtOffset(50, 200, 60), 15);
  assert.equal(beatAtOffset(-10, 200, 60), 0);
  assert.equal(beatAtOffset(250, 200, 60), 60);
  assert.equal(beatAtOffset(50, 0, 60), 0);
  assert.equal(beatAtOffset(50, 200, 0), 0);
});

test("segmentIndexAtBeat: a boundary belongs to the segment starting there, the end to the last", () => {
  const segments = [
    { startBeat: 0, endBeat: 3 },
    { startBeat: 3, endBeat: 9 },
    { startBeat: 9, endBeat: 12 },
  ];
  assert.equal(segmentIndexAtBeat(segments, 0), 0);
  assert.equal(segmentIndexAtBeat(segments, 2.99), 0);
  assert.equal(segmentIndexAtBeat(segments, 3), 1);
  assert.equal(segmentIndexAtBeat(segments, 11.5), 2);
  assert.equal(segmentIndexAtBeat(segments, 12), 2);
  assert.equal(segmentIndexAtBeat([], 1), null);
});

test("labelLeft: centres the label over its beat but keeps it inside the track", () => {
  assert.equal(labelLeft(300, 100, 600), 250);
  assert.equal(labelLeft(20, 100, 600), 0);
  assert.equal(labelLeft(590, 100, 600), 500);
  // A label wider than the track starts at its left edge.
  assert.equal(labelLeft(100, 700, 600), 0);
});
