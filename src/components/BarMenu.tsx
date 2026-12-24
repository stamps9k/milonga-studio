import { useEffect, useRef, useState, type ReactNode } from "react";

interface BarMenuProps {
  /** What the button shows. */
  label: ReactNode;
  /** The button's accessible name and tooltip. */
  title: string;
  /** Extra classes for the button (its size and look). */
  buttonClassName?: string;
  /** The menu's contents; `close` closes it (after a choice). */
  children: (close: () => void) => ReactNode;
}

/**
 * A button in the full-screen bar that opens a small panel upwards, above
 * the bar: the camera views and the view options. It closes on a second
 * click, a click elsewhere or Esc. While open the panel carries
 * `data-keeps-controls`, which keeps the bars from fading (see
 * useControlsIdle).
 */
const BarMenu = ({
  label,
  title,
  buttonClassName = "",
  children,
}: BarMenuProps) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return (
    <span className="bar-menu" ref={wrapRef}>
      <button
        type="button"
        className={"fullscreen-button " + buttonClassName}
        title={title}
        aria-label={title}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}>
        {label}
      </button>
      {open && (
        <div className="bar-menu-panel" data-keeps-controls="">
          {children(() => setOpen(false))}
        </div>
      )}
    </span>
  );
};

export default BarMenu;
