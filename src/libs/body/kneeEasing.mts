import {
  DEFAULT_TANGO_TIMING,
  figureDurationBeats,
  poseAtBeat,
  sequenceEntrySpans,
  tangoTimingKey,
  type PoseOptions,
} from "../dance/fold.mts";
import { holdForStyle } from "../dance/authoring.mts";
import type { Figure, Foot, Partner } from "../dance/step.mts";
import { figureHipLowering } from "./hipLowering.mts";
import { DEFAULT_PROPORTIONS, type BodyProportions } from "./proportions.mts";
import { solveSkeleton, type CoupleSkeleton } from "./skeleton.mts";

/**
 * Easing the knees' swing past the partner's legs over time.
 *
 * On its own, slideKnees swings a knee aside only as far as the legs
 * need at that instant (PartnerSkeleton.kneeSwing). Where the legs touch
 * only briefly, as a foot closes past the partner's leg or the legs come
 * apart after a pivot, that is a flick out and back within a frame or
 * two. A real knee gives way as the legs meet and comes back as they
 * part. So here each knee swings at least as far as it needs to at any
 * time within KNEE_EASING_WINDOW beats either side, weighted by how near
 * that time is (a cos² bump, as the hips' lowering in hipLowering.mts),
 * the way it swings then. A knee that swings one way and then the other
 * nearby holds the difference between the two, so it passes smoothly
 * through its natural bend. Where the knee needs to swing the other way
 * now, or further than this, the need now wins (slideKnees), and a held
 * swing goes no further than keeps the legs clear, so the legs never
 * press in more than the hold allows.
 *
 * The swing each knee needs is sampled every PROFILE_STEP beats from the
 * skeletons drawn with the hips' lowering, and kept per figure, playback
 * options and body proportions; across a sequence the window reaches
 * into the figures either side.
 */

/** How far either side of a moment a knee's swing spreads, in beats.
 *  Provisional: half the hips' window, since a knee gives way quickly;
 *  long enough to ease a flick over a few frames at any tempo. */
export const KNEE_EASING_WINDOW = 1 / 8;

/** How often the swing each knee needs is sampled, in beats. */
const PROFILE_STEP = 1 / 128;

type Swings = Record<Partner, Record<Foot, number>>;
const KNEES = [
  ["lead", "left"],
  ["lead", "right"],
  ["follow", "left"],
  ["follow", "right"],
] as const;

const profiles = new WeakMap<Figure, Map<string, Swings[]>>();
const ids = new WeakMap<object, number>();
let nextId = 1;
function idOf(value: object): number {
  let id = ids.get(value);
  if (id === undefined) ids.set(value, (id = nextId++));
  return id;
}

function profileOf(
  figure: Figure,
  options: PoseOptions,
  bodies: Record<Partner, BodyProportions>,
): Swings[] {
  let byKey = profiles.get(figure);
  if (!byKey) profiles.set(figure, (byKey = new Map()));
  const key = [
    options.footEasing ? idOf(options.footEasing) : 0,
    tangoTimingKey(options.tangoTiming ?? DEFAULT_TANGO_TIMING),
    idOf(bodies),
  ].join(";");
  let profile = byKey.get(key);
  if (!profile) {
    profile = [];
    const hold = holdForStyle(figure.style);
    const duration = figureDurationBeats(figure);
    const samples = Math.ceil(duration / PROFILE_STEP - 1e-9);
    for (let i = 0; i <= samples; i++) {
      const beat = Math.min(i * PROFILE_STEP, duration);
      const couple = solveSkeleton(
        poseAtBeat(figure, beat, options),
        bodies,
        hold,
        figureHipLowering(figure, beat, options, bodies),
      );
      profile.push({
        lead: { ...couple.lead.kneeSwing },
        follow: { ...couple.follow.kneeSwing },
      });
    }
    byKey.set(key, profile);
  }
  return profile;
}

/** How much of a swing `distance` beats away counts now. */
function weight(distance: number): number {
  const u = Math.abs(distance) / KNEE_EASING_WINDOW;
  return u >= 1 ? 0 : Math.cos((u * Math.PI) / 2) ** 2;
}

function swingsAt(
  placed: readonly { figure: Figure; start: number }[],
  beat: number,
  options: PoseOptions,
  bodies: Record<Partner, BodyProportions>,
): Swings {
  // The strongest nearby swing each way, kept apart so that where a knee
  // swings one way and then the other, the two cancel smoothly instead
  // of the larger flipping sign from one moment to the next.
  const out = { lead: { left: 0, right: 0 }, follow: { left: 0, right: 0 } };
  const back = { lead: { left: 0, right: 0 }, follow: { left: 0, right: 0 } };
  for (const { figure, start } of placed) {
    const duration = figureDurationBeats(figure);
    if (
      start > beat + KNEE_EASING_WINDOW ||
      start + duration < beat - KNEE_EASING_WINDOW
    )
      continue;
    const profile = profileOf(figure, options, bodies);
    const from = Math.max(
      0,
      Math.floor((beat - KNEE_EASING_WINDOW - start) / PROFILE_STEP),
    );
    const to = Math.min(
      profile.length - 1,
      Math.ceil((beat + KNEE_EASING_WINDOW - start) / PROFILE_STEP),
    );
    for (let i = from; i <= to; i++) {
      const w = weight(start + Math.min(i * PROFILE_STEP, duration) - beat);
      if (w <= 0) continue;
      for (const [partner, side] of KNEES) {
        const swing = profile[i][partner][side] * w;
        out[partner][side] = Math.max(out[partner][side], swing);
        back[partner][side] = Math.max(back[partner][side], -swing);
      }
    }
  }
  const net = (partner: Partner) => ({
    left: out[partner].left - back[partner].left,
    right: out[partner].right - back[partner].right,
  });
  return { lead: net("lead"), follow: net("follow") };
}

/** How far at least each knee swings at `beat` (local) in `figure`
 *  danced on its own, for solveSkeleton. */
export function figureKneeSwings(
  figure: Figure,
  beat: number,
  options: PoseOptions = {},
  bodies: Record<Partner, BodyProportions> = DEFAULT_PROPORTIONS,
): Swings {
  return swingsAt([{ figure, start: 0 }], beat, options, bodies);
}

/** The same at `beat` along a sequence, reaching into the figures either
 *  side of the one playing. */
export function sequenceKneeSwings(
  entries: readonly { figure: Figure }[],
  beat: number,
  options: PoseOptions = {},
  bodies: Record<Partner, BodyProportions> = DEFAULT_PROPORTIONS,
): Swings {
  const spans = sequenceEntrySpans([...entries]);
  return swingsAt(
    entries.map(({ figure }, i) => ({ figure, start: spans[i].startBeat })),
    beat,
    options,
    bodies,
  );
}

/** Both dancers' skeletons at `beat` (local) in `figure` danced on its
 *  own, in its style's hold, with the hips' lowering and the knees'
 *  swing eased over time: what the 3D view draws for that figure. */
export function figureSkeletonAt(
  figure: Figure,
  beat: number,
  options: PoseOptions = {},
  bodies: Record<Partner, BodyProportions> = DEFAULT_PROPORTIONS,
): CoupleSkeleton {
  return solveSkeleton(
    poseAtBeat(figure, beat, options),
    bodies,
    holdForStyle(figure.style),
    figureHipLowering(figure, beat, options, bodies),
    figureKneeSwings(figure, beat, options, bodies),
  );
}
