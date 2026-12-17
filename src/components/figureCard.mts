/** Wording for the figure card in the active step bar, kept free of the DOM
 *  so it can be tested under node:test. */
import type { Figure, Partner } from "../libs/dance/step.mts";

/** A dance style's name as dancers say it; a style not listed shows its
 *  own tag. */
export const STYLE_NAMES: Readonly<Record<string, string>> = {
  tango: "Ballroom tango",
  waltz: "Waltz",
  "cha-cha": "Cha-cha",
  "argentine tango": "Argentine tango",
};

export function styleName(style: string): string {
  return STYLE_NAMES[style] ?? style;
}

/** A named position as a heading-style phrase: "tango promenade" reads
 *  "Tango promenade". */
export function positionName(position: string): string {
  return position.charAt(0).toUpperCase() + position.slice(1);
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/**
 * A turn in degrees (positive to the right) as dancers count it: in
 * fractions of a whole turn where it is a whole number of 32nds (the
 * finest the figure files use), else in degrees. "3/4 to the right",
 * "1 1/8 to the left", "No turn", "50° to the right".
 */
export function turnText(degrees: number): string {
  if (Math.abs(degrees) < 1e-6) return "No turn";
  const way = degrees > 0 ? "to the right" : "to the left";
  const thirtySeconds = (Math.abs(degrees) / 360) * 32;
  const whole32 = Math.round(thirtySeconds);
  if (Math.abs(thirtySeconds - whole32) > 1e-6)
    return `${Number(Math.abs(degrees).toFixed(1))}° ${way}`;
  const turns = Math.floor(whole32 / 32);
  const rest = whole32 % 32;
  const divisor = gcd(rest, 32);
  const fraction = rest === 0 ? "" : `${rest / divisor}/${32 / divisor}`;
  const amount =
    turns === 0
      ? fraction
      : fraction === ""
        ? `${turns} ${turns === 1 ? "turn" : "turns"}`
        : `${turns} ${fraction}`;
  return `${amount} ${way}`;
}

const SHORT_FOOT = { left: "LF", right: "RF" } as const;

/**
 * Which foot a partner steps with first and which they end standing on:
 * "starts LF, ends on RF". A partner ending with weight evenly on both
 * feet "ends with weight on both feet"; one with no steps "doesn't move".
 */
export function feetText(figure: Figure, partner: Partner): string {
  const first = figure.steps.find((step) => step.partner === partner);
  if (!first) return "doesn't move";
  const end = figure.endPose[partner];
  const ending =
    Math.abs(end.left.weight - end.right.weight) < 1e-6
      ? "ends with weight on both feet"
      : `ends on ${end.left.weight > end.right.weight ? "LF" : "RF"}`;
  return `starts ${SHORT_FOOT[first.foot]}, ${ending}`;
}
