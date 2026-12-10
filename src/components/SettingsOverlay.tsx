import { useState } from "react";

import { capitalize } from "./styleGroups.mts";
import type { TangoTiming } from "../libs/dance/fold.mts";
import {
  TANGO_TIMING_RANGE,
  isDefaultTangoTiming,
} from "../libs/browser/timingSettings.mts";

interface SettingsOverlayProps {
  /** The dance style whose menu to show: the style of the dance's first
   *  figure (as for its default tempo). */
  style: string;
  tangoTiming: TangoTiming;
  onTangoTimingChange: (timing: TangoTiming) => void;
  onReset: () => void;
}

/** Each dance's menu heading; a style not listed shows its own name. */
const MENU_TITLES: Readonly<Record<string, string>> = {
  tango: "Ballroom tango",
  waltz: "Waltz",
  "cha-cha": "Cha-cha",
  "argentine tango": "Argentine tango",
};

/** The ballroom tango sliders, with the wording a dancer would use. */
const SLIDERS: {
  key: keyof TangoTiming;
  label: string;
  unit: string;
  help: string;
}[] = [
  {
    key: "slowShare",
    label: "Step takes",
    unit: "of a slow",
    help: "How much of a slow the foot takes to land (quicks scale with it). 100% is an even glide.",
  },
  {
    key: "softArrival",
    label: "Soft arrival",
    unit: "",
    help: "How long the body keeps settling after the foot lands, slowing as it arrives. 0% stops dead.",
  },
  {
    key: "softTurn",
    label: "Soft turns",
    unit: "",
    help: "The same for turns. 0% keeps them sharp.",
  },
];

/**
 * Optional viewing settings, overlaid on the dance view under the dancer
 * toggles while a dance is loaded: collapsed to a Settings button until
 * opened, then scrolling within the view where it doesn't fit. Each
 * dance style has its own menu, chosen by `style`. For now only ballroom
 * tango's has settings, its step timing (TangoTiming); the others say
 * there are none yet. The settings are the viewer's own, kept in this
 * browser; only the defaults are checked against the figures, so other
 * values may draw an odd frame.
 */
const SettingsOverlay = ({
  style,
  tangoTiming,
  onTangoTimingChange,
  onReset,
}: SettingsOverlayProps) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="settings-overlay">
      <style>{`
        .settings-overlay {
          position: absolute;
          top: 3rem;
          right: 0.5rem;
          bottom: 0.5rem;
          z-index: 5;
          max-width: calc(100% - 1rem);
          display: flex;
          flex-direction: column;
          align-items: flex-end;
          font-size: 0.78rem;
          /* The box runs down to the bottom of the view so the panel can
             scroll within it; only the button and the panel take clicks. */
          pointer-events: none;
        }
        .settings-overlay > * {
          pointer-events: auto;
        }
        .settings-overlay .settings-toggle {
          flex: none;
          padding: 0.15rem 0.5rem;
          border: 1px solid var(--overlay-border-color);
          border-radius: 6px;
          background-color: rgba(20, 22, 28, 0.82);
          color: var(--bs-body-color, #ccc);
          font-size: 0.72rem;
        }
        .settings-overlay .settings-panel {
          min-height: 0;
          overflow-y: auto;
          margin-top: 0.25rem;
          width: 17rem;
          max-width: 100%;
          padding: 0.6rem 0.75rem;
          border: 1px solid var(--overlay-border-color);
          border-radius: 6px;
          background-color: rgba(20, 22, 28, 0.92);
        }
        .settings-overlay .settings-row {
          margin-bottom: 0.5rem;
        }
        .settings-overlay .settings-row label {
          display: flex;
          justify-content: space-between;
        }
        .settings-overlay .settings-help,
        .settings-overlay .settings-note {
          color: var(--bs-secondary-color, #999);
          font-size: 0.7rem;
        }
      `}</style>
      <button
        type="button"
        className="settings-toggle"
        aria-expanded={open}
        aria-controls="settings-panel"
        onClick={() => setOpen((value) => !value)}>
        {open ? "Close settings" : "Settings"}
      </button>
      {open && (
        <div
          id="settings-panel"
          className="settings-panel"
          role="group"
          aria-label="Settings">
          <div className="eyebrow mb-2">
            {MENU_TITLES[style] ?? capitalize(style)}
          </div>
          {style === "tango" ? (
            <>
              {SLIDERS.map(({ key, label, unit, help }) => {
                const { min, max } = TANGO_TIMING_RANGE[key];
                const percent = Math.round(tangoTiming[key] * 100);
                const id = `tango-timing-${key}`;
                return (
                  <div className="settings-row" key={key}>
                    <label htmlFor={id}>
                      <span>{label}</span>
                      <strong>
                        {percent}%{unit && ` ${unit}`}
                      </strong>
                    </label>
                    <input
                      id={id}
                      type="range"
                      className="form-range"
                      min={min * 100}
                      max={max * 100}
                      step={5}
                      value={percent}
                      onChange={(event) =>
                        onTangoTimingChange({
                          ...tangoTiming,
                          [key]: Number(event.target.value) / 100,
                        })
                      }
                    />
                    <div className="settings-help">{help}</div>
                  </div>
                );
              })}
              <div className="d-flex align-items-center gap-2">
                <button
                  type="button"
                  className="btn btn-outline-light btn-sm"
                  disabled={isDefaultTangoTiming(tangoTiming)}
                  onClick={onReset}>
                  Reset to defaults
                </button>
              </div>
              <div className="settings-note mt-2">
                Kept in this browser. Only the defaults are checked against
                every figure, so other settings may draw an odd frame.
              </div>
            </>
          ) : (
            <div className="settings-note">No settings for this dance yet.</div>
          )}
        </div>
      )}
    </div>
  );
};

export default SettingsOverlay;
