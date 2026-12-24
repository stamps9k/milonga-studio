import type { Partner } from "../libs/dance/step.mts";
import { PARTNER_COLOR, PARTNER_NAME } from "../libs/render/canvasStyle.mts";
import Footprint from "./Footprint";

interface PartnerToggleProps {
  shown: Record<Partner, boolean>;
  onToggle: (partner: Partner) => void;
  /** Laid out in a row of controls (the full-screen bar) rather than
   *  floating over the canvas's top-right corner. */
  inline?: boolean;
}

/** The two prints lean towards each other, as in the site logo. */
const TILT: Record<Partner, number> = { lead: -12, follow: 12 };

/**
 * Show or hide each dancer, overlaid in the dance view's top-right corner
 * (or inline, in the full-screen bar). Each button is a toggle
 * (aria-pressed) showing a footprint in the partner's colour, solid while
 * the dancer is shown and an outline while hidden; its accessible name is
 * the partner's name. The last dancer still shown can't be hidden, so the
 * canvas is never empty while there is a sequence.
 */
const PartnerToggle = ({ shown, onToggle, inline }: PartnerToggleProps) => {
  const shownCount = (Object.keys(shown) as Partner[]).filter(
    (partner) => shown[partner],
  ).length;
  return (
    <div
      className={"partner-toggle" + (inline ? " inline" : "")}
      role="group"
      aria-label="Show or hide dancers">
      <style>{`
        .partner-toggle {
          position: absolute;
          top: 0.5rem;
          right: 0.5rem;
          display: flex;
          gap: 0.25rem;
          padding: 0.25rem;
          border-radius: 6px;
          background-color: rgba(20, 22, 28, 0.82);
        }
        .partner-toggle.inline {
          position: static;
          padding: 0;
          background: none;
        }
        .partner-toggle button {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 1.75rem;
          height: 1.75rem;
          padding: 0;
          border: 1px solid transparent;
          border-radius: 4px;
          background: none;
          cursor: pointer;
        }
        .partner-toggle button[aria-pressed="true"] {
          border-color: var(--overlay-border-color);
          background-color: rgba(255, 255, 255, 0.06);
        }
        .partner-toggle button:disabled {
          cursor: default;
        }
      `}</style>
      {(["lead", "follow"] as const).map((partner) => {
        const isShown = shown[partner];
        return (
          <button
            key={partner}
            type="button"
            aria-pressed={isShown}
            aria-label={PARTNER_NAME[partner]}
            disabled={isShown && shownCount === 1}
            title={
              isShown && shownCount === 1
                ? "At least one dancer stays shown"
                : `${isShown ? "Hide" : "Show"} the ${PARTNER_NAME[partner].toLowerCase()}`
            }
            onClick={() => onToggle(partner)}>
            <Footprint
              color={PARTNER_COLOR[partner]}
              tilt={TILT[partner]}
              filled={isShown}
            />
          </button>
        );
      })}
    </div>
  );
};

export default PartnerToggle;
