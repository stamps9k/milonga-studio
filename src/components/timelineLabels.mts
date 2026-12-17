/** Layout decisions for the timeline's segment bar, kept free of the DOM so
 *  they can be tested under node:test. Widths are CSS pixels. */

/** The space, in CSS pixels, before the number and between the number and
 *  the name, and the painted gap at each segment's right edge (the inset
 *  box-shadow that separates neighbouring segments). */
export const SEGMENT_PADDING = 4;
export const SEGMENT_GAP = 2;

/** What a segment can show in its width:
 *  - "number and name": the figure's number, then its name (ellipsised as
 *    needed, but at least its first few letters fit);
 *  - "number": the number alone, centred, when the name wouldn't fit even
 *    its first few letters, so the number is never cut into "1…";
 *  - "number clipped": the number alone, right-aligned, when even it is
 *    wider than the segment, so the left digits are cut off and the last
 *    digits stay visible (112 reads as 12, like counting starting again). */
export type SegmentContent = "number and name" | "number" | "number clipped";

/**
 * Chooses a segment's content from its width and the measured widths of its
 * number and of the start of its name (the first few letters plus an
 * ellipsis), all in CSS pixels.
 */
export function segmentContent(
  segmentWidth: number,
  numberWidth: number,
  nameStartWidth: number,
): SegmentContent {
  const usable = segmentWidth - SEGMENT_GAP;
  if (usable >= SEGMENT_PADDING * 2 + numberWidth + nameStartWidth)
    return "number and name";
  if (usable >= numberWidth) return "number";
  return "number clipped";
}

/** How many letters of a name must fit before it is shown at all. */
export const NAME_START_LETTERS = 4;

/** The start of a name that must fit beside the number: its first
 *  NAME_START_LETTERS letters and an ellipsis (or the whole name if
 *  shorter). */
export function nameStart(name: string): string {
  const letters = Array.from(name);
  return letters.length <= NAME_START_LETTERS
    ? name
    : `${letters.slice(0, NAME_START_LETTERS).join("")}…`;
}

/**
 * The beat under a pointer `offset` pixels from the left edge of a bar
 * `width` pixels wide that spans `totalBeats`, clamped to the bar.
 */
export function beatAtOffset(
  offset: number,
  width: number,
  totalBeats: number,
): number {
  if (width <= 0 || totalBeats <= 0) return 0;
  return Math.min(totalBeats, Math.max(0, (offset / width) * totalBeats));
}

/**
 * Index of the segment containing `beat`: the one whose span holds it, with
 * a boundary beat belonging to the segment that starts there and the very
 * end to the last segment. Null when there are no segments.
 */
export function segmentIndexAtBeat(
  segments: readonly { startBeat: number; endBeat: number }[],
  beat: number,
): number | null {
  if (segments.length === 0) return null;
  for (let index = 0; index < segments.length; index++) {
    if (beat < segments[index].endBeat) return index;
  }
  return segments.length - 1;
}

/**
 * Left edge, in pixels within the track, for a label `labelWidth` wide
 * centred over `x`, kept inside a track `trackWidth` wide. A label wider
 * than the track starts at its left edge.
 */
export function labelLeft(
  x: number,
  labelWidth: number,
  trackWidth: number,
): number {
  const left = x - labelWidth / 2;
  return Math.max(0, Math.min(trackWidth - labelWidth, left));
}
