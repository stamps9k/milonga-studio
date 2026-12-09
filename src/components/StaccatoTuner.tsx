interface StaccatoTunerProps {
  slowShare: number;
  softness: number;
  onChange: (slowShare: number, softness: number) => void;
}

/**
 * TUNING BRANCH ONLY (not for merging): two sliders for choosing ballroom
 * tango's step timing by eye. "Step takes" is how much of a slow the
 * step's action takes (50% is the current staccato, 100% an even glide;
 * quicks scale with it). "Soft arrival" lets the body keep settling
 * after the foot lands, slowing as it arrives instead of stopping dead
 * (0% is the current hard stop).
 */
const StaccatoTuner = ({
  slowShare,
  softness,
  onChange,
}: StaccatoTunerProps) => (
  <div className="d-flex align-items-center gap-3 flex-wrap mt-2">
    <span className="eyebrow">Tango timing (tuning)</span>
    <label className="d-flex align-items-center gap-2">
      Step takes
      <input
        type="range"
        min={50}
        max={100}
        step={5}
        value={Math.round(slowShare * 100)}
        onChange={(e) => onChange(Number(e.target.value) / 100, softness)}
      />
      <strong>{Math.round(slowShare * 100)}%</strong> of a slow
    </label>
    <label className="d-flex align-items-center gap-2">
      Soft arrival
      <input
        type="range"
        min={0}
        max={100}
        step={10}
        value={Math.round(softness * 100)}
        onChange={(e) => onChange(slowShare, Number(e.target.value) / 100)}
      />
      <strong>{Math.round(softness * 100)}%</strong>
    </label>
  </div>
);

export default StaccatoTuner;
