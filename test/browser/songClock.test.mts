import { test } from "node:test";
import assert from "node:assert/strict";
import {
  songElapsedAtPosition,
  songPositionAtElapsed,
} from "../../src/libs/browser/songClock.mts";

test("song clock adds completed loops to video time without resetting routine progress", () => {
  assert.equal(songElapsedAtPosition(43.5, 42, 0), 1.5);
  assert.equal(songElapsedAtPosition(42, 42, 2), 2);
  assert.equal(songElapsedAtPosition(42.5, 42, 2), 2.5);
  assert.equal(songElapsedAtPosition(42.5, 42, 4), 4.5);
  assert.equal(songElapsedAtPosition(0, 42, 4), 4);
});

test("song clock wraps seeks and resumes into the playable portion after a timestamp", () => {
  assert.deepEqual(songPositionAtElapsed(2.5, 42, 44), {
    completedSeconds: 2,
    videoSeconds: 42.5,
  });
  assert.deepEqual(songPositionAtElapsed(6, 42, 44), {
    completedSeconds: 6,
    videoSeconds: 42,
  });
  assert.deepEqual(songPositionAtElapsed(6.25, 42, 44), {
    completedSeconds: 6,
    videoSeconds: 42.25,
  });
  assert.deepEqual(songPositionAtElapsed(0, 42, 44), {
    completedSeconds: 0,
    videoSeconds: 42,
  });
});

test("song clock supports songs without an offset and unavailable metadata", () => {
  assert.deepEqual(songPositionAtElapsed(14, 0, 6), {
    completedSeconds: 12,
    videoSeconds: 2,
  });
  assert.deepEqual(songPositionAtElapsed(2.5, 42, null), {
    completedSeconds: 0,
    videoSeconds: 44.5,
  });
  assert.deepEqual(songPositionAtElapsed(2.5, 42, 0), {
    completedSeconds: 0,
    videoSeconds: 44.5,
  });
  assert.deepEqual(songPositionAtElapsed(-1, 42, 44), {
    completedSeconds: 0,
    videoSeconds: 42,
  });
});
