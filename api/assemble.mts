/**
 * Turns normalized rows from db/schema.sql into the fully assembled,
 * nested objects defined in src/libs/dance/*.mts. This is the one place
 * the join/reassembly logic lives -- the frontend consumes the domain
 * types directly and never needs to know the data was split across
 * eight tables.
 */

import { db } from "./db.mts";
import { RecordNotFoundError } from "./errors.mts";
import type {
  Partner,
  Foot,
  Contact,
  Movement,
  DanceStep,
  RiseTiming,
  SwivelPoint,
  WeightTiming,
  TimeSignature,
  Figure,
} from "../src/libs/dance/step.mts";
import type {
  Point2D,
  FootState,
  PartnerPose,
  Pose,
} from "../src/libs/dance/pose.mts";
import type {
  FloorTransform,
  SequenceEntry,
  Sequence,
} from "../src/libs/dance/sequence.mts";
import type { Dance } from "../src/libs/dance/dance.mts";

// ---------------------------------------------------------------------
// Pose
// ---------------------------------------------------------------------

interface PartnerPoseRow {
  partner: Partner;
  orientation: number;
  rise: number;
  body_offset_x: number;
  body_offset_y: number;
  chest_turn: number;
  lean_forward: number;
  lean_right: number;
  head_turn: number;
  head_tilt: number;
}

interface FootStateRow {
  partner: Partner;
  foot: Foot;
  x: number;
  y: number;
  weight: number;
  direction: number | null;
}

const partnerPoseStmt = db.prepare(
  "SELECT partner, orientation, rise, body_offset_x, body_offset_y, chest_turn, lean_forward, lean_right, head_turn, head_tilt FROM partner_poses WHERE pose_id = ?",
);
const footStateStmt = db.prepare(
  "SELECT partner, foot, x, y, weight, direction FROM foot_states WHERE pose_id = ?",
);

export function assemblePose(poseId: number): Pose {
  const partnerRows = partnerPoseStmt.all(poseId) as PartnerPoseRow[];
  const footRows = footStateStmt.all(poseId) as FootStateRow[];

  const buildPartnerPose = (partner: Partner): PartnerPose => {
    const partnerRow = partnerRows.find((row) => row.partner === partner);
    if (!partnerRow) {
      throw new Error(
        `Pose ${poseId} has no partner_poses row for '${partner}'`,
      );
    }

    const buildFootState = (foot: Foot): FootState => {
      const footRow = footRows.find(
        (row) => row.partner === partner && row.foot === foot,
      );
      if (!footRow) {
        throw new Error(
          `Pose ${poseId} has no foot_states row for '${partner}'/'${foot}'`,
        );
      }
      const position: Point2D = { x: footRow.x, y: footRow.y };
      return {
        position,
        weight: footRow.weight,
        // NULL means the foot points the way the body faces, which
        // FootState leaves out.
        ...(footRow.direction !== null ? { direction: footRow.direction } : {}),
      };
    };

    return {
      left: buildFootState("left"),
      right: buildFootState("right"),
      orientation: partnerRow.orientation,
      rise: partnerRow.rise,
      ...(partnerRow.body_offset_x !== 0 || partnerRow.body_offset_y !== 0
        ? {
            bodyOffset: {
              x: partnerRow.body_offset_x,
              y: partnerRow.body_offset_y,
            },
          }
        : {}),
      // 0 means square, which PartnerPose leaves out.
      ...(partnerRow.chest_turn !== 0
        ? { chestTurn: partnerRow.chest_turn }
        : {}),
      // Upright is left out, like square.
      ...(partnerRow.lean_forward !== 0 || partnerRow.lean_right !== 0
        ? {
            lean: {
              forward: partnerRow.lean_forward,
              right: partnerRow.lean_right,
            },
          }
        : {}),
      // Facing the chest, upright, is left out too.
      ...(partnerRow.head_turn !== 0 || partnerRow.head_tilt !== 0
        ? { head: { turn: partnerRow.head_turn, tilt: partnerRow.head_tilt } }
        : {}),
    };
  };

  return {
    lead: buildPartnerPose("lead"),
    follow: buildPartnerPose("follow"),
  };
}

// ---------------------------------------------------------------------
// Movement
// ---------------------------------------------------------------------

interface MovementRow {
  id: number;
  type: "straight" | "arc";
}
interface MovementStraightRow {
  direction: number;
  distance: number;
}
interface MovementArcRow {
  curvature: number;
  arc_length: number;
  set_off: number;
}

const movementStmt = db.prepare("SELECT id, type FROM movements WHERE id = ?");
const movementStraightStmt = db.prepare(
  "SELECT direction, distance FROM movement_straight WHERE movement_id = ?",
);
const movementArcStmt = db.prepare(
  "SELECT curvature, arc_length, set_off FROM movement_arc WHERE movement_id = ?",
);
const movementArcPiecesStmt = db.prepare(
  "SELECT curvature, arc_length FROM movement_arc_pieces WHERE movement_id = ? ORDER BY piece",
);

function assembleMovement(movementId: number): Movement {
  const row = movementStmt.get(movementId) as MovementRow | undefined;
  if (!row) {
    throw new Error(`No movement with id ${movementId}`);
  }

  if (row.type === "straight") {
    const straight = movementStraightStmt.get(
      movementId,
    ) as MovementStraightRow;
    return {
      type: "straight",
      direction: straight.direction,
      distance: straight.distance,
    };
  }

  const arc = movementArcStmt.get(movementId) as MovementArcRow;
  // Further pieces of a route of several arcs, left out for one arc.
  const pieces = movementArcPiecesStmt.all(movementId) as Pick<
    MovementArcRow,
    "curvature" | "arc_length"
  >[];
  // setOff is left out when 0 (straight ahead), as in figures written
  // before it existed, so they come back exactly as they were stored.
  return {
    type: "arc",
    curvature: arc.curvature,
    arcLength: arc.arc_length,
    ...(arc.set_off !== 0 ? { setOff: arc.set_off } : {}),
    ...(pieces.length === 0
      ? {}
      : {
          then: pieces.map((piece) => ({
            curvature: piece.curvature,
            arcLength: piece.arc_length,
          })),
        }),
  };
}

// ---------------------------------------------------------------------
// Figure
// ---------------------------------------------------------------------

interface FigureRow {
  id: number;
  name: string;
  style: string;
  beats_per_measure: number;
  beat_unit: number;
  start_pose_id: number;
  end_pose_id: number;
  start_position: string | null;
  end_position: string | null;
  turn_degrees: number | null;
}

interface DanceStepRow {
  id: number;
  partner: Partner;
  foot: Foot;
  movement_id: number;
  contact: Contact;
  weight: number;
  weight_timing: WeightTiming;
  orientation: number;
  foot_direction: number | null;
  twist: number;
  swivel: SwivelPoint | null;
  standing_swivel: SwivelPoint | null;
  body_arc: number | null;
  steady_body: number;
  early_set_off: number;
  smooth: number;
  pointed: number;
  chest_turn: number;
  lean_forward: number;
  lean_right: number;
  head_turn: number;
  head_tilt: number;
  rise: number;
  body_offset_x: number;
  body_offset_y: number;
  rise_timing: RiseTiming;
  footwork: string | null;
  beat: number;
  duration: number;
  label: string | null;
}

const figureStmt = db.prepare("SELECT * FROM figures WHERE id = ?");
const figureStepsStmt = db.prepare(
  `SELECT id, partner, foot, movement_id, contact, weight, weight_timing, orientation, foot_direction, twist, swivel, standing_swivel, body_arc, steady_body, early_set_off, smooth, pointed, chest_turn, lean_forward, lean_right, head_turn, head_tilt, rise, rise_timing, footwork, beat, duration, label, body_offset_x, body_offset_y
	 FROM dance_steps WHERE figure_id = ? ORDER BY step_index`,
);

const figureSyllabusStmt = db.prepare(
  "SELECT syllabus FROM figure_syllabuses WHERE figure_id = ? ORDER BY ordinal",
);

/** A figure's syllabuses (Figure.syllabus) in their written order;
 *  empty where none is recorded. */
export function figureSyllabus(figureId: number): string[] {
  return (figureSyllabusStmt.all(figureId) as { syllabus: string }[]).map(
    (row) => row.syllabus,
  );
}

export function assembleFigure(figureId: number): Figure {
  const row = figureStmt.get(figureId) as FigureRow | undefined;
  if (!row) {
    throw new RecordNotFoundError("figure", figureId);
  }

  const stepRows = figureStepsStmt.all(figureId) as DanceStepRow[];
  const steps: DanceStep[] = stepRows.map((step) => ({
    id: String(step.id),
    partner: step.partner,
    foot: step.foot,
    movement: assembleMovement(step.movement_id),
    contact: step.contact,
    weight: step.weight,
    // "even" is the default and is left out, like an unset label.
    ...(step.weight_timing === "late" ? { weightTiming: "late" as const } : {}),
    orientation: step.orientation,
    ...(step.foot_direction !== null
      ? { footDirection: step.foot_direction }
      : {}),
    ...(step.twist === 1 ? { twist: true as const } : {}),
    ...(step.swivel !== null ? { swivel: step.swivel } : {}),
    ...(step.standing_swivel !== null
      ? { standingSwivel: step.standing_swivel }
      : {}),
    ...(step.body_arc === null ? {} : { bodyArc: step.body_arc === 1 }),
    ...(step.steady_body === 0 ? { steadyBody: false as const } : {}),
    ...(step.early_set_off === 0 ? { earlySetOff: false as const } : {}),
    ...(step.smooth === 1 ? { smooth: true as const } : {}),
    ...(step.pointed === 1 ? { pointed: true as const } : {}),
    ...(step.chest_turn !== 0 ? { chestTurn: step.chest_turn } : {}),
    ...(step.lean_forward !== 0 || step.lean_right !== 0
      ? { lean: { forward: step.lean_forward, right: step.lean_right } }
      : {}),
    ...(step.head_turn !== 0 || step.head_tilt !== 0
      ? { head: { turn: step.head_turn, tilt: step.head_tilt } }
      : {}),
    rise: step.rise,
    ...(step.body_offset_x !== 0 || step.body_offset_y !== 0
      ? { bodyOffset: { x: step.body_offset_x, y: step.body_offset_y } }
      : {}),
    // "even" is the default and is left out, like weightTiming.
    ...(step.rise_timing === "late" ? { riseTiming: "late" as const } : {}),
    ...(step.footwork !== null ? { footwork: step.footwork } : {}),
    beat: step.beat,
    duration: step.duration,
    ...(step.label !== null ? { label: step.label } : {}),
  }));

  const timeSignature: TimeSignature = {
    beatsPerMeasure: row.beats_per_measure,
    beatUnit: row.beat_unit,
  };

  const syllabus = figureSyllabus(row.id);
  return {
    id: String(row.id),
    name: row.name,
    style: row.style,
    ...(syllabus.length > 0 ? { syllabus } : {}),
    timeSignature,
    steps,
    startPose: assemblePose(row.start_pose_id),
    endPose: assemblePose(row.end_pose_id),
    ...(row.start_position === null
      ? {}
      : {
          positions: {
            start: row.start_position,
            ...(row.end_position === null ? {} : { end: row.end_position }),
          },
        }),
    ...(row.turn_degrees === null ? {} : { turn: row.turn_degrees }),
  };
}

// ---------------------------------------------------------------------
// Sequence
// ---------------------------------------------------------------------

interface SequenceRow {
  id: number;
  name: string;
  start_transform_id: number;
}

interface TransformRow {
  x: number;
  y: number;
  rotation: number;
}

interface SequenceEntryRow {
  figure_id: number;
  transform_id: number;
  resolved_start_pose_id: number;
  resolved_end_pose_id: number;
}

const sequenceStmt = db.prepare("SELECT * FROM sequences WHERE id = ?");
const floorTransformStmt = db.prepare(
  "SELECT x, y, rotation FROM floor_transforms WHERE id = ?",
);
const sequenceEntriesStmt = db.prepare(
  `SELECT figure_id, transform_id, resolved_start_pose_id, resolved_end_pose_id
	 FROM sequence_entries WHERE sequence_id = ? ORDER BY entry_index`,
);

function assembleFloorTransform(transformId: number): FloorTransform {
  const row = floorTransformStmt.get(transformId) as TransformRow | undefined;
  if (!row) {
    throw new Error(`No floor_transform with id ${transformId}`);
  }
  return { position: { x: row.x, y: row.y }, rotation: row.rotation };
}

export function assembleSequence(sequenceId: number): Sequence {
  const row = sequenceStmt.get(sequenceId) as SequenceRow | undefined;
  if (!row) {
    throw new RecordNotFoundError("sequence", sequenceId);
  }

  const entryRows = sequenceEntriesStmt.all(sequenceId) as SequenceEntryRow[];
  const entries: SequenceEntry[] = entryRows.map((entry) => ({
    figure: assembleFigure(entry.figure_id),
    transform: assembleFloorTransform(entry.transform_id),
    resolvedStartPose: assemblePose(entry.resolved_start_pose_id),
    resolvedEndPose: assemblePose(entry.resolved_end_pose_id),
  }));

  return {
    id: String(row.id),
    name: row.name,
    startTransform: assembleFloorTransform(row.start_transform_id),
    entries,
  };
}

// ---------------------------------------------------------------------
// Dance
// ---------------------------------------------------------------------

interface DanceRow {
  id: number;
  name: string;
  tempo: number;
  music: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  schema_version: number;
  sequence_id: number;
}

const danceStmt = db.prepare("SELECT * FROM dances WHERE id = ?");

export function assembleDance(danceId: number): Dance {
  const row = danceStmt.get(danceId) as DanceRow | undefined;
  if (!row) {
    throw new RecordNotFoundError("dance", danceId);
  }

  return {
    id: String(row.id),
    name: row.name,
    tempo: row.tempo,
    ...(row.music !== null ? { music: row.music } : {}),
    ...(row.notes !== null ? { notes: row.notes } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    schemaVersion: row.schema_version,
    sequence: assembleSequence(row.sequence_id),
  };
}
