import { DEFAULT_TANGO_TIMING, type TangoTiming } from "../dance/fold.mts";

/**
 * The viewer's own playback timing settings, kept in this browser's
 * localStorage so they apply to every dance they open here. They are a
 * viewing preference, not part of a dance: saves, exports and share
 * links don't carry them, and another person sees the defaults.
 */
export const TIMING_SETTINGS_KEY = "milonga-studio:tango-timing";

/** The range each setting may take (TangoTiming). */
export const TANGO_TIMING_RANGE: Readonly<
  Record<keyof TangoTiming, { min: number; max: number }>
> = {
  slowShare: { min: 0.5, max: 1 },
  softArrival: { min: 0, max: 1 },
  softTurn: { min: 0, max: 1 },
};

/** Settings read back from storage: each field a number within its
 *  range, else the default for that field. Anything unreadable gives
 *  the defaults. */
export function parseTangoTiming(stored: string | null): TangoTiming {
  let value: unknown;
  try {
    value = stored === null ? null : JSON.parse(stored);
  } catch {
    value = null;
  }
  const record =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  const field = (key: keyof TangoTiming): number => {
    const raw = record[key];
    const { min, max } = TANGO_TIMING_RANGE[key];
    return typeof raw === "number" && Number.isFinite(raw)
      ? Math.min(max, Math.max(min, raw))
      : DEFAULT_TANGO_TIMING[key];
  };
  return {
    slowShare: field("slowShare"),
    softArrival: field("softArrival"),
    softTurn: field("softTurn"),
  };
}

/** Whether `timing` is the default (DEFAULT_TANGO_TIMING). */
export function isDefaultTangoTiming(timing: TangoTiming): boolean {
  return (Object.keys(DEFAULT_TANGO_TIMING) as (keyof TangoTiming)[]).every(
    (key) => Math.abs(timing[key] - DEFAULT_TANGO_TIMING[key]) < 1e-9,
  );
}

/** Loads the settings; the defaults where storage is unavailable. */
export function loadTangoTiming(): TangoTiming {
  try {
    return parseTangoTiming(window.localStorage.getItem(TIMING_SETTINGS_KEY));
  } catch {
    return { ...DEFAULT_TANGO_TIMING };
  }
}

/** Saves the settings, or forgets them when they are the defaults (so a
 *  later change of default applies). Fails silently where storage is
 *  unavailable: the settings then last until the page is closed. */
export function saveTangoTiming(timing: TangoTiming): void {
  try {
    if (isDefaultTangoTiming(timing))
      window.localStorage.removeItem(TIMING_SETTINGS_KEY);
    else
      window.localStorage.setItem(TIMING_SETTINGS_KEY, JSON.stringify(timing));
  } catch {
    // Storage unavailable (private mode, blocked): keep them in memory.
  }
}
