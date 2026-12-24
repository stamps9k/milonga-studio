/** When the full-screen controls fade, kept free of the DOM so it can be
 *  tested under node:test. */

/** How long the pointer must be still, in milliseconds, before the
 *  full-screen controls fade while the dance plays. */
export const CONTROLS_IDLE_MS = 2500;

/**
 * Whether the full-screen controls should be faded out: only while the
 * dance is playing, the pointer and keyboard have been still for
 * CONTROLS_IDLE_MS, the pointer isn't resting on one of the bars and no
 * menu from the bar is open. Paused, they always show, as in video
 * players, since a paused view is one being studied or adjusted.
 */
export function controlsHidden(state: {
  playing: boolean;
  idleMs: number;
  overBar: boolean;
  menuOpen: boolean;
}): boolean {
  return (
    state.playing &&
    !state.overBar &&
    !state.menuOpen &&
    state.idleMs >= CONTROLS_IDLE_MS
  );
}
