import { useEffect, useState, type RefObject } from "react";

import {
  CONTROLS_IDLE_MS,
  controlsHidden,
} from "../components/fullscreenControls.mts";

/**
 * Whether the full-screen controls are faded out (see controlsHidden).
 * Any pointer movement or press over `container`, or any key, shows them
 * and restarts the countdown. When it runs out, the bars stay if the
 * pointer is resting on one (`.fullscreen-bar:hover`) or a bar menu is
 * open (`[data-keeps-controls]`); leaving the bar or closing the menu
 * moves or presses the pointer, which starts the countdown again.
 */
export function useControlsIdle(
  container: RefObject<HTMLElement | null>,
  active: boolean,
  playing: boolean,
): boolean {
  const [idle, setIdle] = useState(false);

  useEffect(() => {
    const element = container.current;
    if (!active || !element) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => {
        setIdle(
          controlsHidden({
            playing,
            idleMs: CONTROLS_IDLE_MS,
            overBar: element.querySelector(".fullscreen-bar:hover") !== null,
            menuOpen: element.querySelector("[data-keeps-controls]") !== null,
          }),
        );
      }, CONTROLS_IDLE_MS);
    };
    // Start shown: wake on the next tick rather than here, so the state
    // isn't set during the effect itself.
    const start = setTimeout(wake, 0);
    element.addEventListener("pointermove", wake);
    element.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    return () => {
      clearTimeout(start);
      clearTimeout(timer);
      element.removeEventListener("pointermove", wake);
      element.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
    };
  }, [container, active, playing]);

  // Outside full screen, or while paused, the controls always show,
  // whatever the last countdown left behind.
  return active && playing && idle;
}
