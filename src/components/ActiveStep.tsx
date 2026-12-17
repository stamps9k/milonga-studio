import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from "react";

import { labelLeft } from "./timelineLabels.mts";

import {
  sequenceCurrentStepsAtBeat,
  arcRouteLength,
  sequenceDurationBeats,
} from "../libs/dance/fold.mts";
import type { DanceStep, Partner } from "../libs/dance/step.mts";
import type { SequenceEntry } from "../libs/dance/sequence.mts";

interface ActiveStepProps {
  entries: SequenceEntry[];
  /** Same scrub/playback position Canvas2D and Timeline use, in beats
   *  along the whole sequence -- this always describes whatever the
   *  scrubber is currently sitting on, not just the end state. */
  currentBeat: number;
}

const PARTNERS: readonly Partner[] = ["lead", "follow"];

const PARTNER_LABEL: Record<Partner, string> = {
  lead: "LEAD",
  follow: "FOLLOW",
};

const PARTNER_WIDTH: Record<Partner, string> = {
  lead: "30%",
  follow: "30%",
};

const PARTNER_COLOR: Record<Partner, string> = {
  lead: "var(--amber)",
  follow: "var(--teal)",
};

/** Short human-readable summary of a step for the status bar. Prefers
 *  the figure author's own technique name (DanceStep.label) when given;
 *  otherwise synthesizes one from the raw movement, since most seeded
 *  steps don't have a label yet. A zero-distance straight movement is a
 *  pivot (see the Movement doc comment in step.mts) rather than an
 *  actual travelling step. */
function describeStep(step: DanceStep): string {
  if (step.label) return step.label;

  const foot = step.foot === "left" ? "Left" : "Right";

  if (step.movement.type === "straight") {
    if (step.movement.distance === 0) return `${foot} · pivot`;
    return `${foot} · ${Math.round(step.movement.direction)}° × ${step.movement.distance.toFixed(2)}`;
  }

  const way = step.movement.curvature > 0 ? "right" : "left";
  return `${foot} · arc ${way} × ${arcRouteLength(step.movement).toFixed(2)}`;
}

/** Whether a cell's text is cut short by its ellipsis. */
function isTruncated(cell: HTMLElement): boolean {
  return cell.scrollWidth > cell.clientWidth + 1;
}

const ActiveStep = ({ entries, currentBeat }: ActiveStepProps) => {
  const totalBeats = useMemo(() => sequenceDurationBeats(entries), [entries]);

  const info = useMemo(() => {
    if (entries.length === 0) return null;
    const forFold = entries.map((entry) => ({
      figure: entry.figure,
      transform: entry.transform,
    }));
    return sequenceCurrentStepsAtBeat(forFold, currentBeat);
  }, [entries, currentBeat]);

  // One entry per cell of the bar: its heading, the heading's colour and
  // the full value, so a cell's tooltip shows the whole of what the cell
  // may have had to cut short.
  const cells: {
    key: string;
    heading: string;
    color?: string;
    value: string;
  }[] = [
    {
      key: "beat",
      heading: "BEAT",
      value: `${currentBeat.toFixed(1)} / ${totalBeats.toFixed(1)}`,
    },
    {
      key: "figure",
      heading: "FIGURE",
      color: "var(--amber)",
      value: info ? info.figureName : "—",
    },
    ...PARTNERS.map((partner) => {
      const step = info ? info.steps[partner] : null;
      return {
        key: partner,
        heading: PARTNER_LABEL[partner],
        color: PARTNER_COLOR[partner],
        value: step
          ? describeStep(step) + (step.contact === "air" ? " (air)" : "")
          : "resting",
      };
    }),
  ];

  const barRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  // The cell under the mouse, if its text was cut short when the mouse
  // arrived. The tooltip reads the cell's current value on each render,
  // so it follows playback.
  const [hovered, setHovered] = useState<string | null>(null);

  // Place the tooltip above its cell, aligned with the cell's left edge
  // but kept inside the bar, and show it only while the cell is still cut
  // short (a shorter step name during playback may fit).
  useLayoutEffect(() => {
    const tip = tipRef.current;
    const bar = barRef.current;
    if (!tip || !bar || hovered === null) return;
    const cell = bar.querySelector<HTMLElement>(`[data-cell="${hovered}"]`);
    if (!cell) return;
    tip.style.visibility = isTruncated(cell) ? "visible" : "hidden";
    const cellLeft =
      cell.getBoundingClientRect().left - bar.getBoundingClientRect().left;
    tip.style.left = `${labelLeft(
      cellLeft + tip.offsetWidth / 2,
      tip.offsetWidth,
      bar.clientWidth,
    )}px`;
  });

  const hoveredCell = cells.find((cell) => cell.key === hovered);

  const cellProps = (key: string) => ({
    "data-cell": key,
    onMouseEnter: (event: MouseEvent<HTMLSpanElement>) =>
      setHovered(isTruncated(event.currentTarget) ? key : null),
    onMouseLeave: () => setHovered(null),
  });

  return (
    <div
      ref={barRef}
      className="active-step d-flex align-items-center px-4 py-3 border-top font-monospace"
      style={{ position: "relative" }}>
      <style>{`
        /* Full text of a cell that is cut short, shown above it while
           the mouse is over it. Styled like the timeline's figure label.
           The cells' own text is the accessible content (screen readers
           don't truncate), so this is aria-hidden. */
        .active-step-tip {
          position: absolute;
          bottom: 100%;
          margin-bottom: 0.25rem;
          z-index: 5;
          max-width: 100%;
          padding: 0.25rem 0.5625rem;
          border: 1px solid var(--amber-subtle, rgba(226, 165, 77, 0.35));
          border-radius: 6px;
          background-color: var(--bs-tertiary-bg, #262932);
          color: var(--bs-body-color);
          line-height: 1.35;
          white-space: normal;
          overflow-wrap: anywhere;
          pointer-events: none;
        }
      `}</style>
      <span
        {...cellProps("beat")}
        className="text-body-secondary text-truncate d-inline-block flex-shrink-0 border-end pe-3"
        style={{ width: "17%" }}>
        BEAT <span className="text-body fw-bold">{currentBeat.toFixed(1)}</span>{" "}
        / {totalBeats.toFixed(1)}
      </span>

      <span
        {...cellProps("figure")}
        className="text-body-secondary text-truncate d-inline-block flex-shrink-0 border-end ps-3 pe-3"
        style={{ width: "23%" }}>
        FIGURE{" "}
        <span className="fw-bold" style={{ color: "var(--amber)" }}>
          {info ? info.figureName : "—"}
        </span>
      </span>

      {PARTNERS.map((partner) => {
        const step = info ? info.steps[partner] : null;
        return (
          <span
            key={partner}
            {...cellProps(partner)}
            className={
              "text-body-secondary text-truncate d-inline-block flex-shrink-0 ps-3" +
              (partner === "lead" ? " border-end pe-3" : "")
            }
            style={{ width: PARTNER_WIDTH[partner] }}>
            <span className="fw-bold" style={{ color: PARTNER_COLOR[partner] }}>
              {PARTNER_LABEL[partner]}
            </span>{" "}
            {step ? (
              <span className="text-body">
                {describeStep(step)}
                {step.contact === "air" && (
                  <span
                    className="ms-1 small"
                    style={{ color: PARTNER_COLOR[partner] }}>
                    (air)
                  </span>
                )}
              </span>
            ) : (
              <span className="text-body-secondary">resting</span>
            )}
          </span>
        );
      })}

      {hoveredCell && (
        <div
          ref={tipRef}
          className="active-step-tip"
          role="tooltip"
          aria-hidden="true">
          <span
            className="fw-bold"
            style={{
              color: hoveredCell.color ?? "var(--bs-secondary-color)",
            }}>
            {hoveredCell.heading}
          </span>{" "}
          {hoveredCell.value}
        </div>
      )}
    </div>
  );
};

export default ActiveStep;
