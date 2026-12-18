import express, { type Request, type Response } from "express";
import { db } from "./db.mts";
import { sendApiError } from "./errors.mts";
import {
  assembleFigure,
  assembleSequence,
  assembleDance,
  figureSyllabus,
} from "./assemble.mts";
import type { FigureSummary } from "../src/libs/dance/step.mts";
import type { DanceSummary } from "../src/libs/dance/dance.mts";

const dance_routes = express.Router();

/** Parses a route param as a positive integer id, or responds 400 and
 *  returns null so the caller can bail out of the handler. Express 5
 *  types route params as `string | string[]` (wildcard patterns like
 *  `{*splat}` can produce arrays), even though a plain `:id` segment
 *  like these routes use is always a single string at runtime -- an
 *  array here would mean something unexpected reached this route, so
 *  it's treated as an invalid id rather than asserted away. */
function parseId(raw: string | string[], res: Response): number | null {
  if (Array.isArray(raw)) {
    res
      .status(400)
      .json({ success: false, error: `Invalid id: ${raw.join(",")}` });
    return null;
  }
  // Reject values that could round to another id or fail during SQLite binding.
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) {
    res.status(400).json({ success: false, error: `Invalid id: ${raw}` });
    return null;
  }
  return id;
}

// ---------------------------------------------------------------------
// Figures
// ---------------------------------------------------------------------

interface FigureSummaryRow {
  id: number;
  name: string;
  style: string;
}

// Lightweight summaries for browsing (e.g. the step/figure library) --
// the full nested Figure (with steps and poses expanded) is only worth
// paying for once a specific figure is actually selected.
dance_routes.get("/api/figures", (req: Request, res: Response) => {
  try {
    const rows = db
      .prepare("SELECT id, name, style FROM figures ORDER BY name")
      .all() as FigureSummaryRow[];
    // Ids are stringified here to match Figure.id's convention elsewhere
    // (see assembleFigure) -- callers shouldn't see numeric ids from one
    // endpoint and string ids from another.
    const figures: FigureSummary[] = rows.map((row) => {
      const syllabus = figureSyllabus(row.id);
      return {
        id: String(row.id),
        name: row.name,
        style: row.style,
        ...(syllabus.length > 0 ? { syllabus } : {}),
      };
    });
    res.json({ success: true, message: figures });
  } catch (err) {
    sendApiError(req, res, err);
  }
});

dance_routes.get("/api/figures/:id", (req: Request, res: Response) => {
  const id = parseId(req.params.id, res);
  if (id === null) return;
  try {
    res.json({ success: true, message: assembleFigure(id) });
  } catch (err) {
    sendApiError(req, res, err, { entity: "figure", id });
  }
});

// ---------------------------------------------------------------------
// Sequences
// ---------------------------------------------------------------------

dance_routes.get("/api/sequences/:id", (req: Request, res: Response) => {
  const id = parseId(req.params.id, res);
  if (id === null) return;
  try {
    res.json({ success: true, message: assembleSequence(id) });
  } catch (err) {
    sendApiError(req, res, err, { entity: "sequence", id });
  }
});

// ---------------------------------------------------------------------
// Dances
// ---------------------------------------------------------------------

interface DanceSummaryRow {
  id: number;
  sequenceId: number;
  name: string;
  tempo: number;
  updatedAt: string;
  /** Comma-separated distinct styles of the dance's figures, or null. */
  styles: string | null;
}

const sequenceFigureIdsStmt = db.prepare(
  "SELECT DISTINCT figure_id FROM sequence_entries WHERE sequence_id = ?",
);

/** The syllabuses every figure of a sequence follows (see
 *  DanceSummary.syllabus): empty if any figure has none recorded, or the
 *  figures share none, or the sequence is empty. */
function sharedSyllabus(sequenceId: number): string[] {
  const ids = (
    sequenceFigureIdsStmt.all(sequenceId) as { figure_id: number }[]
  ).map((row) => row.figure_id);
  if (ids.length === 0) return [];
  let shared = figureSyllabus(ids[0]);
  for (const id of ids.slice(1)) {
    const own = new Set(figureSyllabus(id));
    shared = shared.filter((syllabus) => own.has(syllabus));
  }
  return shared;
}

dance_routes.get("/api/dances", (req: Request, res: Response) => {
  try {
    const rows = db
      .prepare(
        `SELECT d.id, d.sequence_id AS sequenceId, d.name, d.tempo,
           d.updated_at AS updatedAt,
           (SELECT GROUP_CONCAT(DISTINCT f.style)
              FROM sequence_entries se JOIN figures f ON f.id = se.figure_id
             WHERE se.sequence_id = d.sequence_id) AS styles
         FROM dances d ORDER BY d.updated_at DESC`,
      )
      .all() as DanceSummaryRow[];
    // Stringify ids for the same reason as /api/figures: Dance.id is a
    // string everywhere else, so a client listing dances and then
    // opening one shouldn't see the id change type between endpoints.
    // A dance's style is its figures' style; see DanceSummary.style.
    const dances: DanceSummary[] = rows.map(
      ({ styles, sequenceId, ...row }) => {
        const distinct = styles ? styles.split(",") : [];
        const syllabus = sharedSyllabus(sequenceId);
        return {
          ...row,
          id: String(row.id),
          ...(syllabus.length > 0 ? { syllabus } : {}),
          style:
            distinct.length === 1
              ? distinct[0]
              : distinct.length === 0
                ? "other"
                : "mixed",
        };
      },
    );
    res.json({ success: true, message: dances });
  } catch (err) {
    sendApiError(req, res, err);
  }
});

dance_routes.get("/api/dances/:id", (req: Request, res: Response) => {
  const id = parseId(req.params.id, res);
  if (id === null) return;
  try {
    res.json({ success: true, message: assembleDance(id) });
  } catch (err) {
    sendApiError(req, res, err, { entity: "dance", id });
  }
});

// ---------------------------------------------------------------------
// Health check
// ---------------------------------------------------------------------

dance_routes.get("/api/hello", (_req: Request, res: Response) => {
  res.json({ success: true, message: "hello" });
});

export { dance_routes };
