/** Layout decisions for the timeline's segment bar, kept free of the DOM so
 *  they can be tested under node:test. Widths are CSS pixels. */

/** The painted gap at each segment's right edge (the inset box-shadow
 *  that separates neighbouring segments), in CSS pixels. */
export const SEGMENT_GAP = 2;

/** How a segment shows its figure's number:
 *  - "number": centred and whole, wherever it fits;
 *  - "number clipped": right-aligned, when it is wider than the segment,
 *    so the left digits are cut off and the last digits stay visible
 *    (112 reads as 12, like counting starting again). */
export type SegmentContent = "number" | "number clipped";

/**
 * Chooses how a segment shows its number from the segment's width and the
 * number's measured width, both in CSS pixels.
 */
export function segmentContent(
  segmentWidth: number,
  numberWidth: number,
): SegmentContent {
  return segmentWidth - SEGMENT_GAP >= numberWidth
    ? "number"
    : "number clipped";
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
