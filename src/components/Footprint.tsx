/**
 * One footprint from the site logo: a ball and a smaller heel, tilted. Drawn
 * solid in `color`, or as a faint outline when `filled` is false (a dancer
 * who is hidden). The colour is set on the circles themselves rather than
 * inherited from a group, so a stylesheet rule on `circle` can't hide it.
 */
interface FootprintProps {
  color: string;
  /** Degrees to turn the print, positive clockwise. */
  tilt: number;
  filled?: boolean;
  size?: number;
}

const Footprint = ({
  color,
  tilt,
  filled = true,
  size = 16,
}: FootprintProps) => {
  const paint = filled
    ? { fill: color, stroke: "none" }
    : { fill: "none", stroke: color, strokeWidth: 1, opacity: 0.6 };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 14 18"
      aria-hidden="true"
      focusable="false"
      style={{ display: "block", flexShrink: 0 }}>
      <g transform={`translate(7,9) rotate(${tilt})`}>
        <circle cy={-3.4} r={3.8} {...paint} />
        <circle cy={3.8} r={2.7} {...paint} />
      </g>
    </svg>
  );
};

export default Footprint;
