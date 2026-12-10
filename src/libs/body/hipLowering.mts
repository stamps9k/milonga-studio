import {
  DEFAULT_TANGO_TIMING,
  figureDurationBeats,
  poseAtBeat,
  sequenceEntrySpans,
  tangoTimingKey,
  type PoseOptions,
} from "../dance/fold.mts";
import { holdForStyle } from "../dance/authoring.mts";
import type { Figure, Partner } from "../dance/step.mts";
import { DEFAULT_PROPORTIONS, type BodyProportions } from "./proportions.mts";
import { solveSkeleton, type CoupleSkeleton } from "./skeleton.mts";

/**
 * Spreading the hips' lowering over time.
 *
 * On its own, solveSkeleton lowers a dancer's hips only as far as their
 * legs need at that instant to reach their feet (PartnerSkeleton.hipDrop).
 * A long stride or a foot passing wide needs that only for a moment,
 * which alone would make a sharp dip a tenth of a beat wide; a dancer
 * bends the knees into a long step and recovers out of it.
 * So here each dancer's hips sit at least as low as their legs need at
 * any time within HIP_LOWERING_WINDOW beats either side, weighted by how
 * near that time is (a cos² bump: the full lowering at that time, none at
 * the window's edge). The hips then start to lower before a leg needs it
 * and rise again after, in a smooth curve, never higher than the legs
 * allow and never lower than the deepest lowering a leg needs nearby, so
 * the most a figure lowers the hips is unchanged.
 *
 * The lowering a figure's legs need is sampled every PROFILE_STEP beats
 * and kept per figure, playback options and body proportions; across a
 * sequence the window reaches into the figures either side, so a dip at
 * the end of one figure carries into the next.
 */

/** How far either side of a moment its lowering spreads, in beats.
 *  Provisional: the owner's choice, as closest to how a dancer flexes
 *  into a step; narrower windows smooth the dips far less. */
export const HIP_LOWERING_WINDOW = 1 / 4;

/** How often the lowering a figure's legs need is sampled, in beats. */
const PROFILE_STEP = 1 / 64;

/** The lowering a figure's legs need, every PROFILE_STEP beats from its
 *  start (the last sample at its end). */
type Profile = Record<Partner, number[]>;

const profiles = new WeakMap<Figure, Map<string, Profile>>();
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
): Profile {
  let byKey = profiles.get(figure);
  if (!byKey) profiles.set(figure, (byKey = new Map()));
  const key = [
    options.footEasing ? idOf(options.footEasing) : 0,
    tangoTimingKey(options.tangoTiming ?? DEFAULT_TANGO_TIMING),
    idOf(bodies),
  ].join(";");
  let profile = byKey.get(key);
  if (!profile) {
    profile = { lead: [], follow: [] };
    const hold = holdForStyle(figure.style);
    const duration = figureDurationBeats(figure);
    const samples = Math.ceil(duration / PROFILE_STEP - 1e-9);
    for (let i = 0; i <= samples; i++) {
      const beat = Math.min(i * PROFILE_STEP, duration);
      const couple = solveSkeleton(
        poseAtBeat(figure, beat, options),
        bodies,
        hold,
      );
      profile.lead.push(couple.lead.hipDrop);
      profile.follow.push(couple.follow.hipDrop);
    }
    byKey.set(key, profile);
  }
  return profile;
}

/** How much of a lowering `distance` beats away counts now. */
function weight(distance: number): number {
  const u = Math.abs(distance) / HIP_LOWERING_WINDOW;
  return u >= 1 ? 0 : Math.cos((u * Math.PI) / 2) ** 2;
}

/** The figures playing around a moment: each with the beat at which it
 *  starts on the same timeline. */
type Placed = { figure: Figure; start: number };

function loweringAt(
  placed: readonly Placed[],
  beat: number,
  options: PoseOptions,
  bodies: Record<Partner, BodyProportions>,
): Record<Partner, number> {
  const lowering = { lead: 0, follow: 0 };
  for (const { figure, start } of placed) {
    const duration = figureDurationBeats(figure);
    if (
      start > beat + HIP_LOWERING_WINDOW ||
      start + duration < beat - HIP_LOWERING_WINDOW
    )
      continue;
    const profile = profileOf(figure, options, bodies);
    const last = profile.lead.length - 1;
    const from = Math.max(
      0,
      Math.floor((beat - HIP_LOWERING_WINDOW - start) / PROFILE_STEP),
    );
    const to = Math.min(
      last,
      Math.ceil((beat + HIP_LOWERING_WINDOW - start) / PROFILE_STEP),
    );
    for (let i = from; i <= to; i++) {
      const w = weight(start + Math.min(i * PROFILE_STEP, duration) - beat);
      if (w <= 0) continue;
      lowering.lead = Math.max(lowering.lead, profile.lead[i] * w);
      lowering.follow = Math.max(lowering.follow, profile.follow[i] * w);
    }
  }
  return lowering;
}

/** How far each dancer's hips sit below standing height at least, at
 *  `beat` (local) in `figure` danced on its own, for solveSkeleton. */
export function figureHipLowering(
  figure: Figure,
  beat: number,
  options: PoseOptions = {},
  bodies: Record<Partner, BodyProportions> = DEFAULT_PROPORTIONS,
): Record<Partner, number> {
  return loweringAt([{ figure, start: 0 }], beat, options, bodies);
}

/** The same at `beat` along a sequence, reaching into the figures either
 *  side of the one playing. */
export function sequenceHipLowering(
  entries: readonly { figure: Figure }[],
  beat: number,
  options: PoseOptions = {},
  bodies: Record<Partner, BodyProportions> = DEFAULT_PROPORTIONS,
): Record<Partner, number> {
  const spans = sequenceEntrySpans([...entries]);
  return loweringAt(
    entries.map(({ figure }, i) => ({ figure, start: spans[i].startBeat })),
    beat,
    options,
    bodies,
  );
}

/** Both dancers' skeletons at `beat` (local) in `figure` danced on its
 *  own, in its style's hold, with the lowering spread over time: what
 *  the 3D view draws for that figure. */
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
  );
}
