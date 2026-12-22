/**
 * The checks defineFigure runs on a figure's whole movement: the hold
 * after every row, the feet (crossed feet, own feet, partner spacing)
 * sampled through the figure, and expectEnd.
 */

import { applyTransform } from "../floor.mts";
import {
  FOOTPRINT_LENGTH,
  FOOTPRINT_WIDTH,
  figureDurationBeats,
  footprintGap,
  footTravelSpans,
  poseAtBeat,
} from "../fold.mts";
import {
  headingToUnitVector,
  normalizeDegrees,
  rotatePoint,
  subPoints,
} from "../heading.mts";
import { chestFacing, footHeading } from "../pose.mts";
import type { Point2D, Pose } from "../pose.mts";
import type { Figure, Foot, Partner } from "../step.mts";
import { bodyPosition } from "../weight.mts";
import { FigureError } from "./definition.mts";
import type { ExpectedEnd, FootCheck, StepRow } from "./definition.mts";
import { turnDegrees } from "./moves.mts";
import {
  FOOT,
  HOLD_SHAPES,
  OTHER,
  CLOSER_HOLD_SHARES,
  PIVOT_DISTANCE_SHARE,
  stancePose,
  WING_FINISH,
} from "./stances.mts";
import type { HoldKind } from "./stances.mts";

/**
 * The hold positions checkHold recognises in a hold of the given kind,
 * as where the follow's centre of weight is from the lead's
 * (centerOfWeight) and how she faces relative to him, at the end of a
 * row:
 * - closed hold: facing him (follow's facing minus lead's = 180), the
 *   hold's `offset` to his right and `distance` in front, in his facing
 *   (in ballroom tango, where the closed stance is measured from the
 *   drawn-back feet, that's where she is while each stands on that foot);
 * - promenade: the V (270, as the promenade stances have it: him 315,
 *   her 225), measured in the closed hold the couple opened from (his
 *   facing + 45): `offset` to the right and `promenadeDistance` + 0.15
 *   in front.
 *   In the standard hold the promenade stances put the weighted feet
 *   0.40 to 0.68 in front in that frame (tango promenade, promenade
 *   apart, crossed promenade), so the middle of that range is used.
 * - narrow promenade (tango hold only): "narrow tango promenade", closer
 *   to closed than the book's V (see NARROW_TANGO_PROMENADE_HALF_ANGLE),
 *   with her facing and spot taken from that stance's chests and the
 *   middles of each partner's two feet (so it doesn't favour either
 *   foot's weight), in his chest's facing. It has its own reference as
 *   its V is too far from the promenade's for that one's tolerance.
 */
function midpoint(a: Point2D, b: Point2D): Point2D {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function holdPositions(hold: HoldKind): {
  name: string;
  /** The follow's facing minus the lead's, degrees. */
  facing: number;
  /** Turn from the lead's facing to the frame `at` is measured in. */
  frame: number;
  at: Point2D;
}[] {
  const { offset, distance, promenadeDistance } = HOLD_SHAPES[hold];
  const narrow = stancePose(
    "narrow tango promenade",
    { lead: "right", follow: "left" },
    hold,
  );
  return [
    {
      name: "closed hold",
      facing: 180,
      frame: 0,
      at: { x: offset, y: distance },
    },
    {
      name: "promenade",
      facing: 270,
      frame: 45,
      at: { x: offset, y: promenadeDistance + 0.15 },
    },
    // Only ballroom tango has the narrow tango promenade.
    ...(hold === "tango"
      ? [
          {
            name: "narrow promenade",
            facing: normalizeDegrees(
              chestFacing(narrow.follow) - chestFacing(narrow.lead),
            ),
            frame: 0,
            at: rotatePoint(
              subPoints(
                midpoint(
                  narrow.follow.left.position,
                  narrow.follow.right.position,
                ),
                midpoint(narrow.lead.left.position, narrow.lead.right.position),
              ),
              -chestFacing(narrow.lead),
            ),
          },
        ]
      : []),
  ];
}

/** How far the follow's horizontal body position may be from a hold position at
 *  the end of a row, in metres, and how far her facing may be from it,
 *  in degrees. Provisional judgement calls (2026-11-17): loose enough
 *  for the promenade stances' range and the Open Natural Turn's opening
 *  out of promenade on count 1, tight enough to catch a partner left
 *  20-30 cm out of place. */
export const HOLD_TOLERANCE = 0.2;
export const HOLD_FACING_TOLERANCE = 30;

/**
 * The "hold" check: at the end of every row, once all of its steps have
 * finished, the partners must be in a recognised hold position. Unmarked
 * rows use holdPositions; an explicit row hold selects its own reference
 * with the same tolerances, without granting it to other rows, and a
 * transition row is checked as lying between the holds either side of it
 * (see below). The model has no arms, so this stands in for them:
 * it catches a figure whose separately written steps leave one partner
 * out of reach of the other mid-figure. Mirrored (`both`) steps keep the
 * hold by construction, so in practice it checks `lead`/`follow` rows.
 * Before a turning mirrored close it checks against the hold the turn
 * finishes in (`carriedTurn`, one entry per row, in degrees).
 * Compare bodyPosition, including any authored pelvis offset, rather than
 * the feet: supporting feet can open a channel while the hips stay close.
 * Facings are the upper bodies' (chestFacing), since the hold is taken
 * with the arms and shoulders: a dancer whose hips turn away along the
 * line of travel ("chest") keeps the hold with the chest.
 * Added 2026-11-17 (owner's request); body shaping added 2026-11-18.
 */
export function checkHold(
  name: string,
  figure: Figure,
  rowEnds: Map<number, number>,
  carriedTurn: readonly number[],
  rowHolds: readonly StepRow["hold"][],
  hold: HoldKind = "standard",
): void {
  const positions = holdPositions(hold);
  const { offset, distance } = HOLD_SHAPES[hold];
  type Reference = (typeof positions)[number];
  /** Her body and facing relative to his after a row: `at` in his
   *  upper body's frame (including any carried turn), `facing` her upper
   *  body's facing minus his. */
  const relative = (row: number, beat: number) => {
    const pose = poseAtBeat(figure, beat);
    const lead = bodyPosition(pose.lead);
    const follow = bodyPosition(pose.follow);
    return {
      pose,
      at: rotatePoint(
        subPoints(follow, lead),
        -(chestFacing(pose.lead) + (carriedTurn[row] ?? 0)),
      ),
      facing: normalizeDegrees(
        chestFacing(pose.follow) - chestFacing(pose.lead),
      ),
    };
  };
  /** Where a hold puts her in his frame. */
  const spot = (reference: Reference) =>
    rotatePoint(reference.at, reference.frame);
  /** The holds a row is checked against: its named hold alone, else
   *  closed hold and promenade (plus contact promenade for a shaped body).
   *  An explicitly shaped body may keep close promenade contact while the
   *  supporting feet open a passing channel: this provisional 27 cm centre
   *  separation accounts for hip widths. */
  const referencesFor = (named: StepRow["hold"], pose: Pose): Reference[] =>
    named === "opposed promenade"
      ? [
          {
            name: "opposed promenade",
            facing: 180,
            frame: 0,
            at: { x: 0.35, y: 0.1 },
          },
        ]
      : named === "outside partner, left"
        ? [
            {
              name: named,
              facing: 180,
              frame: 0,
              // Each stands on one foot there (him right, her left), so
              // the bodies are over those feet.
              at: subPoints(WING_FINISH.follow.left, WING_FINISH.lead.right),
            },
          ]
        : named === "closed, follow turned 1/8 right"
          ? [{ ...positions[0], name: named, facing: 225 }]
          : named === "oversway"
            ? // Closed hold, seen from his body turned a quarter to his
              // left (the class Oversway): she is where closed hold puts
              // her, so in his turned frame at his right side, facing his
              // right side.
              [{ ...positions[0], name: named, facing: 270, frame: 90 }]
            : named === "pivot" ||
                named === "closed, mid" ||
                named === "closed, near"
              ? [
                  {
                    ...positions[0],
                    name: named,
                    at: {
                      x: offset,
                      y:
                        distance *
                        (named === "pivot"
                          ? PIVOT_DISTANCE_SHARE
                          : CLOSER_HOLD_SHARES[named]),
                    },
                  },
                ]
              : pose.lead.bodyOffset || pose.follow.bodyOffset
                ? [
                    ...positions,
                    {
                      name: "contact promenade",
                      facing: 270,
                      frame: 45,
                      at: { x: offset, y: distance - 0.13 },
                    },
                  ]
                : positions;
  /** Smallest angle between two facings, 0-180. */
  const apart = (a: number, b: number) =>
    Math.abs(normalizeDegrees(a - b + 180) - 180);

  const rows = [...rowEnds].sort((a, b) => a[0] - b[0]);
  const inBeat = (beat: number) => Math.ceil(beat - 1e-9);
  /** The first row checked in hold that ends after a transition and
   *  within its beat. */
  const nextHeld = (beat: number) =>
    rows.find(
      ([other, end]) =>
        rowHolds[other] !== "transition" &&
        end > beat + 1e-9 &&
        end <= inBeat(beat) + 1e-9,
    );
  for (const [row, beat] of rows) {
    if (rowHolds[row] === "transition" && !nextHeld(beat)) {
      throw new FigureError(
        `${name}: after step ${row + 1} (beat ${Number((beat + 1).toFixed(3))}) is marked as a transition, but no row ending later in the same beat is checked in hold; a transition must lead into a hold before the beat ends`,
      );
    }
  }
  // The hold each checked row ends in (the nearest that passes), so a
  // transition can be checked against the holds either side of it.
  const ended = new Map<number, Reference>();
  const start = relative(rows[0]?.[0] ?? 0, 0);
  const startHold = referencesFor(undefined, start.pose)
    .map((reference) => ({
      reference,
      off: Math.hypot(
        start.at.x - spot(reference).x,
        start.at.y - spot(reference).y,
      ),
      turnedBy: apart(start.facing, reference.facing),
    }))
    .sort((a, b) => a.turnedBy - b.turnedBy || a.off - b.off)[0]?.reference;
  for (const [row, beat] of rows) {
    if (rowHolds[row] === "transition") continue;
    const { pose, at, facing } = relative(row, beat);
    // Before a turning close the feet are already placed for the whole
    // turn while the bodies are still on their way round (carriedTurn in
    // defineFigure), so the hold to check is the one the turn finishes in.
    const misses = referencesFor(rowHolds[row], pose).map((reference) => {
      const expected = spot(reference);
      return {
        reference,
        turnedBy: apart(facing, reference.facing),
        distance: Math.hypot(at.x - expected.x, at.y - expected.y),
      };
    });
    const passing = misses
      .filter(
        ({ turnedBy, distance }) =>
          turnedBy <= HOLD_FACING_TOLERANCE + 1e-9 &&
          distance <= HOLD_TOLERANCE + 1e-9,
      )
      // The closest facing first: the book's promenade V passes for the
      // narrow promenade too (60° and 90° are within the tolerance).
      .sort((a, b) => a.turnedBy - b.turnedBy || a.distance - b.distance);
    if (passing.length > 0) {
      ended.set(row, passing[0].reference);
      continue;
    }
    const nearest = misses.reduce((best, miss) =>
      miss.turnedBy < best.turnedBy ? miss : best,
    );
    throw new FigureError(
      `${name}: after step ${row + 1} (beat ${Number((beat + 1).toFixed(3))}) the partners aren't in hold: the nearest is ${nearest.reference.name}, but the follow is ${nearest.distance.toFixed(2)} from where it puts her (at most ${HOLD_TOLERANCE}) and her facing is ${nearest.turnedBy.toFixed(0)}° off (at most ${HOLD_FACING_TOLERANCE}°)`,
    );
  }

  // A transition row (`"hold": "transition"`) is a moment between two
  // holds within one beat, such as stepping onto the promenade spot just
  // before swivelling into promenade. Its end is checked against the holds
  // either side of it: her body within the usual tolerance of the straight
  // line between where those holds put her, and her facing within the
  // usual tolerance of the shorter turn between their facings. A row ending
  // later in the same beat must be checked in hold, so every beat still
  // ends in a recognised hold.
  for (const [row, beat] of rows) {
    if (rowHolds[row] !== "transition") continue;
    const at = `after step ${row + 1} (beat ${Number((beat + 1).toFixed(3))})`;
    const next = nextHeld(beat);
    if (!next) continue;
    const before = rows
      .filter(([other, end]) => ended.has(other) && end < beat - 1e-9)
      .at(-1);
    const from = before ? ended.get(before[0]) : startHold;
    const to = ended.get(next[0]);
    if (!from || !to) continue;
    const here = relative(row, beat);
    const a = spot(from);
    const b = spot(to);
    const ab = subPoints(b, a);
    const along = Math.max(
      0,
      Math.min(
        1,
        ((here.at.x - a.x) * ab.x + (here.at.y - a.y) * ab.y) /
          Math.max(ab.x * ab.x + ab.y * ab.y, 1e-12),
      ),
    );
    const off = Math.hypot(
      here.at.x - (a.x + along * ab.x),
      here.at.y - (a.y + along * ab.y),
    );
    // Her facing measured from the earlier hold's, along the shorter turn
    // to the later hold's: it must lie on that turn, give or take the
    // usual tolerance.
    const turn = normalizeDegrees(to.facing - from.facing + 180) - 180;
    const turned = normalizeDegrees(here.facing - from.facing + 180) - 180;
    const onTurn =
      turned >= Math.min(0, turn) - 1e-9 && turned <= Math.max(0, turn) + 1e-9;
    const outside = onTurn
      ? 0
      : Math.min(
          apart(here.facing, from.facing),
          apart(here.facing, to.facing),
        );
    if (off > HOLD_TOLERANCE + 1e-9 || outside > HOLD_FACING_TOLERANCE + 1e-9) {
      throw new FigureError(
        `${name}: ${at} the partners aren't between ${from.name} and ${to.name}: the follow is ${off.toFixed(2)} from the line between where they put her (at most ${HOLD_TOLERANCE}) and her facing is ${outside.toFixed(0)}° outside the turn between them (at most ${HOLD_FACING_TOLERANCE}°)`,
      );
    }
  }
}

/** How far (metres) the left foot may stray to the right of the right
 *  foot, across the dancer's facing, before the feet count as crossed. */
const CROSSED_FEET_TOLERANCE = 0.02;

/** How far a dancer's footprints may overlap before the "own feet"
 *  check fails, in metres: a few millimetres, for the footprint being
 *  only close to a real foot's outline. Provisional (2026-11-17). */
const OWN_FEET_TOLERANCE = 0.005;

/** How far a lead's footprint and a follow's footprint may overlap, in
 *  metres, as for a dancer's own feet: a few millimetres, for the
 *  footprint being only close to a real foot's outline. Feet may pass
 *  side by side or interlock, as walking in the offset hold puts his
 *  foot between hers, but not stand on each other. Provisional. */
export const PARTNER_FEET_TOLERANCE = 0.005;

/** How finely checkFeet samples a figure, in beats. */
const FOOT_CHECK_STEP = 1 / 16;

/**
 * Two checks on the whole of a figure's movement, not just its end,
 * sampled every FOOT_CHECK_STEP beats and at every step's end:
 *
 * - Crossed feet: in each dancer's own frame, the left foot stays to the
 *   left of the right foot (owner's rule, 2026-11-16). Crossing is only
 *   allowed during a step marked `cross: true` and afterwards until the
 *   feet uncross, or from the start of a figure that starts crossed
 *   ("crossed promenade") until they first uncross. A foot that sets off
  early belongs to its own step from then (footTravelSpans), so a
  crossing it starts before its count needs that step's `cross`.
 * - Legs passing through each other (part of the "crossed feet" check):
 *   while the feet are crossed, whichever foot is in front stays in
 *   front, so they uncross the way they crossed. Crossed feet mean
 *   crossed legs; if the foot that was behind came out in front, its
 *   leg would have gone through the other one. Added 2026-11-17 after
 *   the Open Natural Turn's left foot uncrossed in front of a right foot
 *   that had crossed in front of it. "In front" is along the dancer's
 *   facing, and only counts once the feet are more than
 *   CROSSED_FEET_TOLERANCE apart that way, so feet crossing level with
 *   each other don't flip it on rounding.
 * - Partner spacing: no lead footprint overlaps a follow footprint by
 *   more than PARTNER_FEET_TOLERANCE, so neither steps on the other.
 *
 * Steps index `marks` in the figure's step order (the order defineFigure
 * produced them in).
 */
export function checkFeet(
  name: string,
  figure: Figure,
  marks: { cross: boolean; where: string }[],
  startsCrossed: boolean,
  skip: Set<FootCheck>,
): void {
  const duration = figureDurationBeats(figure);
  const beats = new Set<number>();
  for (let beat = 0; beat <= duration + 1e-9; beat += FOOT_CHECK_STEP) {
    beats.add(Math.min(beat, duration));
  }
  for (const step of figure.steps) beats.add(step.beat - 1 + step.duration);
  const ordered = [...beats].sort((a, b) => a - b);
  const spans = footTravelSpans(figure);

  const allowed: Record<Partner, boolean> = {
    lead: startsCrossed,
    follow: startsCrossed,
  };
  // While a partner's feet are crossed: the foot found in front since
  // they crossed (null until one is clearly in front, or while
  // uncrossed).
  const inFront: Record<Partner, Foot | null> = { lead: null, follow: null };
  for (const beat of ordered) {
    const pose = poseAtBeat(figure, beat);
    for (const partner of ["lead", "follow"] as const) {
      // This partner's step under way at `beat` (or just finished). A
      // foot that has set off early (footTravelSpans) belongs to its
      // own next step from then on, so that step's marks apply.
      const early = figure.steps.findIndex(
        (step, index) =>
          step.partner === partner &&
          spans[index].from <= beat + 1e-9 &&
          beat < step.beat - 1 - 1e-9,
      );
      const current =
        early >= 0
          ? early
          : figure.steps.findIndex(
              (step) =>
                step.partner === partner &&
                step.beat - 1 <= beat + 1e-9 &&
                beat <= step.beat - 1 + step.duration + 1e-9,
            );
      const crossing = current >= 0 && marks[current].cross;
      if (crossing) allowed[partner] = true;

      const { left, right, orientation } = pose[partner];
      const across = subPoints(left.position, right.position);
      const toTheRight =
        across.x * headingToUnitVector(orientation + 90).x +
        across.y * headingToUnitVector(orientation + 90).y;
      const where = current >= 0 ? ` (${marks[current].where})` : "";
      // "own feet": a dancer's two feet, drawn as footprints, may not
      // overlap, except while they're crossed on purpose (a step with
      // `cross`, until they uncross), when one passes over or behind
      // the other off the floor. The crossed-feet check below compares
      // only the feet's middles, so without this a foot could land on
      // top of the other, or its toes swing into it, unnoticed.
      if (
        !skip.has("own feet") &&
        !(allowed[partner] && toTheRight > CROSSED_FEET_TOLERANCE) &&
        !crossing
      ) {
        const gap = footprintGap(
          left.position,
          footHeading(pose[partner], "left"),
          right.position,
          footHeading(pose[partner], "right"),
        );
        if (gap < -OWN_FEET_TOLERANCE) {
          throw new FigureError(
            `${name}: at beat ${Number((beat + 1).toFixed(3))}${where} the ${partner}'s feet overlap by ${(-gap).toFixed(3)} (feet drawn ${FOOTPRINT_LENGTH} long and ${FOOTPRINT_WIDTH} wide), so one would stand on the other or the legs would pass through each other`,
          );
        }
      }
      if (toTheRight <= CROSSED_FEET_TOLERANCE) {
        if (!crossing) allowed[partner] = false;
        inFront[partner] = null;
        continue;
      }
      if (skip.has("crossed feet")) continue;
      if (!allowed[partner]) {
        throw new FigureError(
          `${name}: at beat ${Number((beat + 1).toFixed(3))}${where} the ${partner}'s left foot is ${toTheRight.toFixed(2)} to the right of the right foot, so the feet are crossed. If that's meant, add "cross": true to the step that crosses them`,
        );
      }
      const ahead =
        across.x * headingToUnitVector(orientation).x +
        across.y * headingToUnitVector(orientation).y;
      if (Math.abs(ahead) <= CROSSED_FEET_TOLERANCE) continue;
      const front: Foot = ahead > 0 ? "left" : "right";
      if (inFront[partner] === null) {
        inFront[partner] = front;
      } else if (inFront[partner] !== front) {
        throw new FigureError(
          `${name}: at beat ${Number((beat + 1).toFixed(3))}${where} the ${partner}'s ${front} foot has come out in front of the ${OTHER[front]} while the feet are still crossed, so the legs would pass through each other. Feet uncross the way they crossed: if the ${front} foot crossed behind, take it round the back (\`path: "around the back"\`)`,
        );
      }
    }

    if (skip.has("partner spacing")) continue;
    for (const leadFoot of ["left", "right"] as const) {
      for (const followFoot of ["left", "right"] as const) {
        const gap = footprintGap(
          pose.lead[leadFoot].position,
          footHeading(pose.lead, leadFoot),
          pose.follow[followFoot].position,
          footHeading(pose.follow, followFoot),
        );
        if (gap < -PARTNER_FEET_TOLERANCE) {
          throw new FigureError(
            `${name}: at beat ${Number((beat + 1).toFixed(3))} the lead's ${leadFoot} foot and the follow's ${followFoot} foot overlap by ${(-gap * 100).toFixed(1)} cm (at most ${PARTNER_FEET_TOLERANCE * 100} cm), so one would tread on the other`,
          );
        }
      }
    }
  }
}

/** Matching tolerance for expectEnd: 1 mm, enough for rounded values. */
const POSITION_TOLERANCE = 1e-3;
const ANGLE_TOLERANCE = 1e-6;

export function checkExpectedEnd(
  name: string,
  expected: ExpectedEnd,
  actual: Pose,
  hold: HoldKind = "standard",
): void {
  const problems: string[] = [];
  const feet: [Partner, Foot][] = [
    ["lead", "left"],
    ["lead", "right"],
    ["follow", "left"],
    ["follow", "right"],
  ];
  const fmt = (p: Point2D) => `(${p.x.toFixed(3)}, ${p.y.toFixed(3)})`;
  const angleOff = (a: number, b: number) =>
    Math.abs(normalizeDegrees(a - b + 180) - 180);

  if ("stance" in expected) {
    const leadFoot: Foot = expected.leadStandingOn
      ? FOOT[expected.leadStandingOn]
      : actual.lead.left.weight >= 0.5
        ? "left"
        : "right";
    const target = applyTransform(
      {
        position: {
          x: expected.moved?.right ?? 0,
          y: expected.moved?.forward ?? 0,
        },
        rotation: turnDegrees(expected.turned),
      },
      stancePose(
        expected.stance,
        { lead: leadFoot, follow: OTHER[leadFoot] },
        hold,
      ),
    );
    for (const [partner, foot] of feet) {
      const a = actual[partner][foot].position;
      const e = target[partner][foot].position;
      if (Math.hypot(a.x - e.x, a.y - e.y) > POSITION_TOLERANCE) {
        problems.push(
          `${partner} ${foot} foot ends at ${fmt(a)}, expected ${fmt(e)}`,
        );
      }
      if (
        expected.leadStandingOn &&
        Math.abs(actual[partner][foot].weight - target[partner][foot].weight) >
          1e-9
      ) {
        problems.push(
          `${partner} ${foot} foot ends with weight ${actual[partner][foot].weight}, expected ${target[partner][foot].weight}`,
        );
      }
    }
    for (const partner of ["lead", "follow"] as const) {
      if (
        angleOff(actual[partner].orientation, target[partner].orientation) >
        ANGLE_TOLERANCE
      ) {
        problems.push(
          `${partner} ends facing ${actual[partner].orientation}°, expected ${target[partner].orientation}°`,
        );
      }
    }
  } else {
    for (const [partner, foot] of feet) {
      const [x, y] = expected.feet[partner][foot === "left" ? "L" : "R"];
      const a = actual[partner][foot].position;
      if (Math.hypot(a.x - x, a.y - y) > POSITION_TOLERANCE) {
        problems.push(
          `${partner} ${foot} foot ends at ${fmt(a)}, expected ${fmt({ x, y })}`,
        );
      }
    }
    for (const partner of ["lead", "follow"] as const) {
      const facing = expected.facing?.[partner];
      if (
        facing !== undefined &&
        angleOff(actual[partner].orientation, facing) > ANGLE_TOLERANCE
      ) {
        problems.push(
          `${partner} ends facing ${actual[partner].orientation}°, expected ${normalizeDegrees(facing)}°`,
        );
      }
    }
  }

  if (problems.length > 0) {
    throw new FigureError(
      `${name}: the steps don't end where expectEnd says:\n  ${problems.join("\n  ")}`,
    );
  }
}
