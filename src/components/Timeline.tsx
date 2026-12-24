import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  SEGMENT_PADDING,
  beatAtOffset,
  labelLeft,
  nameStart,
  segmentContent,
  segmentIndexAtBeat,
  type SegmentContent,
} from "./timelineLabels.mts";

/** One figure's stretch of the timeline, for the segment bar under the
 *  scrubber. */
export interface TimelineSegment {
  label: string;
  startBeat: number;
  endBeat: number;
}

interface TimelineProps {
  beat: number;
  /** One segment per figure, in order; empty for an empty sequence. */
  segments?: TimelineSegment[];
  /** Index into `segments` of the figure currently playing, or null. */
  currentSegment?: number | null;
  totalBeats: number;
  playing: boolean;
  onToggle: () => void;
  onSeek: (beat: number) => void;
  onStepBy: (delta: number) => void;
  /** Controls placed at the end of the transport row, after the time. */
  trailing?: ReactNode;
  /** The full-screen layout: the scrubber and segments across the top,
   *  and below them the transport buttons, the time, the playing figure's
   *  number and name, and `trailing`, like a video player's bar. */
  stacked?: boolean;
}

function formatBeats(value: number): string {
  return value.toFixed(1);
}

/** Measures text in the segment bar's font. One canvas serves every
 *  timeline; measuring needs no layout, so it is cheap to redo on resize. */
let measureContext: CanvasRenderingContext2D | null | undefined;
function textWidth(text: string, font: string): number {
  if (measureContext === undefined)
    measureContext = document.createElement("canvas").getContext("2d");
  if (!measureContext) return 0;
  measureContext.font = font;
  return measureContext.measureText(text).width;
}

const Timeline = ({
  beat,
  segments = [],
  currentSegment = null,
  totalBeats,
  playing,
  onToggle,
  onSeek,
  onStepBy,
  trailing,
  stacked = false,
}: TimelineProps) => {
  const disabled = totalBeats <= 0;
  const trackRef = useRef<HTMLDivElement>(null);
  const segmentsRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  // The beat under the pointer while it is over the scrubber or the
  // segment bar, and whether the scrubber's thumb is being dragged.
  const [hoverBeat, setHoverBeat] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  // The segment bar's width and font, for choosing what each segment
  // shows; kept up to date as the bar resizes.
  const [bar, setBar] = useState<{ width: number; font: string }>({
    width: 0,
    font: "",
  });

  // A drag can end with the pointer away from the scrubber, where its
  // pointerup doesn't reach the input, so listen on the window too.
  useEffect(() => {
    if (!dragging) return;
    const stop = () => setDragging(false);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, [dragging]);

  const hasSegments = totalBeats > 0 && segments.length > 0;
  useEffect(() => {
    const element = segmentsRef.current;
    if (!element) return;
    const update = () => {
      const style = getComputedStyle(element);
      setBar({
        width: element.clientWidth,
        font: `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasSegments]);

  // Each segment's width follows from its share of the beats (the bar has
  // no gaps), so what it shows is decided from measured text rather than
  // left to text-overflow, which would cut "12 Whisk" down to "1…".
  const contents = useMemo<SegmentContent[]>(
    () =>
      segments.map((segment, index) =>
        bar.width > 0 && totalBeats > 0
          ? segmentContent(
              (bar.width * (segment.endBeat - segment.startBeat)) / totalBeats,
              textWidth(String(index + 1), bar.font),
              textWidth(nameStart(segment.label), bar.font),
            )
          : "number and name",
      ),
    [segments, bar, totalBeats],
  );

  // The figure named in the floating label: the one under the thumb while
  // dragging, else the one under the pointer.
  const labelBeat = dragging ? beat : hoverBeat;
  const labelIndex =
    hasSegments && labelBeat !== null
      ? segmentIndexAtBeat(segments, labelBeat)
      : null;
  const labelSegment = labelIndex === null ? null : segments[labelIndex];

  // Centre the label over its beat, kept inside the track. Set directly on
  // the element after it is measured, so it never renders at a stale spot.
  useLayoutEffect(() => {
    const label = labelRef.current;
    const track = trackRef.current;
    const segmentBar = segmentsRef.current;
    if (!label || !track || !segmentBar || labelBeat === null) return;
    const barOffset =
      segmentBar.getBoundingClientRect().left -
      track.getBoundingClientRect().left;
    const x = barOffset + (labelBeat / totalBeats) * segmentBar.clientWidth;
    label.style.left = `${labelLeft(x, label.offsetWidth, track.clientWidth)}px`;
  });

  const pointerBeat = (clientX: number): number | null => {
    const segmentBar = segmentsRef.current;
    if (!segmentBar || totalBeats <= 0) return null;
    const box = segmentBar.getBoundingClientRect();
    return beatAtOffset(clientX - box.left, box.width, totalBeats);
  };

  return (
    <div
      className={
        "studio-timeline d-flex align-items-center gap-3" +
        (stacked ? " stacked" : "")
      }>
      <style>{`
        /* The segment bar is inset by half the range thumb's width
           (Bootstrap's 1rem thumb) on each side, because the thumb's
           centre -- which marks the position -- never reaches the
           input's outer edges. That keeps each segment boundary under
           the beat it represents. */
        .timeline-segments {
          display: flex;
          gap: 0;
          margin: 0 0.5rem;
          height: 1.25rem;
          /* Dense sequences must not paint past the scrubber. Labels can
             truncate while the range input remains usable at every beat. */
          overflow: hidden;
        }
        /* A segment shows its number, then as much of its name as fits
           (see timelineLabels.mts). Narrow segments show the number
           alone, centred; where even that doesn't fit it is aligned
           right so its left digits are the ones cut off. */
        .timeline-segment {
          display: flex;
          align-items: center;
          gap: ${SEGMENT_PADDING}px;
          min-width: 0;
          /* Padding and flex gaps between segments would impose a minimum
             width per figure. Use painted spacing instead, so even a dense
             bar fits its scrubber. */
          padding: 0 0 0 ${SEGMENT_PADDING}px;
          box-shadow: inset -2px 0 var(--bs-body-bg, #14161c);
          border: none;
          border-radius: 3px;
          background-color: rgba(255, 255, 255, 0.06);
          color: var(--bs-secondary-color, #999);
          font-size: 0.7rem;
          line-height: 1.25rem;
          white-space: nowrap;
          overflow: hidden;
          text-align: left;
          cursor: pointer;
        }
        .timeline-segment.number-only {
          justify-content: center;
          padding: 0 2px 0 0;
        }
        .timeline-segment.number-clipped {
          justify-content: flex-end;
          padding: 0 2px 0 0;
        }
        .timeline-segment-number {
          flex-shrink: 0;
          font-variant-numeric: tabular-nums;
        }
        .timeline-segment-name {
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .timeline-segment:hover {
          background-color: rgba(255, 255, 255, 0.12);
        }
        .timeline-segment.current {
          background-color: var(--amber-dim);
          color: var(--amber);
          font-weight: 600;
        }
        /* The floating figure label above the scrubber. Positioned by
           script (left), above the track; it never takes pointer events,
           so it can't steal the hover from the bar beneath it. */
        .timeline-label {
          position: absolute;
          bottom: 100%;
          margin-bottom: 0.375rem;
          z-index: 5;
          padding: 0.25rem 0.5625rem;
          border: 1px solid var(--amber-subtle, rgba(226, 165, 77, 0.35));
          border-radius: 6px;
          background-color: var(--bs-tertiary-bg, #262932);
          font-size: 0.75rem;
          line-height: 1.35;
          white-space: nowrap;
          pointer-events: none;
        }
        .timeline-label-name {
          color: var(--amber);
          font-weight: 600;
        }
        .timeline-label-beats {
          color: var(--bs-secondary-color, #999);
          font-size: 0.6875rem;
        }
        /* Stacked (full screen): the scrubber wraps onto its own row
           above the buttons, and the playing figure's name takes the
           space between the time and the trailing controls. */
        .studio-timeline.stacked {
          flex-wrap: wrap;
        }
        .studio-timeline.stacked .timeline-track {
          order: -1;
          flex: 0 0 100% !important;
          margin: 0 !important;
        }
        .studio-timeline.stacked .timeline-time {
          margin-left: 0;
        }
        .timeline-chapter {
          flex: 1;
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          color: var(--amber);
        }
      `}</style>
      <button
        className="btn btn-outline-light transport-btn p-2 d-flex align-items-center justify-content-center"
        type="button"
        disabled={disabled}
        title="Back 1 beat"
        onClick={() => onStepBy(-1)}>
        <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor">
          <rect x="3" y="3" width="2" height="14" />
          <polygon points="16,3 16,17 4,10" />
        </svg>
      </button>
      <button
        className="btn btn-accent transport-play p-2 d-flex align-items-center justify-content-center"
        type="button"
        disabled={disabled}
        title={playing ? "Pause" : "Play"}
        onClick={onToggle}>
        {playing ? (
          <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor">
            <rect x="5" y="2" width="4" height="16" />
            <rect x="11" y="2" width="4" height="16" />
          </svg>
        ) : (
          <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor">
            <polygon points="6,2 6,18 19,10" />
          </svg>
        )}
      </button>
      <button
        className="btn btn-outline-light transport-btn p-2 d-flex align-items-center justify-content-center"
        type="button"
        disabled={disabled}
        title="Forward 1 beat"
        onClick={() => onStepBy(1)}>
        <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor">
          <rect x="15" y="3" width="2" height="14" />
          <polygon points="4,3 4,17 16,10" />
        </svg>
      </button>
      {/* Flex items otherwise keep their min-content width: a long segment
          bar would widen the page even though the sequence strip scrolls. */}
      <div
        ref={trackRef}
        className="timeline-track flex-fill mx-2 d-flex flex-column"
        style={{ minWidth: 0, position: "relative" }}
        onPointerMove={(event) =>
          setHoverBeat(
            event.pointerType === "mouse" ? pointerBeat(event.clientX) : null,
          )
        }
        onPointerLeave={() => setHoverBeat(null)}>
        <input
          type="range"
          className="form-range"
          min={0}
          max={Math.max(totalBeats, 0.0001)}
          step={0.01}
          value={beat}
          disabled={disabled}
          onChange={(event) => onSeek(Number(event.target.value))}
          onPointerDown={() => setDragging(true)}
        />
        {/* One segment per figure, sized by its length in beats and
            numbered from 1. The figure playing now is highlighted;
            clicking a segment jumps to the start of that figure. */}
        {hasSegments && (
          <div className="timeline-segments" ref={segmentsRef}>
            {segments.map((segment, index) =>
              segment.endBeat > segment.startBeat ? (
                <button
                  key={index}
                  type="button"
                  className={
                    "timeline-segment" +
                    (index === currentSegment ? " current" : "") +
                    (contents[index] === "number and name"
                      ? ""
                      : contents[index] === "number"
                        ? " number-only"
                        : " number-clipped")
                  }
                  style={{
                    flexGrow: segment.endBeat - segment.startBeat,
                    flexBasis: 0,
                  }}
                  aria-label={`${index + 1}. ${segment.label} (beats ${formatBeats(segment.startBeat)}–${formatBeats(segment.endBeat)})`}
                  aria-current={index === currentSegment ? "step" : undefined}
                  onClick={() => onSeek(segment.startBeat)}>
                  <span className="timeline-segment-number">{index + 1}</span>
                  {contents[index] === "number and name" && (
                    <span className="timeline-segment-name">
                      {segment.label}
                    </span>
                  )}
                </button>
              ) : null,
            )}
          </div>
        )}
        {/* The full name of the figure under the pointer, or under the
            thumb while dragging, floating above the scrubber. It is
            decoration for pointer users: the segments' accessible names
            already carry the same text. */}
        {labelSegment && labelIndex !== null && (
          <div className="timeline-label" ref={labelRef} aria-hidden="true">
            <div className="timeline-label-name">
              {labelIndex + 1} · {labelSegment.label}
            </div>
            <div className="timeline-label-beats">
              beats {formatBeats(labelSegment.startBeat)}–
              {formatBeats(labelSegment.endBeat)}
            </div>
          </div>
        )}
      </div>
      <span className="timeline-time font-monospace text-body-secondary flex-shrink-0">
        {formatBeats(beat)} / {formatBeats(totalBeats)} beats
      </span>
      {stacked && (
        <span className="timeline-chapter">
          {currentSegment !== null && segments[currentSegment]
            ? `· ${currentSegment + 1} ${segments[currentSegment].label}`
            : ""}
        </span>
      )}
      {trailing}
    </div>
  );
};

export default Timeline;
