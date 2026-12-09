import { normalizeDegrees, subPoints } from "../heading.mts";
import type { Point2D } from "../pose.mts";
import type { Movement } from "../step.mts";

/**
 * The arc a foot takes going round the couple's turning centre on a
 * couple turn on the spot (see defineFigure): from `from` round `centre`
 * by `degrees` (clockwise positive), setting off along the circle's
 * tangent, stored relative to the dancer's facing before the step like
 * every arc. Undefined for a foot standing on the centre, which only
 * turns.
 */
export function orbitMovement(
  from: Point2D,
  centre: Point2D,
  degrees: number,
  facing: number,
): Movement | undefined {
  const out = subPoints(from, centre);
  const radius = Math.hypot(out.x, out.y);
  if (radius < 1e-6) return undefined;
  const sign = degrees > 0 ? 1 : -1;
  const outward = (Math.atan2(out.x, out.y) * 180) / Math.PI;
  return {
    type: "arc",
    curvature: sign / radius,
    arcLength: (radius * Math.abs(degrees) * Math.PI) / 180,
    setOff: normalizeDegrees(outward + sign * 90 - facing + 180) - 180,
  };
}
