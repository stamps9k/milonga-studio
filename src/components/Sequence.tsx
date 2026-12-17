import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import AppDialog from "./AppDialog";

import { assessSequenceJoins } from "../libs/dance/join.mts";
import type { SequenceEntry } from "../libs/dance/sequence.mts";
import { describeJoin } from "./joinIssues.mts";

interface SequenceProps {
  entries: SequenceEntry[];
  /** Index into `entries` of the figure playing at the current beat (the
   *  same figure the timeline's segment bar highlights), or null. */
  currentEntry?: number | null;
  loading?: boolean;
  error?: string | null;
  /** Called with an entry's index when its chip is clicked, to jump
   *  playback to the start of that figure. Without it the chips are
   *  plain labels. */
  onSelect?: (index: number) => void;
  /** Called with an entry's index when its remove button is pressed. */
  onRemove?: (index: number) => void;
}

const Sequence = ({
  entries,
  currentEntry = null,
  loading,
  error,
  onSelect,
  onRemove,
}: SequenceProps) => {
  const [expanded, setExpanded] = useState(false);
  // A warning sits before any figure that doesn't follow on cleanly from
  // the one before it, with the reasons in its tooltip.
  const joins = useMemo(() => assessSequenceJoins(entries), [entries]);
  const stripRef = useRef<HTMLDivElement>(null);

  // Keep the playing figure's chip in view as playback moves into it. Only
  // the strip scrolls (not the page, as scrollIntoView could), and only
  // when the chip is partly or wholly outside the strip's visible width.
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip || currentEntry === null) return;
    const chip = strip.querySelector<HTMLElement>(
      `[data-entry-index="${currentEntry}"]`,
    );
    if (!chip) return;
    const stripBox = strip.getBoundingClientRect();
    const chipBox = chip.getBoundingClientRect();
    if (chipBox.left < stripBox.left) {
      strip.scrollLeft -= stripBox.left - chipBox.left + 8;
    } else if (chipBox.right > stripBox.right) {
      strip.scrollLeft += chipBox.right - stripBox.right + 8;
    }
  }, [currentEntry]);

  return (
    <div className="sequence-panel card p-3">
      <style>{`
        .seq-item {
          position: relative;
          flex-shrink: 0;
        }
        /* Remove button: a small red circle over the chip's top-right
           corner, shown while the chip is hovered or the button has
           keyboard focus. Hidden with opacity (not display) so it stays
           reachable with Tab. */
        .seq-remove {
          position: absolute;
          top: 0;
          right: 0;
          transform: translate(40%, -40%);
          width: 18px;
          height: 18px;
          padding: 0;
          border: none;
          border-radius: 50%;
          background-color: var(--bs-danger, #dc3545);
          color: #fff;
          font-size: 12px;
          line-height: 18px;
          text-align: center;
          opacity: 0;
          pointer-events: none;
          transition: opacity 0.12s ease-in-out;
        }
        /* The figure playing now, styled like the timeline's current
           segment. Bootstrap fades disabled buttons; the current chip
           stays at full strength so it stands out. */
        .seq-chip.current {
          background-color: var(--amber-dim);
          border-color: var(--amber-subtle, rgba(226, 165, 77, 0.35));
          color: var(--amber);
          font-weight: 600;
          opacity: 1;
        }
        /* Clickable chips keep the quiet look of the label chips (Bootstrap's
           outline-light hover would flood them white) and brighten
           slightly on hover, like the timeline's segments. */
        .seq-chip-select:not(.current) {
          color: var(--bs-secondary-color, #999);
          border-color: rgba(255, 255, 255, 0.25);
        }
        .seq-chip-select:not(.current):hover {
          background-color: rgba(255, 255, 255, 0.12);
          color: var(--bs-body-color, #ddd);
        }
        .seq-chip-select.current:hover {
          background-color: var(--amber-dim);
          color: var(--amber);
        }
        .seq-item:hover .seq-remove,
        .seq-remove:focus-visible {
          opacity: 1;
          pointer-events: auto;
        }
      `}</style>
      <div className="sequence-heading d-flex align-items-center justify-content-between mb-2">
        <div className="eyebrow">Sequence</div>
        <button
          className="btn btn-outline-light btn-sm p-1"
          type="button"
          aria-label="View full sequence"
          onClick={() => setExpanded(true)}>
          <svg
            width="13"
            height="13"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round">
            <path d="M7 3H3v4" />
            <path d="M13 3h4v4" />
            <path d="M3 13v4h4" />
            <path d="M17 13v4h-4" />
          </svg>
        </button>
      </div>

      {error && (
        <div className="text-danger small mb-2">
          Couldn’t add figure: {error}
        </div>
      )}

      {/* Top padding leaves room for the remove buttons, which sit
          half outside their chips and would otherwise be clipped by
          this scroll container. */}
      {/* eslint-disable jsx-a11y/no-noninteractive-tabindex -- This labeled scroll region needs focus for native keyboard scrolling. */}
      <div
        ref={stripRef}
        className="sequence-strip d-flex align-items-center flex-nowrap overflow-auto pt-2 pe-2 pb-2"
        style={{ minWidth: 0, maxWidth: "100%" }}
        role="region"
        aria-label="Dance sequence"
        tabIndex={0}>
        {entries.length === 0 && !loading && (
          <span className="text-body-secondary small">
            Select figures from the library to build a sequence.
          </span>
        )}

        {entries.map((entry, index) => {
          const join = joins[index];
          const reasons = join && !join.fits ? describeJoin(join) : [];
          return (
            <Fragment key={`${entry.figure.id}-${index}`}>
              {reasons.length > 0 && (
                <span
                  className="text-warning small me-2 flex-shrink-0"
                  role="img"
                  aria-label={`Doesn’t follow on cleanly: ${reasons.join("; ")}`}
                  title={`Doesn’t follow on cleanly:\n${reasons.join("\n")}`}>
                  ⚠
                </span>
              )}
              <span className="seq-item" data-entry-index={index}>
                {onSelect ? (
                  <button
                    type="button"
                    className={
                      "btn btn-outline-light seq-chip seq-chip-select" +
                      (index === currentEntry ? " current" : "")
                    }
                    aria-current={index === currentEntry ? "step" : undefined}
                    title={`Jump to the start of ${entry.figure.name}`}
                    onClick={() => onSelect(index)}>
                    {entry.figure.name}
                  </button>
                ) : (
                  <span
                    className={
                      "btn btn-outline-light seq-chip disabled" +
                      (index === currentEntry ? " current" : "")
                    }
                    aria-current={index === currentEntry ? "step" : undefined}>
                    {entry.figure.name}
                  </span>
                )}
                {onRemove && (
                  <button
                    type="button"
                    className="seq-remove"
                    aria-label={`Remove ${entry.figure.name} from the sequence`}
                    title="Remove from sequence"
                    onClick={() => onRemove(index)}>
                    ×
                  </button>
                )}
              </span>
              <span className="mx-2 flex-shrink-0"></span>
            </Fragment>
          );
        })}

        {loading && (
          <span className="btn btn-outline-light seq-chip disabled">
            Adding…
          </span>
        )}

        <button
          className="btn btn-outline-light p-2 flex-shrink-0"
          type="button"
          disabled
          title="Add figures from the figure library">
          <svg
            width="14"
            height="14"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round">
            <line x1="10" y1="3" x2="10" y2="17" />
            <line x1="3" y1="10" x2="17" y2="10" />
          </svg>
        </button>
      </div>
      {/* eslint-enable jsx-a11y/no-noninteractive-tabindex */}
      {expanded && (
        <AppDialog title="Dance sequence" onClose={() => setExpanded(false)}>
          <div className="modal-body">
            {entries.length === 0 ? (
              <p className="mb-0 text-body-secondary">
                No figures in the sequence yet.
              </p>
            ) : (
              <ol className="list-group list-group-numbered">
                {entries.map((entry, index) => (
                  <li
                    key={`${entry.figure.id}-${index}`}
                    className="list-group-item d-flex align-items-center gap-2">
                    <div className="flex-grow-1 text-break">
                      {entry.figure.name}
                      {joins[index] && !joins[index]!.fits && (
                        <div className="small text-warning">
                          {describeJoin(joins[index]!).join("; ")}
                        </div>
                      )}
                    </div>
                    {onRemove && (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-danger flex-shrink-0"
                        aria-label={`Remove ${entry.figure.name} from the sequence`}
                        onClick={() => onRemove(index)}>
                        Remove
                      </button>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>
          <div className="modal-footer">
            <button
              type="button"
              className="btn btn-outline-secondary"
              onClick={() => setExpanded(false)}>
              Close
            </button>
          </div>
        </AppDialog>
      )}
    </div>
  );
};

export default Sequence;
