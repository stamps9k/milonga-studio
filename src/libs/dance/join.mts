import type { Figure, Foot, Partner } from "./step.mts";
import { HEAD_NEUTRAL, UPRIGHT, type Pose } from "./pose.mts";
import type { FloorTransform, SequenceEntry } from "./sequence.mts";
import { applyTransform, fitTransform } from "./floor.mts";
import { normalizeDegrees } from "./heading.mts";

/**
 * Measures how well one figure follows on from where the couple is: the
 * previous figure's resolved endPose. It places the next figure exactly
 * the way the sequence builder does (fitTransform), then reports what
 * still doesn't line up:
 *
 * - foot gap: how far any foot would have to jump between where the
 *   previous figure left it and where the next figure starts it;
 * - facing change: how far either partner's frame would snap round at
 *   the join (the lead's is 0 by construction, since fitTransform aligns
 *   it; the follow's can differ, as after the Ocho);
 * - chest change: how far either partner's upper body would snap round
 *   from the hips (PartnerPose.chestTurn), when one figure ends with the
 *   chest turned differently from how the next starts it;
 * - lean change: how far either partner's upper body would snap to a
 *   different lean (PartnerPose.lean), beyond JOIN_LEAN_TOLERANCE;
 * - head change: how far either partner's head would snap round or tip
 *   (PartnerPose.head), beyond JOIN_FACING_TOLERANCE;
 * - weighted foot: the next figure's first travelling step for a partner
 *   moves a fully loaded foot, after accounting for any explicit stationary
 *   weight changes before it. A dancer must release support before travelling;
 * - weight change: the next figure starts with a partner standing on the
 *   other foot, which would snap the body across to it. Reported only
 *   where the weighted-foot check hasn't already found the same mismatch,
 *   so it is the one that catches figures that start with a step on the
 *   spot (a weight change danced onto the foot already stood on).
 *
 * This is the "these two figures don't connect cleanly" signal that
 * fitTransform's docs point at. It is measurement only: nothing here
 * stops a join from being used. The UI decides what to do with it.
 */

/** Largest foot gap, in metres, still treated as a clean join.
 *  Provisional: 5 cm, enough to absorb
 *  hand-typed rounding while still flagging real stance mismatches,
 *  which start at about 15 cm in the seed data. */
export const JOIN_FOOT_GAP_TOLERANCE = 0.05;

/** Largest change in a partner's facing, in degrees, still treated as a
 *  clean join. Provisional: small enough to flag a visible snap, large
 *  enough to ignore rounding in hand-typed orientations. */
export const JOIN_FACING_TOLERANCE = 10;

/** Largest change in a partner's lean, in degrees, still treated as a
 *  clean join. Provisional: leans are a few degrees to a few tens, so
 *  this is tighter than the facing's. */
export const JOIN_LEAN_TOLERANCE = 3;

/** Largest change in the share of a partner's weight on a foot, 0 to 1,
 *  still treated as a clean join. The body stands over the weight, so with
 *  the feet 20 cm apart a tenth moves it 2 cm. Provisional. */
export const JOIN_WEIGHT_TOLERANCE = 0.1;

/** One way a join fails to line up. */
export type JoinIssue =
  | {
      kind: "foot-gap";
      partner: Partner;
      foot: Foot;
      /** Distance in metres. */
      distance: number;
    }
  | {
      kind: "facing-change";
      partner: Partner;
      /** Signed turn in degrees, in (-180, 180]; positive is clockwise. */
      degrees: number;
    }
  | {
      kind: "chest-change";
      partner: Partner;
      /** Signed turn of the upper body from the hips, in degrees, in
       *  (-180, 180]; positive is clockwise. */
      degrees: number;
    }
  | {
      kind: "lean-change";
      partner: Partner;
      /** How far the upper body would tip, in degrees: the angle between
       *  the two leans (each a rotation vector, UpperBodyLean). */
      degrees: number;
    }
  | {
      kind: "head-change";
      partner: Partner;
      /** How far the head would snap, in degrees: the larger of the
       *  change in its turn and the change in its tilt. */
      degrees: number;
    }
  | {
      kind: "weighted-foot";
      partner: Partner;
      /** The foot the next figure moves first, which carries all of the
       *  partner's weight at the join. */
      foot: Foot;
    }
  | {
      kind: "weight-change";
      partner: Partner;
      /** The foot the next figure starts with more weight on than the
       *  previous one left there. */
      foot: Foot;
    };

export interface JoinAssessment {
  /** Where the next figure is placed -- the same transform the sequence
   *  builder would use. */
  transform: FloorTransform;
  /** The largest distance any foot jumps at the join, in metres. */
  maxFootGap: number;
  /** Signed facing change per partner at the join, in degrees. */
  facingChange: Record<Partner, number>;
  /** Everything over tolerance, in a stable order: foot gaps (lead then
   *  follow, left then right), facing changes, then weight. */
  issues: JoinIssue[];
  /** True when there are no issues. */
  fits: boolean;
}

const PARTNERS: readonly Partner[] = ["lead", "follow"];
const FEET: readonly Foot[] = ["left", "right"];

/** Signed shortest turn from `from` to `to`, in (-180, 180]. */
function signedTurn(from: number, to: number): number {
  const turn = normalizeDegrees(to - from);
  return turn > 180 ? turn - 360 : turn;
}

/** The first travelling step and its actual support weight, after any
 * preceding stationary weight changes. A recovery may replace weight before
 * moving the formerly loaded foot; judging only the boundary weights would
 * incorrectly reject that legal transition. Airborne actions do not transfer
 * support. Later travelling steps remain the figure's own authoring checks. */
function firstTravelSupport(
  figure: Figure,
  partner: Partner,
  previous: Pose[Partner],
) {
  const weights = { left: previous.left.weight, right: previous.right.weight };
  const steps = [...figure.steps]
    .filter((step) => step.partner === partner)
    .sort((a, b) => a.beat - b.beat);
  for (const step of steps) {
    if (step.contact !== "floor") continue;
    if (step.movement.type === "arc" || step.movement.distance > 0) {
      return { step, weight: weights[step.foot] };
    }
    weights[step.foot] = step.weight;
    weights[step.foot === "left" ? "right" : "left"] = 1 - step.weight;
  }
}

/**
 * Assesses placing `next` after a figure that ended at `previousEnd`
 * (already placed on the floor, i.e. a SequenceEntry's resolvedEndPose).
 */
export function assessJoin(previousEnd: Pose, next: Figure): JoinAssessment {
  const transform = fitTransform(next.startPose, previousEnd);
  const placedStart = applyTransform(transform, next.startPose);
  const issues: JoinIssue[] = [];

  let maxFootGap = 0;
  for (const partner of PARTNERS) {
    for (const foot of FEET) {
      const from = previousEnd[partner][foot].position;
      const to = placedStart[partner][foot].position;
      const distance = Math.hypot(to.x - from.x, to.y - from.y);
      maxFootGap = Math.max(maxFootGap, distance);
      if (distance > JOIN_FOOT_GAP_TOLERANCE) {
        issues.push({ kind: "foot-gap", partner, foot, distance });
      }
    }
  }

  const facingChange = {} as Record<Partner, number>;
  for (const partner of PARTNERS) {
    const degrees = signedTurn(
      previousEnd[partner].orientation,
      placedStart[partner].orientation,
    );
    facingChange[partner] = degrees;
    if (Math.abs(degrees) > JOIN_FACING_TOLERANCE) {
      issues.push({ kind: "facing-change", partner, degrees });
    }
    // The chest turn is measured from the hips, so placing the figure
    // on the floor doesn't change it.
    const chest = signedTurn(
      previousEnd[partner].chestTurn ?? 0,
      placedStart[partner].chestTurn ?? 0,
    );
    if (Math.abs(chest) > JOIN_FACING_TOLERANCE) {
      issues.push({ kind: "chest-change", partner, degrees: chest });
    }
    const before = previousEnd[partner].lean ?? UPRIGHT,
      after = placedStart[partner].lean ?? UPRIGHT;
    const tip = Math.hypot(
      after.forward - before.forward,
      after.right - before.right,
    );
    if (tip > JOIN_LEAN_TOLERANCE) {
      issues.push({ kind: "lean-change", partner, degrees: tip });
    }
    const headBefore = previousEnd[partner].head ?? HEAD_NEUTRAL,
      headAfter = placedStart[partner].head ?? HEAD_NEUTRAL;
    const snap = Math.max(
      Math.abs(headAfter.turn - headBefore.turn),
      Math.abs(headAfter.tilt - headBefore.tilt),
    );
    if (snap > JOIN_FACING_TOLERANCE) {
      issues.push({ kind: "head-change", partner, degrees: snap });
    }
  }

  // Judged against the weights where the previous figure actually left
  // the couple, not against next.startPose's weights: the question is
  // whether its first travelling step can be taken after any explicitly
  // authored stationary recovery/weight changes.
  // Provisional rule (the same one test/db/seed.test.mts applies within
  // figures): a travelling step needs a foot that isn't carrying all of
  // the partner's weight.
  for (const partner of PARTNERS) {
    const travel = firstTravelSupport(next, partner, previousEnd[partner]);
    if (travel && travel.weight >= 1 - 1e-9) {
      issues.push({ kind: "weighted-foot", partner, foot: travel.step.foot });
      continue;
    }
    const ontoLeft =
      placedStart[partner].left.weight - previousEnd[partner].left.weight;
    if (Math.abs(ontoLeft) > JOIN_WEIGHT_TOLERANCE) {
      issues.push({
        kind: "weight-change",
        partner,
        foot: ontoLeft > 0 ? "left" : "right",
      });
    }
  }

  return {
    transform,
    maxFootGap,
    facingChange,
    issues,
    fits: issues.length === 0,
  };
}

/**
 * Assesses every join in a sequence: element `i` describes how entry
 * `i` follows entry `i - 1`, and element 0 is null because the first
 * entry has nothing before it. Uses each previous entry's cached
 * resolvedEndPose, i.e. where the couple actually is on the floor.
 */
export function assessSequenceJoins(
  entries: SequenceEntry[],
): (JoinAssessment | null)[] {
  return entries.map((entry, index) =>
    index === 0
      ? null
      : assessJoin(entries[index - 1].resolvedEndPose, entry.figure),
  );
}
