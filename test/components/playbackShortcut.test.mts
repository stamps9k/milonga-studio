import { test } from "node:test";
import assert from "node:assert/strict";

import {
  isFullscreenShortcut,
  isPlaybackShortcut,
  type ShortcutKey,
} from "../../src/components/playbackShortcut.mts";

const space = (overrides: Partial<ShortcutKey> = {}): ShortcutKey => ({
  key: " ",
  repeat: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  target: { tagName: "BODY" },
  ...overrides,
});

test("isPlaybackShortcut: a plain space on the page or a button", () => {
  assert.equal(isPlaybackShortcut(space()), true);
  assert.equal(isPlaybackShortcut(space({ target: null })), true);
  assert.equal(
    isPlaybackShortcut(space({ target: { tagName: "BUTTON" } })),
    true,
  );
  assert.equal(
    isPlaybackShortcut(space({ target: { tagName: "INPUT", type: "range" } })),
    true,
  );
});

test("isPlaybackShortcut: not other keys, modified spaces or a held space", () => {
  assert.equal(isPlaybackShortcut(space({ key: "Enter" })), false);
  assert.equal(isPlaybackShortcut(space({ key: "k" })), false);
  for (const modifier of ["ctrlKey", "metaKey", "altKey", "shiftKey"] as const)
    assert.equal(
      isPlaybackShortcut(space({ [modifier]: true })),
      false,
      modifier,
    );
  assert.equal(isPlaybackShortcut(space({ repeat: true })), false);
});

test("isPlaybackShortcut: not in controls that use space themselves", () => {
  for (const type of ["text", "search", "number", "checkbox", "radio", "email"])
    assert.equal(
      isPlaybackShortcut(space({ target: { tagName: "INPUT", type } })),
      false,
      type,
    );
  // An input without a type is a text field.
  assert.equal(
    isPlaybackShortcut(space({ target: { tagName: "input" } })),
    false,
  );
  assert.equal(
    isPlaybackShortcut(space({ target: { tagName: "TEXTAREA" } })),
    false,
  );
  assert.equal(
    isPlaybackShortcut(space({ target: { tagName: "SELECT" } })),
    false,
  );
  assert.equal(
    isPlaybackShortcut(
      space({ target: { tagName: "DIV", isContentEditable: true } }),
    ),
    false,
  );
});

test("isFullscreenShortcut: a plain F in either case, not while typing", () => {
  assert.equal(isFullscreenShortcut(space({ key: "f" })), true);
  assert.equal(isFullscreenShortcut(space({ key: "F" })), true);
  assert.equal(
    isFullscreenShortcut(space({ key: "f", target: { tagName: "BUTTON" } })),
    true,
  );
  assert.equal(isFullscreenShortcut(space()), false);
  assert.equal(isFullscreenShortcut(space({ key: "f", ctrlKey: true })), false);
  assert.equal(isFullscreenShortcut(space({ key: "f", repeat: true })), false);
  assert.equal(
    isFullscreenShortcut(
      space({ key: "f", target: { tagName: "INPUT", type: "text" } }),
    ),
    false,
  );
});
