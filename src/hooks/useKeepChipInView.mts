import { useEffect, type RefObject } from "react";

/**
 * Keeps the playing figure's chip in view in a horizontally scrolling strip
 * of sequence chips, as playback moves into it. The chip is found by its
 * `data-entry-index`. Only the strip scrolls (not the page, as
 * scrollIntoView could), and only when the chip is partly or wholly outside
 * the strip's visible width.
 */
export function useKeepChipInView(
  stripRef: RefObject<HTMLElement | null>,
  currentEntry: number | null,
): void {
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip || currentEntry === null) return;
    const chip = strip.querySelector<HTMLElement>(
      `[data-entry-index="${currentEntry}"]`,
    );
    if (!chip) return;
    const stripBox = strip.getBoundingClientRect();
    const chipBox = chip.getBoundingClientRect();
    if (chipBox.left < stripBox.left) {
      strip.scrollLeft -= stripBox.left - chipBox.left + 8;
    } else if (chipBox.right > stripBox.right) {
      strip.scrollLeft += chipBox.right - stripBox.right + 8;
    }
  }, [stripRef, currentEntry]);
}
