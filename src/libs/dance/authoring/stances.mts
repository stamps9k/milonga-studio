/**
 * Named stances a figure can start or end in, and the measurements
 * behind them: closed hold, the promenades, the contra check and the
 * spin turn's finish.
 * stancePose builds the feet of a stance.
 */

import { addPoints, headingToUnitVector, scalePoint } from "../heading.mts";
import type { Point2D, Pose } from "../pose.mts";
import type { Foot, Partner } from "../step.mts";

/** Distance between a dancer's feet in a normal standing position, in
 *  metres (the working floor unit; see src/libs/dance/AGENTS.md). */
export const STANCE_WIDTH = 0.2;

/** Distance between the lead's and follow's feet front to back in
 *  closed hold. Provisional. */
export const PARTNER_DISTANCE = 0.4;

/**
 * How close the partners come front to back in a pivot, as a share of
 * the hold's closed distance (PARTNER_DISTANCE in standard hold): half. A pivot needs a common
 * turning point under the couple: the dancer going forward places the
 * right heel close to the ball of the partner's left foot, between the
 * partner's feet, so the two pivoting feet sit almost side by side and
 * the bodies, right sides in contact, are much closer than in walking
 * steps. With the ordinary distance the forward partner would have to
 * travel round the other instead of turning on the spot. Provisional:
 * the half is a judgement call, with the hold check's usual tolerance
 * either side. Used by the "pivot" row hold.
 */
export const PIVOT_DISTANCE_SHARE = 0.5;

/**
 * Closed hold with the partners closer front to back than usual, outside
 * a pivot, as shares of the hold's closed distance: "closed, mid" three
 * quarters (30 cm in standard hold) and "closed, near" half (20 cm, as
 * close as a pivot). In real dancing the hold isn't a fixed frame: where
 * the follow crosses in front of the lead while he turns (the Weave from
 * Promenade Position's count 2, where he brings her in line), she comes in
 * close, and the hold eases back out over the next steps. At the ordinary
 * distance she would have to travel round him instead. Provisional: the
 * two levels are a judgement call (owner's suggestion of a few fixed
 * levels rather than a free distance), each with the hold check's usual
 * tolerance either side. Used by the row holds of the same names.
 */
export const CLOSER_HOLD_SHARES = {
  "closed, mid": 0.75,
  "closed, near": 0.5,
} as const;

/**
 * How far the follow stands to the lead's right in closed hold, in
 * metres, measured across his facing between the centres of the two
 * partners' feet. Standard closed hold is offset, each partner a little
 * to the other's right, and "never toes to toes": when the lead walks
 * forward his right foot goes between her feet (owner's request; Smooth
 * and Standard references put it at up to half a body width).
 *
 * Half the stance width is exactly the shift that puts the lead's right
 * foot in line with the gap between her feet, so that's the value used.
 * Ballroom tango uses the same offset (see TANGO_HOLD).
 *
 * The promenade stances keep the same offset in the closed frame they
 * opened from. Because their line of travel runs towards -x, the
 * follow's +x shift puts her slightly behind the lead along the line,
 * as in real promenade (the V's point at his right hip and her left).
 */
export const HOLD_OFFSET = STANCE_WIDTH / 2;

/**
 * The shape of a closed hold on the floor, in metres:
 * - `offset`: how far the follow stands to the lead's right, as
 *   HOLD_OFFSET;
 * - `distance`: how far she stands in front of him, as PARTNER_DISTANCE;
 * - `promenadeDistance`: how far she is from him in the promenade
 *   stances, measured the same way in the closed frame they opened from;
 * - `drawBack`: how far the lead's right foot is drawn back behind his
 *   left in closed position, and the follow's left behind her right (her
 *   right foot is forward, towards him), measured along each dancer's
 *   facing. A close in this hold keeps that stagger (see applyMove).
 *
 * With a stagger the closed stance is measured from the drawn-back
 * feet, the ones the tango figures stand on in closed position: her
 * left foot is `offset` to the right of his right foot and `distance`
 * in front of it, so the bodies keep the hold's spacing while each
 * stands on that foot. Without one (drawBack 0) this is the same as
 * measuring from the middle of the feet.
 */
export interface HoldShape {
  offset: number;
  distance: number;
  promenadeDistance: number;
  drawBack: number;
}

/** Which closed hold a figure dances in: ballroom tango's compact hold,
 *  or the standard one every other style uses (including Argentine
 *  tango, whose figures are written with it). */
export type HoldKind = "standard" | "tango";

/**
 * Ballroom tango's closed hold: more compact than the standard hold,
 * with the lead's right foot drawn slightly back. Owner's choice: 0.35
 * in front (bodies about 0.36 apart, against 0.41 in the standard hold)
 * and a draw-back of 0.08. The offset stays HOLD_OFFSET: real tango's is
 * larger, but with feet STANCE_WIDTH apart her right foot only passes
 * between his feet (a walk, the Back Corté) at an offset up to half the
 * stance width, and a larger one would need every such step angled. The
 * book's toe-level-with-heel draw-back (a whole foot length) would put
 * her right foot on his toes. Provisional: judgement calls the owner
 * agreed from sketches, not measurements.
 */
export const TANGO_HOLD: HoldShape = {
  offset: HOLD_OFFSET,
  distance: 0.35,
  promenadeDistance: 0.38,
  drawBack: 0.08,
};

export const HOLD_SHAPES: Record<HoldKind, HoldShape> = {
  standard: {
    offset: HOLD_OFFSET,
    distance: PARTNER_DISTANCE,
    promenadeDistance: PARTNER_DISTANCE,
    drawBack: 0,
  },
  tango: TANGO_HOLD,
};

/** The hold a figure of `style` dances in: only ballroom tango ("tango")
 *  has its own. */
export function holdForStyle(style: string): HoldKind {
  return style === "tango" ? "tango" : "standard";
}

/** Whether `foot` is the one a hold draws back: the lead's right, the
 *  follow's left. */
export function isDrawnBack(partner: Partner, foot: Foot): boolean {
  return partner === "lead" ? foot === "right" : foot === "left";
}

/**
 * Named positions a figure can start or end in (`start`, and
 * `expectEnd.stance`):
 * - "closed": closed hold. The midpoint of the lead's feet is at the
 *   origin, the lead faces line of dance (0) and the follow faces him
 *   (180), the hold's `distance` in front and `offset` to his right
 *   (see HoldShape; in ballroom tango his right foot and her left are
 *   drawn back).
 * - "crossed promenade": the position a whisk ends in. Each partner has
 *   opened an eighth from closed hold (the lead to his left, the follow
 *   to her right) into a V that opens to the lead's left, and has the
 *   crossing foot (the lead's left, the follow's right) behind the
 *   other one. See crossedPromenadePose for the exact geometry. Named
 *   "crossed" so plain "promenade" stays free for a feet-apart version
 *   (tango's promenade starts differently; owner's decision,
 *   2026-11-16).
 * - "promenade apart": the same V, but with the feet apart, where the
 *   Promenade Chassé ends: each partner's leading foot (the lead's left,
 *   the follow's right) has gone PROMENADE_SIDE_STEP along the line of
 *   travel past where the trailing foot closed. See
 *   promenadeApartPose. Named by the owner (2026-11-16).
 * - "tango promenade": the ballroom tango promenade, where the book's
 *   Progressive Link ends and the Closed Promenade starts. The same V
 *   and frame as the waltz promenades: the lead hasn't turned from
 *   closed position and the follow has turned a quarter to the right.
 *   Each stands on the inside foot (the lead's right, the follow's
 *   left); his left is where it would be in closed position and her
 *   right is still in front of it. See tangoPromenadePose.
 * - "narrow tango promenade": the same tango promenade closer to closed
 *   position, as the owner's class (JDSF) dances it: the hips 120° apart
 *   rather than 90°, and the chests turned further in to 145°. Same
 *   frame and default weights. See NARROW_TANGO_PROMENADE_HALF_ANGLE and
 *   NARROW_TANGO_PROMENADE_CHEST_TURN.
 * - "contra check": the full checked position in the original closed
 *   frame, lead LF / follow RF weighted, with the chests turned 15° left
 *   from square hips (contra body movement), 8 cm lowering, and the
 *   follow leaning back and left with her head turned left and tipped
 *   back. See CONTRA_CHECK_* for the dimensions.
 * - "spin turn finish": where the owner's Underturned Natural Spin Turn
 *   (4–6) ends, so the Reverse Turn (4–6) can start there. Not the book's
 *   standard closed position: the lead stands on his left with his right
 *   forward on a diagonal, and the follow is slightly to his left and
 *   close in front, the slightly open finish the owner dances. See
 *   SPIN_TURN_FINISH. Named by the owner (2026-11-20).
 * - "wing finish": where the book's Wing ends, so a Reverse Turn can
 *   start from it with the lead stepping forward outside partner. The
 *   lead stands on his right with his left closed beside it without
 *   weight, facing 0; the follow faces him outside partner on his left,
 *   standing on her left just outside his left foot, her right foot
 *   crossed behind her left. See WING_FINISH.
 * - "walking stride": the open end of an Argentine tango walking step:
 *   closed hold with the lead's left foot and the follow's right foot
 *   WALKING_STRIDE along his facing, the other feet still where they
 *   were. See WALKING_STRIDE.
 * - "cruzada": the cross of the Argentine tango eight-count basic (count
 *   5): the lead's feet together, standing on his right, and the follow
 *   standing on her left, crossed in front of her right. See CRUZADA.
 */
export type StanceName =
  | "closed"
  | "crossed promenade"
  | "promenade apart"
  | "tango promenade"
  | "narrow tango promenade"
  | "contra check"
  | "spin turn finish"
  | "wing finish"
  | "walking stride"
  | "cruzada";

/** In "crossed promenade", how far the crossing foot is behind the
 *  other foot, and how far across it, in metres, measured in the
 *  opened facing. From the owner's description of the whisk ("toe
 *  just behind the right heel"). */
export const CROSS_BEHIND = 0.25;
export const CROSS_ACROSS = 0.05;

/** In "promenade apart", how far the leading foot is past the trailing
 *  foot along the line of travel, in metres: the chassé's side step.
 *  The owner's side-step size for the waltz figures. */
export const PROMENADE_SIDE_STEP = 0.4;

/** In "promenade apart", how far apart the feet are across the dancer's
 *  facing: the chassé closes to 0.1 rather than STANCE_WIDTH so the
 *  partners' inner feet stay clear of each other. */
export const PROMENADE_CLOSE_WIDTH = 0.1;

/** In "promenade apart", how far each partner has moved out from the
 *  lines they started the chassé on (away from the other), in metres:
 *  the chassé's count 2 lands each leading foot this much wider, which
 *  makes room for the Open Natural Turn's first stride (owner's request,
 *  2026-11-16). The chassé writes it as 0.05 forward and 0.05 outward
 *  in each dancer's opened facing, 0.05 * sqrt 2 across the line. */
export const PROMENADE_SEPARATION = 0.05 * Math.SQRT2;

/** The owner's full contra check, in metres and degrees: how far
 *  the lead's left foot goes forward and inward from closed stance, the
 *  chests' left turn from the hips and the lowering. Shared by Contra Check's end and
 *  its recoveries' start. */
export const CONTRA_CHECK_ADVANCE = 0.5;
export const CONTRA_CHECK_INWARD = 0.14;
export const CONTRA_CHECK_TURN = 15;
export const CONTRA_CHECK_LOWERING = 0.08;
/** The follow's shape at the end of the check, in degrees: her upper
 *  body leaning back from the hips and swaying strongly to the left
 *  (PartnerPose.lean), stretching up and out diagonally rather than
 *  bending straight back,
 *  and her head turned to the left of her chest and tipped back
 *  (PartnerPose.head), looking up and out over her left shoulder. The
 *  shape comes from coaching descriptions and the owner's; the sizes are
 *  provisional judgement calls for the owner's 3D review. */
export const CONTRA_CHECK_LEAN = { back: 8, left: 15 };
/** The lead's small sway to the left in the check, in degrees, as he
 *  supports her (owner, 2026-12-15; the size is provisional). */
export const CONTRA_CHECK_LEAD_SWAY = 5;
export const CONTRA_CHECK_HEAD = { left: 45, back: 10 };

/** "spin turn finish", measured from where the Underturned Natural Spin
 *  Turn (4–6) ends rather than designed, so the numbers aren't round;
 *  they're kept to full precision so the two figures join exactly. In
 *  metres, with the midpoint of the lead's feet at the origin, the lead
 *  facing 0 and the follow facing 180. `body` is each partner's pelvis
 *  offset (bodyOffset) at that moment, kept so the next figure starts
 *  without a jump. If the spin turn's ending changes, measure again. */
export const SPIN_TURN_FINISH = {
  lead: {
    left: { x: -0.1237436867076459, y: -0.1590990257669731 },
    right: { x: 0.1237436867076458, y: 0.159099025766973 },
    body: { x: -0.0892082629963074, y: 0.002392470494365 },
  },
  follow: {
    left: { x: -0.1590990257669732, y: 0.5833630944789014 },
    right: { x: -0.2021602127002605, y: 0.2456859152217565 },
    body: { x: 0.0892082629963074, y: -0.002392470494365 },
  },
} as const;

/** "wing finish", in metres, with the midpoint of the lead's feet at the
 *  origin, the lead facing 0 and the follow facing 180. The lead's feet
 *  are as in closed position (his left closed without weight): as the
 *  book has it and the owner dances it, he doesn't move his left leg out
 *  of her way. The follow stands on her left outside partner on his left,
 *  as the book's Wing ends: her left foot just outside his left foot,
 *  WING_FINISH_OUTSIDE to his left of it (a footprint's width plus a 3 cm
 *  gap), and WING_FINISH_DEPTH in front of his feet (15 cm ahead of his
 *  toes). The owner picked that depth from three drawn (2026-12-17); she
 *  steps across rather than deep into the couple, which keeps her within
 *  reach of his right arm (level with his toes, it can't reach round her).
 *  The hold check needs the row that ends here to name the "outside
 *  partner, left" hold (checks.mts), since she is about 44 cm from where
 *  closed hold puts her. She has walked round him from his right, her
 *  left crossing in front on the Wing's last step, so her free right foot
 *  is crossed behind it the way a whisk crosses it: CROSS_BEHIND behind
 *  her left and CROSS_ACROSS to its left. A figure starting here starts
 *  with her feet crossed (the crossed-feet check carries that in, as from
 *  "crossed promenade"), so her right foot leaves behind her left.
 *  Provisional: the 3 cm gap and the right foot's spot (the book places
 *  only her left foot). */
export const WING_FINISH_OUTSIDE = 0.12;
export const WING_FINISH_DEPTH = 0.28;
const WING_FINISH_FOLLOW_LEFT = {
  x: -STANCE_WIDTH / 2 - WING_FINISH_OUTSIDE,
  y: WING_FINISH_DEPTH,
};
export const WING_FINISH = {
  lead: {
    left: { x: -STANCE_WIDTH / 2, y: 0 },
    right: { x: STANCE_WIDTH / 2, y: 0 },
  },
  follow: {
    left: WING_FINISH_FOLLOW_LEFT,
    // Facing 180, her left is +x and behind her is +y.
    right: {
      x: WING_FINISH_FOLLOW_LEFT.x + CROSS_ACROSS,
      y: WING_FINISH_FOLLOW_LEFT.y + CROSS_BEHIND,
    },
  },
} as const;

/** In "walking stride", how far the foot that has just landed (the lead's
 *  left, the follow's right) is past closed position, in metres: the
 *  owner's stride for the Walking Step. */
export const WALKING_STRIDE = 0.55;

/** "cruzada", in metres, with the midpoint of the lead's feet at the
 *  origin, the lead facing 0 and the follow facing 180. His feet are as in
 *  closed position. Her left foot is crossed in front of her right (3 cm
 *  past it and 26 cm nearer him) with each foot turned out CRUZADA_TURN_OUT
 *  degrees, which keeps her knees and shins clear of each other. A figure
 *  starting here starts with her feet crossed, so her right foot leaves
 *  behind her left. Provisional: the books give the cross, not distances. */
export const CRUZADA = {
  left: { x: 0.07, y: 0.31 },
  right: { x: 0.1, y: 0.57 },
} as const;
export const CRUZADA_TURN_OUT = 30;

export const STANCE_NAMES: readonly StanceName[] = [
  "closed",
  "crossed promenade",
  "promenade apart",
  "tango promenade",
  "narrow tango promenade",
  "contra check",
  "spin turn finish",
  "wing finish",
  "walking stride",
  "cruzada",
];

export type ShortFoot = "L" | "R";

export const FOOT: Record<ShortFoot, Foot> = { L: "left", R: "right" };
export const OTHER: Record<Foot, Foot> = { left: "right", right: "left" };

/** Feet positions of a named stance, with each partner standing on the
 *  given foot, in the given hold. */
export function stancePose(
  stance: StanceName,
  standing: Record<Partner, Foot>,
  hold: HoldKind = "standard",
): Pose {
  const half = STANCE_WIDTH / 2;
  const shape = HOLD_SHAPES[hold];
  const weight = (partner: Partner, foot: Foot) =>
    standing[partner] === foot ? 1 : 0;
  switch (stance) {
    case "crossed promenade":
      return crossedPromenadePose(weight, shape);
    case "promenade apart":
      return promenadeApartPose(weight, shape);
    case "tango promenade":
      return tangoPromenadePose(weight, shape, 45);
    case "narrow tango promenade":
      return tangoPromenadePose(
        weight,
        shape,
        NARROW_TANGO_PROMENADE_HALF_ANGLE,
        NARROW_TANGO_PROMENADE_CHEST_TURN,
      );
    case "contra check":
      // A full CBMP check. The hips and feet stay square to the line
      // and the chests turn 15° left from the hips (contra body
      // movement), so no foot turns. This is also the recoveries' exact
      // entry: no boundary repositioning.
      return {
        lead: {
          left: {
            position: {
              x: -half + CONTRA_CHECK_INWARD,
              y: CONTRA_CHECK_ADVANCE,
            },
            weight: weight("lead", "left"),
            direction: 0,
          },
          right: {
            position: { x: half, y: 0 },
            weight: weight("lead", "right"),
          },
          orientation: 0,
          chestTurn: -CONTRA_CHECK_TURN,
          lean: { forward: 0, right: -CONTRA_CHECK_LEAD_SWAY },
          rise: -CONTRA_CHECK_LOWERING,
        },
        follow: {
          left: {
            position: { x: shape.offset + half, y: shape.distance },
            weight: weight("follow", "left"),
          },
          right: {
            position: {
              x: shape.offset - half + CONTRA_CHECK_INWARD,
              y: shape.distance + CONTRA_CHECK_ADVANCE,
            },
            weight: weight("follow", "right"),
            direction: 180,
          },
          orientation: 180,
          chestTurn: -CONTRA_CHECK_TURN,
          lean: {
            forward: -CONTRA_CHECK_LEAN.back,
            right: -CONTRA_CHECK_LEAN.left,
          },
          head: {
            turn: -CONTRA_CHECK_HEAD.left,
            tilt: -CONTRA_CHECK_HEAD.back,
          },
          rise: -CONTRA_CHECK_LOWERING,
        },
      };
    case "spin turn finish": {
      const partner = (who: Partner, orientation: number) => {
        const f = SPIN_TURN_FINISH[who];
        return {
          left: { position: { ...f.left }, weight: weight(who, "left") },
          right: { position: { ...f.right }, weight: weight(who, "right") },
          orientation,
          rise: 0,
          bodyOffset: { ...f.body },
        };
      };
      return { lead: partner("lead", 0), follow: partner("follow", 180) };
    }
    case "wing finish": {
      const partner = (who: Partner, orientation: number) => {
        const f = WING_FINISH[who];
        return {
          left: { position: { ...f.left }, weight: weight(who, "left") },
          right: { position: { ...f.right }, weight: weight(who, "right") },
          orientation,
          rise: 0,
        };
      };
      return { lead: partner("lead", 0), follow: partner("follow", 180) };
    }
    case "walking stride": {
      const pose = stancePose("closed", standing, hold);
      const stride = { x: 0, y: WALKING_STRIDE };
      pose.lead.left.position = addPoints(pose.lead.left.position, stride);
      pose.follow.right.position = addPoints(
        pose.follow.right.position,
        stride,
      );
      return pose;
    }
    case "cruzada": {
      const pose = stancePose("closed", standing, hold);
      return {
        lead: pose.lead,
        follow: {
          ...pose.follow,
          left: {
            ...pose.follow.left,
            position: { ...CRUZADA.left },
            direction: 180 - CRUZADA_TURN_OUT,
          },
          right: {
            ...pose.follow.right,
            position: { ...CRUZADA.right },
            direction: 180 + CRUZADA_TURN_OUT,
          },
        },
      };
    }
    case "closed": {
      // The lead's feet straddle the origin, his right foot drawn back
      // (shape.drawBack, 0 outside tango). Her left foot is `offset` to
      // the right of his right foot and `distance` in front of it, and
      // her right foot is STANCE_WIDTH to her right and drawBack nearer
      // him. In the standard hold she is HOLD_OFFSET to his right: her
      // right foot is straight in front of the middle of his feet, so his
      // right foot is in line with the gap between hers.
      const back = shape.drawBack / 2;
      const followLeft = {
        x: half + shape.offset,
        y: shape.distance - back,
      };
      return {
        lead: {
          left: {
            position: { x: -half, y: back },
            weight: weight("lead", "left"),
          },
          right: {
            position: { x: half, y: 0 - back },
            weight: weight("lead", "right"),
          },
          orientation: 0,
          rise: 0,
        },
        follow: {
          left: { position: followLeft, weight: weight("follow", "left") },
          right: {
            position: {
              x: followLeft.x - STANCE_WIDTH,
              y: followLeft.y - shape.drawBack,
            },
            weight: weight("follow", "right"),
          },
          orientation: 180,
          rise: 0,
        },
      };
    }
  }
}

/**
 * "crossed promenade", in the frame of the closed hold the couple opened
 * from: the lead's right foot (the one he doesn't cross) is at the
 * origin, and before opening he faced 0 with the follow facing him.
 * Measuring from his right foot keeps a figure's `moved` readable: for a
 * whisk it's simply where that foot went.
 *
 * - Lead: right foot at (0, 0); faces 315 (opened an eighth to his
 *   left); left foot CROSS_BEHIND behind the right and CROSS_ACROSS to
 *   its right, in that opened facing.
 * - Follow: left foot PARTNER_DISTANCE in front of the lead's right
 *   foot and HOLD_OFFSET to its right, at (0.1, 0.4), where it was in
 *   hold; faces 225 (opened an eighth to her right); right foot
 *   CROSS_BEHIND behind her left and CROSS_ACROSS to its left (the
 *   mirror image). The offset leaves her 0.1 behind him along the line
 *   of travel (-x).
 *
 * The weights come from `weight`, normally on the crossed feet, which
 * is how a whisk ends.
 */
function crossedPromenadePose(
  weight: (partner: Partner, foot: Foot) => number,
  shape: HoldShape,
): Pose {
  const crossed = (standingFoot: Point2D, facing: number, across: number) =>
    addPoints(
      addPoints(
        standingFoot,
        scalePoint(headingToUnitVector(facing), -CROSS_BEHIND),
      ),
      scalePoint(headingToUnitVector(facing + 90), across),
    );
  const leadRight = { x: 0, y: 0 };
  const followLeft = { x: shape.offset, y: shape.distance };
  return {
    lead: {
      left: {
        position: crossed(leadRight, 315, CROSS_ACROSS),
        weight: weight("lead", "left"),
      },
      right: { position: leadRight, weight: weight("lead", "right") },
      orientation: 315,
      rise: 0,
    },
    follow: {
      left: { position: followLeft, weight: weight("follow", "left") },
      right: {
        // Across to her left: the mirror of the lead's cross.
        position: crossed(followLeft, 225, -CROSS_ACROSS),
        weight: weight("follow", "right"),
      },
      orientation: 225,
      rise: 0,
    },
  };
}

/**
 * "promenade apart", in the same frame as "crossed promenade" (the
 * closed hold the couple opened from, so the lead faces 315 and the
 * follow 225, and the line of travel is towards -x), but measured from
 * the lead's left foot, the one he stands on:
 *
 * - Lead: left foot at (0, 0). His right foot is where it closed in the
 *   chassé: PROMENADE_SIDE_STEP back along the line of travel, then
 *   PROMENADE_CLOSE_WIDTH to his right across his opened facing.
 * - Follow: right foot PARTNER_DISTANCE plus twice PROMENADE_SEPARATION
 *   from the lead's left across the line of travel, and HOLD_OFFSET
 *   behind it along the line (+x), at (0.1, 0.6). Her left foot is the
 *   mirror image:
 *   PROMENADE_SIDE_STEP back along the line, then PROMENADE_CLOSE_WIDTH
 *   to her left.
 *
 * The weights come from `weight`, normally on the leading feet (the
 * lead's left, the follow's right).
 */
function promenadeApartPose(
  weight: (partner: Partner, foot: Foot) => number,
  shape: HoldShape,
): Pose {
  // Back along the line of travel (-x) is +x.
  const back = { x: PROMENADE_SIDE_STEP, y: 0 };
  const trailing = (leading: Point2D, facing: number, side: 90 | -90) =>
    addPoints(
      addPoints(leading, back),
      scalePoint(headingToUnitVector(facing + side), PROMENADE_CLOSE_WIDTH),
    );
  const leadLeft = { x: 0, y: 0 };
  const followRight = {
    x: shape.offset,
    y: shape.distance + 2 * PROMENADE_SEPARATION,
  };
  return {
    lead: {
      left: { position: leadLeft, weight: weight("lead", "left") },
      right: {
        position: trailing(leadLeft, 315, 90),
        weight: weight("lead", "right"),
      },
      orientation: 315,
      rise: 0,
    },
    follow: {
      left: {
        position: trailing(followRight, 225, -90),
        weight: weight("follow", "left"),
      },
      right: { position: followRight, weight: weight("follow", "right") },
      orientation: 225,
      rise: 0,
    },
  };
}

/**
 * In "narrow tango promenade", how far each partner's hips and feet are
 * turned from the line of travel, degrees: 60, so the hips are 120°
 * apart against the book's 90°, nearer to closed position. The owner's
 * class follows the JDSF (WDSF) technique and dances the tango
 * promenade "much closer to closed" than the book. Provisional: the
 * owner's choice (2026-12-18), to be judged on the 3D models; the JDSF
 * technique book hasn't been checked.
 */
export const NARROW_TANGO_PROMENADE_HALF_ANGLE = 60;

/**
 * In "narrow tango promenade", how far each chest turns further in
 * towards the partner than the hips, degrees (`chestTurn`: the lead's to
 * the right, the follow's to the left): 12.5, so the chests are 145°
 * apart. The upper bodies close more than the hips and legs, which keep
 * enough of a V for the inside legs to step through. Provisional, the
 * owner's choice with NARROW_TANGO_PROMENADE_HALF_ANGLE.
 */
export const NARROW_TANGO_PROMENADE_CHEST_TURN = 12.5;

/**
 * In "narrow tango promenade", how much further in front of his left
 * foot her right foot is than in closed position, metres: 8 cm. Her
 * foot points 60° off his there (in closed position they are parallel),
 * so at the closed position's spot the two footprints would overlap by
 * about 2 cm. 8 cm further leaves room for the two feet to be placed
 * there together as both partners turn into the promenade (the JDSF
 * Five Step's last step); at 6 cm they passed within the 5 mm the
 * partner-footprint check allows. Provisional.
 */
export const NARROW_TANGO_PROMENADE_FOLLOW_CLEARANCE = 0.08;

/**
 * "tango promenade", in the same frame as the waltz promenades (the
 * lead faces 315 and the follow 225, and the line of travel runs
 * towards -x), measured from the lead's right foot, the one he stands
 * on. It is where the book's Progressive Link ends: the lead hasn't
 * turned, the follow has turned a quarter to the right and stepped
 * round to his right side, and each keeps the feet as in closed
 * position:
 *
 * - Lead: right foot at (0, 0); left foot STANCE_WIDTH to his left and
 *   the hold's `drawBack` in front of it (the right foot drawn back, as
 *   in closed position), so it is about 20 cm ahead along the line.
 * - Follow: left foot the hold's `promenadeDistance` across the line and
 *   its `offset` behind along it (at (0.1, 0.38) in the tango hold);
 *   right foot still where she stepped back on the link's first quick,
 *   in front of his left foot as in closed position (`offset` to his
 *   right and `distance` less both draw-backs ahead, in his facing). She
 *   turns into promenade over it, so it is in the V's mouth, about 21 cm
 *   from his left foot.
 *
 * In the tango hold the partners are a little further apart than the
 * compact closed distance: at 0.35 the inside legs (his right, her left)
 * touch as the hips open into the V. The weights come from `weight`,
 * normally on the inside feet.
 *
 * `halfAngle` is how far each partner's hips and feet are turned from
 * the line of travel (towards 270): 45 for "tango promenade" (him 315,
 * her 225, the book's V), NARROW_TANGO_PROMENADE_HALF_ANGLE for "narrow
 * tango promenade", and `chestInward` turns the chests further towards
 * each other than that (`chestTurn`).
 * Whatever the V, her left foot stays where it is in the line's frame,
 * his left keeps its place in his own facing, and her right stays in
 * front of his left as in closed position (in his facing; a little
 * further in the narrow V, NARROW_TANGO_PROMENADE_FOLLOW_CLEARANCE).
 */
function tangoPromenadePose(
  weight: (partner: Partner, foot: Foot) => number,
  shape: HoldShape,
  halfAngle: number,
  chestInward = 0,
): Pose {
  // A V nearer closed turns him from the book's facing (315) about the
  // right foot he stands on, and her the other way.
  const leadFacing = 270 + halfAngle;
  const followFacing = 270 - halfAngle;
  // In the lead's facing: `right` across and `ahead` forward.
  const inLeadFrame = (right: number, ahead: number) =>
    addPoints(
      scalePoint(headingToUnitVector(leadFacing + 90), right),
      scalePoint(headingToUnitVector(leadFacing), ahead),
    );
  const leadRight = { x: 0, y: 0 };
  // His left foot as in closed position: STANCE_WIDTH to his left, his
  // right drawn back behind it.
  const leadLeft = inLeadFrame(-STANCE_WIDTH, shape.drawBack);
  const followLeft = { x: shape.offset, y: shape.promenadeDistance };
  return {
    lead: {
      left: {
        position: leadLeft,
        weight: weight("lead", "left"),
      },
      right: { position: leadRight, weight: weight("lead", "right") },
      orientation: leadFacing,
      ...(chestInward ? { chestTurn: chestInward } : {}),
      rise: 0,
    },
    follow: {
      left: { position: followLeft, weight: weight("follow", "left") },
      right: {
        // In front of his left foot as in closed position, in his facing;
        // in the narrower V a little further, so her angled foot clears
        // his.
        position: addPoints(
          leadLeft,
          inLeadFrame(
            shape.offset,
            shape.distance -
              2 * shape.drawBack +
              (halfAngle === 45 ? 0 : NARROW_TANGO_PROMENADE_FOLLOW_CLEARANCE),
          ),
        ),
        weight: weight("follow", "right"),
      },
      orientation: followFacing,
      ...(chestInward ? { chestTurn: -chestInward } : {}),
      rise: 0,
    },
  };
}
