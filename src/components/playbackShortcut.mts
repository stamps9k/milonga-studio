/** The space bar plays and pauses the dance, as in most media players.
 *  This decides when a key press is that shortcut, kept free of the DOM
 *  (it reads only plain properties) so it can be tested under node:test. */

/** The parts of a keydown event the decision reads. */
export interface ShortcutKey {
  key: string;
  repeat: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  /** The focused element the key went to, if any. */
  target: {
    tagName?: string;
    type?: string;
    isContentEditable?: boolean;
  } | null;
}

/** Input types where space means something to the control itself: typing
 *  a space, or ticking a box or choosing a radio button. Buttons, range
 *  sliders and colour pickers aren't listed, so space on them plays and
 *  pauses instead of pressing them. */
const SPACE_USING_INPUTS = new Set([
  "text",
  "search",
  "email",
  "url",
  "tel",
  "password",
  "number",
  "checkbox",
  "radio",
]);

/**
 * Whether a keydown is the play/pause shortcut: a plain space (no Ctrl,
 * Cmd, Alt or Shift, and not the key repeating while held), unless it
 * went to a control that uses space itself: a text field, text area,
 * drop-down, checkbox, radio button or editable text. Space on a focused
 * button (the playback button, a sequence chip just clicked) counts as the
 * shortcut; the caller prevents the browser's default so the button isn't
 * also pressed and the page doesn't scroll.
 */
export function isPlaybackShortcut(event: ShortcutKey): boolean {
  if (event.key !== " ") return false;
  if (event.repeat) return false;
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)
    return false;
  const target = event.target;
  if (!target) return true;
  if (target.isContentEditable) return false;
  const tag = target.tagName?.toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return false;
  if (tag === "INPUT")
    return !SPACE_USING_INPUTS.has((target.type ?? "text").toLowerCase());
  return true;
}
