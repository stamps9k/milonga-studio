import { stepOverlapError } from "./overlap.mts";
import type { Dance } from "./dance.mts";
import type {
  FigurePositions,
  ArcPiece,
  Figure,
  DanceStep,
  Movement,
  SwivelPoint,
} from "./step.mts";
import type {
  Pose,
  PartnerPose,
  FootState,
  HeadPose,
  Point2D,
  UpperBodyLean,
} from "./pose.mts";
import type { FloorTransform, Sequence } from "./sequence.mts";
import { applyTransform } from "./floor.mts";
import { normalizeDegrees } from "./heading.mts";
import { FALLBACK_TEMPO, MIN_TEMPO, MAX_TEMPO } from "./tempo.mts";
import { entriesToSequence } from "./serialize.mts";

/** Version 2: a step's body ignores the stepping foot's detour unless the
 *  step says `steadyBody: false` (DanceStep.steadyBody); version 1 and
 *  bare Sequence exports followed the weighted feet unless a step said
 *  `steadyBody: true`, so their steps are read with that old default.
 *  Version 3: a turning step's body goes round an arc unless the step
 *  says `bodyArc: false` (DanceStep.bodyArc); earlier versions went
 *  straight unless a step said `bodyArc: true`.
 *  Version 4: a foot turning on the floor turns about its ball unless the
 *  step says otherwise (DanceStep.swivel); earlier versions turned it
 *  about its middle unless a step said "ball" or "heel".
 *  Version 5: a foot released by the step before sets off early unless
 *  the step says `earlySetOff: false` (DanceStep.earlySetOff); earlier
 *  versions waited for the step's own count, so their steps read as
 *  false. */
export const DANCE_SCHEMA_VERSION = 5;
// Resource limits for files, local records and decompressed links. They bound
// renderer work, not dance technique. In particular, total beats are bounded
// because the metronome allocates a click for every half beat.
export const MAX_DANCE_BYTES = 2_000_000;
const MAX_ENTRIES = 500;
const MAX_STEPS = 500;
const MAX_TOTAL_STEPS = 20_000;
const MAX_TOTAL_BEATS = 10_000;

function invalid(path: string): never {
  throw new Error(`Invalid dance: ${path}`);
}
function record(value: unknown, path: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    invalid(path);
  return value as Record<string, unknown>;
}
function text(value: unknown, path: string, max = 200): string {
  if (typeof value !== "string" || value.length > max) invalid(path);
  return value;
}
function number(
  value: unknown,
  path: string,
  min = -1_000_000,
  max = 1_000_000,
): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  )
    invalid(path);
  return value;
}
function angle(value: unknown, path: string): number {
  return normalizeDegrees(number(value, path));
}
function choice<const T extends string>(
  value: unknown,
  choices: readonly T[],
  path: string,
): T {
  if (!choices.includes(value as T)) invalid(path);
  return value as T;
}
function point(value: unknown, path: string): Point2D {
  const row = record(value, path);
  return { x: number(row.x, `${path}.x`), y: number(row.y, `${path}.y`) };
}
function foot(value: unknown, path: string): FootState {
  const row = record(value, path);
  return {
    position: point(row.position, `${path}.position`),
    weight: number(row.weight, `${path}.weight`, 0, 1),
    ...(row.direction === undefined
      ? {}
      : { direction: angle(row.direction, `${path}.direction`) }),
  };
}
function partner(value: unknown, path: string): PartnerPose {
  const row = record(value, path);
  return {
    left: foot(row.left, `${path}.left`),
    right: foot(row.right, `${path}.right`),
    orientation: angle(row.orientation, `${path}.orientation`),
    rise: number(row.rise, `${path}.rise`),
    ...(row.bodyOffset === undefined
      ? {}
      : { bodyOffset: point(row.bodyOffset, `${path}.bodyOffset`) }),
    ...chestTurn(row.chestTurn, `${path}.chestTurn`),
    ...lean(row.lean, `${path}.lean`),
    ...head(row.head, `${path}.head`),
  };
}
/** A chest turn, at most a quarter either way (MAX_CHEST_TURN); 0 is
 *  the same as none and left out. */
function chestTurn(value: unknown, path: string): { chestTurn?: number } {
  if (value === undefined) return {};
  const degrees = number(value, path, -90, 90);
  return degrees === 0 ? {} : { chestTurn: degrees };
}
/** An upper-body lean, at most MAX_LEAN (30°) either way on each axis;
 *  upright is the same as none and left out. */
function lean(value: unknown, path: string): { lean?: UpperBodyLean } {
  if (value === undefined) return {};
  const row = record(value, path);
  const forward = number(row.forward, `${path}.forward`, -30, 30);
  const right = number(row.right, `${path}.right`, -30, 30);
  return forward === 0 && right === 0 ? {} : { lean: { forward, right } };
}
/** A head pose: turned at most MAX_HEAD_TURN (90°) and tilted at most
 *  MAX_HEAD_TILT (30°) either way; neutral is the same as none and left
 *  out. */
function head(value: unknown, path: string): { head?: HeadPose } {
  if (value === undefined) return {};
  const row = record(value, path);
  const turn = number(row.turn, `${path}.turn`, -90, 90);
  const tilt = number(row.tilt, `${path}.tilt`, -30, 30);
  return turn === 0 && tilt === 0 ? {} : { head: { turn, tilt } };
}
/** DanceStep.bodyArc. Before version 3 a step without it went straight
 *  and false meant the same, so those read as false. */
function bodyArc(
  value: unknown,
  path: string,
  version: number,
): { bodyArc?: boolean } {
  if (value !== undefined && typeof value !== "boolean") invalid(path);
  if (value === true) return { bodyArc: true };
  if (value === false || version < 3) return { bodyArc: false };
  return {};
}
/** DanceStep.steadyBody, stored only when it differs from the default
 *  (true): a version 1 step without it followed the weighted feet. */
function steadyBody(
  value: unknown,
  path: string,
  version: number,
): { steadyBody?: false } {
  if (value !== undefined && typeof value !== "boolean") invalid(path);
  const steady = value ?? version >= 2;
  return steady ? {} : { steadyBody: false };
}
/** DanceStep.swivel. Before version 4 a step without it turned the foot
 *  about its middle, so those read as "middle". */
function swivel(
  value: unknown,
  path: string,
  version: number,
): { swivel?: SwivelPoint } {
  if (value === undefined) return version < 4 ? { swivel: "middle" } : {};
  return { swivel: choice(value, ["ball", "heel", "middle"], path) };
}
/** DanceStep.earlySetOff. Before version 5 every foot waited for its
 *  step's own count, so those steps read as false. */
function earlySetOff(
  value: unknown,
  path: string,
  version: number,
): { earlySetOff?: false } {
  if (value !== undefined && typeof value !== "boolean") invalid(path);
  const early = value ?? version >= 5;
  return early ? {} : { earlySetOff: false };
}
function pose(value: unknown, path: string): Pose {
  const row = record(value, path);
  return {
    lead: partner(row.lead, `${path}.lead`),
    follow: partner(row.follow, `${path}.follow`),
  };
}
function transform(value: unknown, path: string): FloorTransform {
  const row = record(value, path);
  return {
    position: point(row.position, `${path}.position`),
    rotation: angle(row.rotation, `${path}.rotation`),
  };
}
function movement(value: unknown, path: string): Movement {
  const row = record(value, path);
  if (row.type === "straight")
    return {
      type: "straight",
      direction: angle(row.direction, `${path}.direction`),
      distance: number(row.distance, `${path}.distance`, 0),
    };
  if (row.type !== "arc") invalid(`${path}.type`);
  const curvature = number(row.curvature, `${path}.curvature`);
  if (curvature === 0 || Math.abs(curvature) < 1e-9)
    invalid(`${path}.curvature`);
  return {
    type: "arc",
    curvature,
    arcLength: number(row.arcLength, `${path}.arcLength`, 0),
    ...(row.setOff === undefined
      ? {}
      : { setOff: angle(row.setOff, `${path}.setOff`) }),
    ...(row.then === undefined
      ? {}
      : { then: arcPieces(row.then, `${path}.then`) }),
  };
}
/** Movement arc `then`: further pieces of the route, none of them
 *  straight. */
function arcPieces(value: unknown, path: string): ArcPiece[] {
  if (!Array.isArray(value) || value.length === 0) invalid(path);
  return value.map((item, index) => {
    const piece = record(item, `${path}[${index}]`);
    const curvature = number(piece.curvature, `${path}[${index}].curvature`);
    if (curvature === 0 || Math.abs(curvature) < 1e-9)
      invalid(`${path}[${index}].curvature`);
    return {
      curvature,
      arcLength: number(piece.arcLength, `${path}[${index}].arcLength`, 0),
    };
  });
}
function step(value: unknown, path: string, version: number): DanceStep {
  const row = record(value, path);
  return {
    id: text(row.id, `${path}.id`),
    partner: choice(row.partner, ["lead", "follow"], `${path}.partner`),
    foot: choice(row.foot, ["left", "right"], `${path}.foot`),
    movement: movement(row.movement, `${path}.movement`),
    contact: choice(row.contact, ["floor", "air"], `${path}.contact`),
    weight: number(row.weight, `${path}.weight`, 0, 1),
    orientation: angle(row.orientation, `${path}.orientation`),
    rise: number(row.rise, `${path}.rise`),
    ...(row.bodyOffset === undefined
      ? {}
      : { bodyOffset: point(row.bodyOffset, `${path}.bodyOffset`) }),
    beat: number(row.beat, `${path}.beat`, 1, MAX_TOTAL_BEATS),
    duration: number(row.duration, `${path}.duration`, 1e-6, MAX_TOTAL_BEATS),
    ...(row.footDirection === undefined
      ? {}
      : { footDirection: angle(row.footDirection, `${path}.footDirection`) }),
    ...(row.twist === undefined
      ? {}
      : row.twist === true
        ? { twist: true as const }
        : invalid(`${path}.twist`)),
    ...swivel(row.swivel, `${path}.swivel`, version),
    ...(row.standingSwivel === undefined
      ? {}
      : {
          standingSwivel: choice(
            row.standingSwivel,
            ["ball", "heel", "middle"],
            `${path}.standingSwivel`,
          ),
        }),
    ...bodyArc(row.bodyArc, `${path}.bodyArc`, version),
    ...steadyBody(row.steadyBody, `${path}.steadyBody`, version),
    ...earlySetOff(row.earlySetOff, `${path}.earlySetOff`, version),
    ...(row.smooth === undefined
      ? {}
      : row.smooth === true
        ? { smooth: true as const }
        : invalid(`${path}.smooth`)),
    ...(row.pointed === undefined
      ? {}
      : row.pointed === true
        ? { pointed: true as const }
        : invalid(`${path}.pointed`)),
    ...chestTurn(row.chestTurn, `${path}.chestTurn`),
    ...lean(row.lean, `${path}.lean`),
    ...head(row.head, `${path}.head`),
    ...(row.weightTiming === undefined
      ? {}
      : {
          weightTiming: choice(
            row.weightTiming,
            ["even", "late"],
            `${path}.weightTiming`,
          ),
        }),
    ...(row.riseTiming === undefined
      ? {}
      : {
          riseTiming: choice(
            row.riseTiming,
            ["even", "late"],
            `${path}.riseTiming`,
          ),
        }),
    ...(row.footwork === undefined
      ? {}
      : { footwork: text(row.footwork, `${path}.footwork`, 30) }),
    ...(row.label === undefined
      ? {}
      : { label: text(row.label, `${path}.label`, 1000) }),
  };
}
function figure(value: unknown, path: string, version: number): Figure {
  const row = record(value, path);
  if (!Array.isArray(row.steps) || row.steps.length > MAX_STEPS)
    invalid(`${path}.steps`);
  const steps = row.steps.map((value, index) =>
    step(value, `${path}.steps[${index}]`, version),
  );
  const overlapError = stepOverlapError(steps);
  if (overlapError) invalid(`${path}.steps overlap: ${overlapError}`);
  if (steps.some((s) => s.contact === "air" && s.weight !== 0))
    invalid(`${path}.airborne weight`);
  const signature = record(row.timeSignature, `${path}.timeSignature`);
  const beatsPerMeasure = number(
    signature.beatsPerMeasure,
    `${path}.beatsPerMeasure`,
    1,
    64,
  );
  const beatUnit = number(signature.beatUnit, `${path}.beatUnit`, 1, 64);
  if (!Number.isInteger(beatsPerMeasure) || !Number.isInteger(beatUnit))
    invalid(`${path}.timeSignature`);
  return {
    id: text(row.id, `${path}.id`),
    name: text(row.name, `${path}.name`),
    style: text(row.style, `${path}.style`),
    timeSignature: { beatsPerMeasure, beatUnit },
    steps,
    startPose: pose(row.startPose, `${path}.startPose`),
    endPose: pose(row.endPose, `${path}.endPose`),
    // Descriptive fields, absent from dances saved before they existed.
    ...(row.syllabus === undefined
      ? {}
      : { syllabus: syllabus(row.syllabus, `${path}.syllabus`) }),
    ...(row.positions === undefined
      ? {}
      : { positions: positions(row.positions, `${path}.positions`) }),
    ...(row.turn === undefined
      ? {}
      : { turn: number(row.turn, `${path}.turn`, -36000, 36000) }),
  };
}
function syllabus(value: unknown, path: string): string[] {
  if (!Array.isArray(value) || value.length > 10) invalid(path);
  return value.map((name, index) => text(name, `${path}[${index}]`, 100));
}
function positions(value: unknown, path: string): FigurePositions {
  const row = record(value, path);
  return {
    start: text(row.start, `${path}.start`, 100),
    ...(row.end === undefined
      ? {}
      : { end: text(row.end, `${path}.end`, 100) }),
  };
}
function sequence(value: unknown, version: number): Sequence {
  const row = record(value, "sequence");
  if (!Array.isArray(row.entries) || row.entries.length > MAX_ENTRIES)
    invalid("sequence.entries");
  let totalSteps = 0;
  let totalBeats = 0;
  const entries = row.entries.map((value, index) => {
    const path = `sequence.entries[${index}]`;
    const row = record(value, path);
    const parsedFigure = figure(row.figure, `${path}.figure`, version);
    totalSteps += parsedFigure.steps.length;
    totalBeats += Math.max(
      0,
      ...parsedFigure.steps.map((step) => step.beat - 1 + step.duration),
    );
    if (totalSteps > MAX_TOTAL_STEPS || totalBeats > MAX_TOTAL_BEATS)
      invalid("sequence is too large");
    const placement = transform(row.transform, `${path}.transform`);
    // These poses are caches, never trusted input. Preserve authored start/end
    // poses (which need not match folding) and the saved floor placement.
    return {
      figure: parsedFigure,
      transform: placement,
      resolvedStartPose: applyTransform(placement, parsedFigure.startPose),
      resolvedEndPose: applyTransform(placement, parsedFigure.endPose),
    };
  });
  return {
    id: text(row.id, "sequence.id"),
    name: text(row.name, "sequence.name"),
    startTransform: transform(row.startTransform, "sequence.startTransform"),
    entries,
  };
}

export function emptyDance(now = new Date().toISOString()): Dance {
  return {
    id: "local-dance",
    name: "Untitled Dance",
    tempo: FALLBACK_TEMPO,
    createdAt: now,
    updatedAt: now,
    schemaVersion: DANCE_SCHEMA_VERSION,
    sequence: entriesToSequence([]),
  };
}

/** Accepts current Dance records and the old bare Sequence JSON export.
 * Unknown fields are discarded; future schema versions fail explicitly rather
 * than being silently misread. No database/catalogue lookup is needed. */
export function parseDance(value: unknown): Dance {
  const row = record(value, "expected an object");
  if (
    row.schemaVersion === undefined &&
    row.sequence === undefined &&
    Array.isArray(row.entries)
  ) {
    return {
      ...emptyDance(),
      name: text(row.name, "sequence.name"),
      sequence: sequence(row, 1),
    };
  }
  if (
    typeof row.schemaVersion !== "number" ||
    !Number.isInteger(row.schemaVersion) ||
    row.schemaVersion < 1 ||
    row.schemaVersion > DANCE_SCHEMA_VERSION
  )
    throw new Error(
      `Unsupported dance version. This app supports versions 1 to ${DANCE_SCHEMA_VERSION}.`,
    );
  const version = row.schemaVersion;
  const date = (value: unknown, path: string) => {
    const result = text(value, path, 50);
    if (!Number.isFinite(Date.parse(result))) invalid(path);
    return result;
  };
  const name = text(row.name, "name").trim();
  if (!name) invalid("name is required");
  return {
    id: text(row.id, "id"),
    name,
    tempo: number(row.tempo, "tempo", MIN_TEMPO, MAX_TEMPO),
    createdAt: date(row.createdAt, "createdAt"),
    updatedAt: date(row.updatedAt, "updatedAt"),
    schemaVersion: DANCE_SCHEMA_VERSION,
    sequence: sequence(row.sequence, version),
    ...(row.notes === undefined
      ? {}
      : { notes: text(row.notes, "notes", 10_000) }),
    ...(row.music === undefined
      ? {}
      : { music: text(row.music, "music", 2000) }),
  };
}

export function parseDanceJSON(json: string): Dance {
  if (new TextEncoder().encode(json).byteLength > MAX_DANCE_BYTES)
    throw new Error("Dance files must be smaller than 2 MB.");
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw new Error("This file is not valid JSON.");
  }
  return parseDance(value);
}
