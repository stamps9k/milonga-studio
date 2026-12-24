import { test } from "node:test";
import assert from "node:assert/strict";

import {
  CONTROLS_IDLE_MS,
  controlsHidden,
} from "../../src/components/fullscreenControls.mts";

const state = (overrides = {}) => ({
  playing: true,
  idleMs: CONTROLS_IDLE_MS,
  overBar: false,
  menuOpen: false,
  ...overrides,
});

test("controlsHidden: fades once the pointer has been still while playing", () => {
  assert.equal(controlsHidden(state()), true);
  assert.equal(controlsHidden(state({ idleMs: CONTROLS_IDLE_MS - 1 })), false);
});

test("controlsHidden: stays while paused, over a bar or with a menu open", () => {
  assert.equal(controlsHidden(state({ playing: false })), false);
  assert.equal(controlsHidden(state({ overBar: true })), false);
  assert.equal(controlsHidden(state({ menuOpen: true })), false);
});
