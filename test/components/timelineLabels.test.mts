import { test } from "node:test";
import assert from "node:assert/strict";

import {
  SEGMENT_GAP,
  SEGMENT_PADDING,
  beatAtOffset,
  labelLeft,
  nameStart,
  segmentContent,
  segmentIndexAtBeat,
} from "../../src/components/timelineLabels.mts";

// Widths roughly as the segment bar's 0.7rem font measures them: about
// 6.5 px a digit and 25 px for four letters and an ellipsis.
const ONE_DIGIT = 6.5;
const TWO_DIGITS = 13;
const NAME_START = 25;

test("segmentContent: a wide segment shows its number and name", () => {
  const needed = SEGMENT_GAP + SEGMENT_PADDING * 2 + TWO_DIGITS + NAME_START;
  assert.equal(
    segmentContent(needed, TWO_DIGITS, NAME_START),
    "number and name",
  );
  assert.equal(segmentContent(200, ONE_DIGIT, NAME_START), "number and name");
});

test("segmentContent: when the name's first letters don't fit, the number shows alone and whole", () => {
  const needed = SEGMENT_GAP + SEGMENT_PADDING * 2 + TWO_DIGITS + NAME_START;
  assert.equal(segmentContent(needed - 0.5, TWO_DIGITS, NAME_START), "number");
  // Two digits stay whole down to their own width plus the painted gap.
  assert.equal(
    segmentContent(TWO_DIGITS + SEGMENT_GAP, TWO_DIGITS, NAME_START),
    "number",
  );
});

test("segmentContent: a number wider than its segment is clipped, keeping its last digits", () => {
  assert.equal(
    segmentContent(TWO_DIGITS + SEGMENT_GAP - 0.5, TWO_DIGITS, NAME_START),
    "number clipped",
  );
  assert.equal(segmentContent(12, 19.5, NAME_START), "number clipped");
});

test("nameStart: the first four letters and an ellipsis, or a short name whole", () => {
  assert.equal(nameStart("Whisk"), "Whis…");
  assert.equal(nameStart("Wing"), "Wing");
  assert.equal(nameStart("Ocho"), "Ocho");
  // Letters, not UTF-16 units: an accented letter counts once.
  assert.equal(nameStart("Chassé to Right"), "Chas…");
  assert.equal(nameStart("Corté"), "Cort…");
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
