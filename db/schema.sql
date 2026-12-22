-- Milonga Studio schema
--
-- Mirrors the TypeScript data model in src/libs/dance/*.mts:
--   DanceStep -> Pose -> Figure -> Sequence -> Dance
--
-- Normalization notes:
--   - Value objects with no independent identity outside their parent
--     (foot_states, partner_poses) use composite primary keys rather than
--     surrogate ids.
--   - Movement is a discriminated union (straight | arc) in the type
--     model. Rather than one row with a type column and a set of nullable
--     columns that only apply to one branch, each variant gets its own
--     child table keyed on movement_id, so no row can carry columns that
--     don't apply to its type.
--   - Ordering (DanceStep within a Figure, SequenceEntry within a
--     Sequence) has no implicit meaning in a SQL table, so both carry an
--     explicit ordinal column with a uniqueness constraint.
--
-- SQLite does not enforce foreign keys by default -- every connection
-- must run `PRAGMA foreign_keys = ON;` before use.

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------
-- Pose: resolved state of both partners at one instant.
-- (Pose itself has no scalar fields -- it's just an anchor id that
-- partner_poses hang off.)
-- ---------------------------------------------------------------------

CREATE TABLE poses (
	id INTEGER PRIMARY KEY
);

CREATE TABLE partner_poses (
	pose_id     INTEGER NOT NULL REFERENCES poses(id) ON DELETE CASCADE,
	partner     TEXT    NOT NULL CHECK (partner IN ('lead', 'follow')),
	orientation REAL    NOT NULL, -- degrees, frame/torso heading
	rise        REAL    NOT NULL, -- vertical displacement, metres
	body_offset_x REAL NOT NULL DEFAULT 0, -- horizontal pelvis offset, floor vector in metres
	body_offset_y REAL NOT NULL DEFAULT 0,
	chest_turn  REAL    NOT NULL DEFAULT 0 CHECK (chest_turn BETWEEN -90 AND 90), -- degrees the upper body is turned from the hips (PartnerPose.chestTurn); 0 = square
	lean_forward REAL   NOT NULL DEFAULT 0 CHECK (lean_forward BETWEEN -30 AND 30), -- degrees the upper body leans forward from the hips, negative back (PartnerPose.lean); 0 = upright
	lean_right  REAL    NOT NULL DEFAULT 0 CHECK (lean_right BETWEEN -30 AND 30), -- degrees the upper body leans to its right, negative left (PartnerPose.lean); 0 = upright
	head_turn   REAL    NOT NULL DEFAULT 0 CHECK (head_turn BETWEEN -90 AND 90), -- degrees the head is turned clockwise from the chest (PartnerPose.head); 0 = facing the chest
	head_tilt   REAL    NOT NULL DEFAULT 0 CHECK (head_tilt BETWEEN -30 AND 30), -- degrees the head is tipped forward on the neck, negative back (PartnerPose.head); 0 = upright
	PRIMARY KEY (pose_id, partner)
);

CREATE TABLE foot_states (
	pose_id  INTEGER NOT NULL,
	partner  TEXT    NOT NULL,
	foot     TEXT    NOT NULL CHECK (foot IN ('left', 'right')),
	x        REAL    NOT NULL, -- floor position, floor units
	y        REAL    NOT NULL,
	weight   REAL    NOT NULL CHECK (weight >= 0 AND weight <= 1),
	direction REAL, -- degrees, which way the foot points; NULL = the partner's orientation (FootState.direction)
	PRIMARY KEY (pose_id, partner, foot),
	FOREIGN KEY (pose_id, partner) REFERENCES partner_poses(pose_id, partner) ON DELETE CASCADE
);

-- ---------------------------------------------------------------------
-- Movement: how a foot travels from its previous position to this one.
-- Discriminated union -- one row in `movements` per step, exactly one
-- matching child row in movement_straight or movement_arc depending on
-- `type`. Enforced by trigger below rather than a plain CHECK, since
-- SQLite CHECK constraints can't reference other tables.
-- ---------------------------------------------------------------------

CREATE TABLE movements (
	id   INTEGER PRIMARY KEY,
	type TEXT NOT NULL CHECK (type IN ('straight', 'arc'))
);

CREATE TABLE movement_straight (
	movement_id INTEGER PRIMARY KEY REFERENCES movements(id) ON DELETE CASCADE,
	direction   REAL NOT NULL, -- degrees, heading of travel on the floor
	distance    REAL NOT NULL  -- floor units
);

CREATE TABLE movement_arc (
	movement_id INTEGER PRIMARY KEY REFERENCES movements(id) ON DELETE CASCADE,
	curvature   REAL NOT NULL CHECK (curvature != 0), -- signed 1/radius; 0 must be 'straight' instead
	arc_length  REAL NOT NULL,
	set_off     REAL NOT NULL DEFAULT 0 -- degrees from the facing before the step; 0 = straight ahead
);

-- Further pieces of an arc route (Movement arc `then`), in order, each
-- setting off the way the one before ends. None for a single arc.
CREATE TABLE movement_arc_pieces (
	movement_id INTEGER NOT NULL REFERENCES movement_arc(movement_id) ON DELETE CASCADE,
	piece       INTEGER NOT NULL, -- 0-based, after the arc's own first piece
	curvature   REAL NOT NULL CHECK (curvature != 0),
	arc_length  REAL NOT NULL,
	PRIMARY KEY (movement_id, piece)
);

CREATE TRIGGER movement_straight_type_check
AFTER INSERT ON movement_straight
BEGIN
	SELECT RAISE(ABORT, 'movement_straight.movement_id must reference a movements row with type = straight')
	WHERE (SELECT type FROM movements WHERE id = NEW.movement_id) != 'straight';
END;

CREATE TRIGGER movement_arc_type_check
AFTER INSERT ON movement_arc
BEGIN
	SELECT RAISE(ABORT, 'movement_arc.movement_id must reference a movements row with type = arc')
	WHERE (SELECT type FROM movements WHERE id = NEW.movement_id) != 'arc';
END;

-- The two triggers above only run when a variant row is inserted. These
-- cover the other ways the pairing could break afterwards: re-pointing a
-- variant row at a different movement, or changing a movement's type
-- while its variant row still exists. Without them, an UPDATE could leave
-- a movement_straight row under an 'arc' movement, and assembleMovement
-- (api/assemble.mts) would then look for an arc row that isn't there.
-- Changing a movement's type is still possible: delete its old variant
-- row first, update the type, then insert the new variant row.

CREATE TRIGGER movement_straight_type_check_on_update
AFTER UPDATE OF movement_id ON movement_straight
BEGIN
	SELECT RAISE(ABORT, 'movement_straight.movement_id must reference a movements row with type = straight')
	WHERE (SELECT type FROM movements WHERE id = NEW.movement_id) != 'straight';
END;

CREATE TRIGGER movement_arc_type_check_on_update
AFTER UPDATE OF movement_id ON movement_arc
BEGIN
	SELECT RAISE(ABORT, 'movement_arc.movement_id must reference a movements row with type = arc')
	WHERE (SELECT type FROM movements WHERE id = NEW.movement_id) != 'arc';
END;

CREATE TRIGGER movement_type_change_check
AFTER UPDATE OF type ON movements
BEGIN
	SELECT RAISE(ABORT, 'movements.type cannot change while a movement_straight row references this movement')
	WHERE NEW.type != 'straight'
		AND EXISTS (SELECT 1 FROM movement_straight WHERE movement_id = NEW.id);
	SELECT RAISE(ABORT, 'movements.type cannot change while a movement_arc row references this movement')
	WHERE NEW.type != 'arc'
		AND EXISTS (SELECT 1 FROM movement_arc WHERE movement_id = NEW.id);
END;

-- ---------------------------------------------------------------------
-- Figure: a named, reusable piece of choreography, defined in its own
-- local floor frame (starts at the origin, facing 0 degrees).
-- ---------------------------------------------------------------------

CREATE TABLE figures (
	id                INTEGER PRIMARY KEY,
	name              TEXT    NOT NULL,
	style             TEXT    NOT NULL, -- free-form tag: 'tango', 'waltz', 'blues', ...
	beats_per_measure INTEGER NOT NULL,
	beat_unit         INTEGER NOT NULL, -- e.g. 4 for quarter-note beats
	start_pose_id     INTEGER NOT NULL REFERENCES poses(id),
	end_pose_id       INTEGER NOT NULL REFERENCES poses(id),
	-- Descriptive only (Figure.positions, Figure.turn): the named stances
	-- the figure starts and ends in (end NULL when it ends in exact foot
	-- positions) and the lead's turn in degrees, positive to the right.
	start_position    TEXT,
	end_position      TEXT,
	turn_degrees      REAL
);

-- Which syllabuses' (technique books') version of its dance a figure
-- follows (Figure.syllabus): one row per syllabus, none where no
-- syllabus is recorded. An organizing tag like figures.style.
CREATE TABLE figure_syllabuses (
	figure_id INTEGER NOT NULL REFERENCES figures(id) ON DELETE CASCADE,
	ordinal   INTEGER NOT NULL, -- position within Figure.syllabus
	syllabus  TEXT    NOT NULL CHECK (length(syllabus) > 0),
	PRIMARY KEY (figure_id, ordinal),
	UNIQUE (figure_id, syllabus)
);

CREATE TABLE dance_steps (
	id          INTEGER PRIMARY KEY,
	figure_id   INTEGER NOT NULL REFERENCES figures(id) ON DELETE CASCADE,
	step_index  INTEGER NOT NULL, -- position within figure.steps; SQL rows have no inherent order
	partner     TEXT    NOT NULL CHECK (partner IN ('lead', 'follow')),
	foot        TEXT    NOT NULL CHECK (foot IN ('left', 'right')),
	movement_id INTEGER NOT NULL REFERENCES movements(id),
	contact     TEXT    NOT NULL CHECK (contact IN ('floor', 'air')),
	weight      REAL    NOT NULL CHECK (weight >= 0 AND weight <= 1),
	weight_timing TEXT  NOT NULL DEFAULT 'even' CHECK (weight_timing IN ('even', 'late')), -- WeightTiming in step.mts
	orientation REAL    NOT NULL, -- degrees, absolute frame heading at end of step
	foot_direction REAL, -- degrees, which way the stepping foot points at the end; NULL = orientation (DanceStep.footDirection)
	twist       INTEGER NOT NULL DEFAULT 0 CHECK (twist IN (0, 1)), -- 1: the body turns over feet that keep pointing where they were; they follow on the next step (DanceStep.twist)
	swivel      TEXT CHECK (swivel IN ('ball', 'heel', 'middle')), -- where a foot turning on the floor pivots (DanceStep.swivel); NULL = the ball
	standing_swivel TEXT CHECK (standing_swivel IN ('ball', 'heel', 'middle')), -- where the standing foot pivots, where it differs from swivel (DanceStep.standingSwivel); NULL = as swivel
	body_arc    INTEGER CHECK (body_arc IN (0, 1)), -- NULL: the body arcs with up to 1/8 of the step's turn; 1: with all of it; 0: straight (DanceStep.bodyArc)
	steady_body INTEGER NOT NULL DEFAULT 1 CHECK (steady_body IN (0, 1)), -- 1: the body ignores the stepping foot's detour from a straight line; 0: it follows the weighted feet (DanceStep.steadyBody false)
	early_set_off INTEGER NOT NULL DEFAULT 1 CHECK (early_set_off IN (0, 1)), -- 1: a foot released by the step before sets off during its last quarter; 0: it waits for this step's count (DanceStep.earlySetOff false)
	pointed     INTEGER NOT NULL DEFAULT 0 CHECK (pointed IN (0, 1)), -- 1: the unweighted foot ends in a full pointed extension, heel raised, until its next step (DanceStep.pointed)
	smooth      INTEGER NOT NULL DEFAULT 0 CHECK (smooth IN (0, 1)), -- 1: the step moves evenly through its whole count, not staccato (DanceStep.smooth); only matters in tango
	chest_turn  REAL    NOT NULL DEFAULT 0 CHECK (chest_turn BETWEEN -90 AND 90), -- degrees the upper body is turned from the hips at the end of the step (DanceStep.chestTurn); 0 = square
	lean_forward REAL   NOT NULL DEFAULT 0 CHECK (lean_forward BETWEEN -30 AND 30), -- degrees the upper body leans forward from the hips at the end of the step, negative back (DanceStep.lean); 0 = upright
	lean_right  REAL    NOT NULL DEFAULT 0 CHECK (lean_right BETWEEN -30 AND 30), -- degrees it leans to its right, negative left (DanceStep.lean); 0 = upright
	head_turn   REAL    NOT NULL DEFAULT 0 CHECK (head_turn BETWEEN -90 AND 90), -- degrees the head is turned clockwise from the chest at the end of the step (DanceStep.head); 0 = facing the chest
	head_tilt   REAL    NOT NULL DEFAULT 0 CHECK (head_tilt BETWEEN -30 AND 30), -- degrees the head is tipped forward on the neck, negative back (DanceStep.head); 0 = upright
	rise        REAL    NOT NULL,
	body_offset_x REAL NOT NULL DEFAULT 0,
	body_offset_y REAL NOT NULL DEFAULT 0,
	rise_timing TEXT    NOT NULL DEFAULT 'even' CHECK (rise_timing IN ('even', 'late')), -- RiseTiming in step.mts
	footwork    TEXT, -- chart footwork such as 'HT' or 'T' (DanceStep.footwork); NULL = none given
	beat        REAL    NOT NULL, -- position within the measure
	duration    REAL    NOT NULL, -- in beats
	label       TEXT,
	UNIQUE (figure_id, step_index)
);

-- ---------------------------------------------------------------------
-- Sequence: an ordered chain of Figures placed on the floor.
-- ---------------------------------------------------------------------

CREATE TABLE floor_transforms (
	id       INTEGER PRIMARY KEY,
	x        REAL NOT NULL,
	y        REAL NOT NULL,
	rotation REAL NOT NULL -- degrees
);

CREATE TABLE sequences (
	id                  INTEGER PRIMARY KEY,
	name                TEXT    NOT NULL,
	start_transform_id  INTEGER NOT NULL REFERENCES floor_transforms(id)
);

CREATE TABLE sequence_entries (
	id                     INTEGER PRIMARY KEY,
	sequence_id            INTEGER NOT NULL REFERENCES sequences(id) ON DELETE CASCADE,
	entry_index            INTEGER NOT NULL, -- position within sequence.entries
	figure_id              INTEGER NOT NULL REFERENCES figures(id),
	transform_id           INTEGER NOT NULL REFERENCES floor_transforms(id),
	resolved_start_pose_id INTEGER NOT NULL REFERENCES poses(id),
	resolved_end_pose_id   INTEGER NOT NULL REFERENCES poses(id),
	UNIQUE (sequence_id, entry_index)
);

-- ---------------------------------------------------------------------
-- Dance: the top-level saved/shared record.
-- ---------------------------------------------------------------------

CREATE TABLE dances (
	id             INTEGER PRIMARY KEY,
	name           TEXT    NOT NULL,
	tempo          REAL    NOT NULL, -- bpm
	music          TEXT,
	notes          TEXT,
	created_at     TEXT    NOT NULL, -- ISO 8601
	updated_at     TEXT    NOT NULL,
	schema_version INTEGER NOT NULL,
	sequence_id    INTEGER NOT NULL REFERENCES sequences(id)
);
