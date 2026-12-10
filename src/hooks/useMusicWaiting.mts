import { useCallback, useEffect, useRef, useState } from "react";

type MusicWait = "loading" | "starting" | "buffering" | null;

/** Start the delay at the player event, not a later render. One cancellable
 * timer covers a continuous wait even when its reason changes. Playback,
 * pause or teardown clears feedback immediately; a later wait starts fresh. */
export function useMusicWaiting() {
  const reason = useRef<MusicWait>(null);
  const timer = useRef<number | undefined>(undefined);
  const [visible, setVisible] = useState<MusicWait>(null);

  const setWaiting = useCallback((next: MusicWait) => {
    const previous = reason.current;
    reason.current = next;
    if (next === null) {
      window.clearTimeout(timer.current);
      timer.current = undefined;
      setVisible(null);
    } else if (previous === null) {
      timer.current = window.setTimeout(() => {
        timer.current = undefined;
        setVisible(reason.current);
      }, 500);
    } else if (timer.current === undefined) {
      setVisible(next);
    }
  }, []);

  useEffect(() => () => window.clearTimeout(timer.current), []);
  return { waiting: visible, setWaiting };
}
