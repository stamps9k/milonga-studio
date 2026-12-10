import { useCallback, useState } from "react";

import { DEFAULT_TANGO_TIMING, type TangoTiming } from "../libs/dance/fold.mts";
import {
  loadTangoTiming,
  saveTangoTiming,
} from "../libs/browser/timingSettings.mts";

/**
 * The viewer's ballroom tango timing settings (TangoTiming), loaded from
 * and saved to this browser (timingSettings.mts), with a reset back to
 * the defaults.
 */
export function useTangoTiming() {
  const [timing, setTimingState] = useState<TangoTiming>(loadTangoTiming);
  const setTiming = useCallback((next: TangoTiming) => {
    saveTangoTiming(next);
    setTimingState(next);
  }, []);
  const reset = useCallback(
    () => setTiming({ ...DEFAULT_TANGO_TIMING }),
    [setTiming],
  );
  return { timing, setTiming, reset };
}
