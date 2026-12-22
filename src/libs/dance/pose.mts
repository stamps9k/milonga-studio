import type { Foot, Partner } from "./step.mts";

/**
 * Resolved state of the couple at one instant in time.
 *
 * A DanceStep is a delta: it only says how one foot moved relative to
 * where it already was. It can't by itself say where the couple is,
 * because three of the four feet are just sitting wherever they were
 * last placed. Pose is that resolved snapshot — four foot positions and
 * two frame orientations — and is what the 2D renderer draws, what a
 * Figure's starting stance is expressed as, and what will eventually
 * seed IK targets for the 3D renderer.
 *
 * A Figure is a fold: a starting Pose plus an ordered list of DanceSteps
 * produces a Pose at every beat.
 */

export interface Point2D {
  x: number;
  y: number;
}

/** Resolved state of a single foot at one instant. */
export interface FootState {
  position: Point2D;
  /** 0–1, matching DanceStep.weight. */
  weight: number;
  /** Absolute heading the foot points, in degrees (same convention as
   *  PartnerPose.orientation). Left out when it points the way the body
   *  faces, which is the usual case: read it with footHeading. */
  direction?: number;
  /** How far the foot is tipped as it lands, in degrees: positive lifts
   *  the toes (a heel lead), negative lifts the heel (a toe lead). Only
   *  given partway through a step with footwork (DanceStep.footwork);
   *  left out when the foot is flat, which it always is between steps. */
  pitch?: number;
  /** How far the foot is pointed, in degrees: rolled forward about its
   *  toe tip, the heel raised (DanceStep.pointed). Left out when it isn't
   *  pointed. */
  point?: number;
}

/**
 * How far the upper body leans from upright, in degrees: `forward` tips
 * everything above the hips about the hip joints towards the way the
 * chest faces (negative leans back), and `right` is sway, bending the
 * upper body to the chest's right (negative: left) at the waist and
 * through the ribs, with the hips staying square over the legs
 * (leanUpperBody in body/skeleton.mts). The hips, legs and feet stay
 * where they are; the sway is drawn first, then the forward tip.
 */
export interface UpperBodyLean {
  forward: number;
  right: number;
}

/**
 * How the head is turned and tipped on the neck, in degrees: `turn`
 * clockwise from the way the chest faces (negative turns it to the
 * left, looking over the left shoulder), and `tilt` forward (negative
 * tips it back). The chest, shoulders and arms don't move; only the
 * head does, about the top of the neck (body/skeleton.mts).
 */
export interface HeadPose {
  turn: number;
  tilt: number;
}

/** A head facing the way the chest does, upright on the neck. */
export const HEAD_NEUTRAL: Readonly<HeadPose> = Object.freeze({
  turn: 0,
  tilt: 0,
});

/** No lean: the upper body upright over the hips. */
export const UPRIGHT: Readonly<UpperBodyLean> = Object.freeze({
  forward: 0,
  right: 0,
});

/** Resolved state of a single partner (lead or follow) at one instant. */
export interface PartnerPose {
  left: FootState;
  right: FootState;
  /** Heading of the hips and feet, in degrees — same convention as
   *  DanceStep.orientation. The upper body faces this way too unless
   *  chestTurn turns it (see chestFacing). */
  orientation: number;
  /** How far the chest, shoulders and hold are turned from
   *  `orientation`, in degrees clockwise (DanceStep.chestTurn). Left out
   *  when the upper body faces the way the hips do. */
  chestTurn?: number;
  /** How far the upper body leans from upright (DanceStep.lean). Left
   *  out when it is upright. */
  lean?: UpperBodyLean;
  /** How the head is turned and tipped on the neck (DanceStep.head).
   *  Left out when it faces the way the chest does, upright. */
  head?: HeadPose;
  /** Vertical displacement, matching DanceStep.rise. */
  rise: number;
  /** Horizontal pelvis displacement from the weighted feet, in metres in
   * floor space: the step's bodyOffset, its body arc and, around a
   * swivel on the ball or heel, how far the weight bears from the middle
   * of the feet (poseAtBeat). Optional zero keeps legacy poses
   * unchanged. */
  bodyOffset?: Point2D;
}

/** Fully resolved state of both partners at one instant. */
export type Pose = Record<Partner, PartnerPose>;

/** Which way the chest, shoulders and hold face: the body's facing,
 *  turned by any chestTurn. The hold is taken in this frame. */
export function chestFacing(partner: PartnerPose): number {
  const turned = partner.orientation + (partner.chestTurn ?? 0);
  return ((turned % 360) + 360) % 360;
}

/** Which way a foot points: its own direction, or the body's facing
 *  when it has none. */
export function footHeading(partner: PartnerPose, foot: Foot): number {
  return partner[foot].direction ?? partner.orientation;
}
