import { useRef, type ReactNode, type Ref } from "react";

import type { SequenceEntry } from "../libs/dance/sequence.mts";
import type { Partner } from "../libs/dance/step.mts";
import { useKeepChipInView } from "../hooks/useKeepChipInView.mts";
import PartnerToggle from "./PartnerToggle";
import { ChipLabel } from "./Sequence";
import type { ViewMode } from "./Toolbar";

interface FullscreenBarProps {
  entries: SequenceEntry[];
  /** Index of the figure playing, or null. */
  currentEntry: number | null;
  /** Jump to the start of the figure at this index. */
  onSelect: (index: number) => void;
  /** The timeline, in its stacked layout, with `trailing` from here. */
  renderTimeline: (trailing: ReactNode) => ReactNode;
  shown: Record<Partner, boolean>;
  onToggleShown: (partner: Partner) => void;
  view: ViewMode;
  onViewChange: (view: ViewMode) => void;
  /** Where the 3D view puts its camera and view options (a portal
   *  target), between the 2D/3D switch and the exit button. */
  barSlotRef: Ref<HTMLSpanElement>;
  onExit: () => void;
}

/**
 * The bottom bar of full-screen playback, over the foot of the dance view:
 * the sequence chips (numbered, the playing one highlighted and kept in
 * view, a click jumping to that figure), then the timeline: scrubber and
 * numbered segments across, and under them the transport, the time and the
 * playing figure, then the Lead/Follow footprints, the 2D/3D switch, the
 * 3D view's camera and view options, and the exit button. It fades with the
 * top bar (see useControlsIdle).
 */
const FullscreenBar = ({
  entries,
  currentEntry,
  onSelect,
  renderTimeline,
  shown,
  onToggleShown,
  view,
  onViewChange,
  barSlotRef,
  onExit,
}: FullscreenBarProps) => {
  const stripRef = useRef<HTMLDivElement>(null);
  useKeepChipInView(stripRef, currentEntry);

  const trailing = (
    <span className="fullscreen-trailing">
      <PartnerToggle shown={shown} onToggle={onToggleShown} inline />
      <span className="fullscreen-view-toggle" role="group" aria-label="View">
        {(["2d", "3d"] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            aria-pressed={view === mode}
            onClick={() => onViewChange(mode)}>
            {mode.toUpperCase()}
          </button>
        ))}
      </span>
      <span className="fullscreen-slot" ref={barSlotRef} />
      <button
        type="button"
        className="fullscreen-button"
        title="Exit full screen (F)"
        aria-label="Exit full screen"
        onClick={onExit}>
        <ExitFullscreenIcon />
      </button>
    </span>
  );

  return (
    <div className="fullscreen-bar fullscreen-bottom fullscreen-fade">
      <div className="fullscreen-chips" ref={stripRef}>
        {entries.map((entry, index) => (
          <button
            key={`${entry.figure.id}-${index}`}
            type="button"
            data-entry-index={index}
            className={
              "fullscreen-chip" + (index === currentEntry ? " current" : "")
            }
            aria-current={index === currentEntry ? "step" : undefined}
            title={`Jump to the start of ${entry.figure.name}`}
            onClick={() => onSelect(index)}>
            <ChipLabel index={index} name={entry.figure.name} />
          </button>
        ))}
      </div>
      {renderTimeline(trailing)}
    </div>
  );
};

/** Four corners pointing in. */
export const ExitFullscreenIcon = () => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.7"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true">
    <path d="M7 3v4H3M13 3v4h4M7 17v-4H3M13 17v-4h4" />
  </svg>
);

/** Four corners pointing out. */
export const EnterFullscreenIcon = () => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.7"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true">
    <path d="M3 7V3h4M13 3h4v4M3 13v4h4M17 13v4h-4" />
  </svg>
);

export default FullscreenBar;
