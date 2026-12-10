import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";

/**
 * Where playback should start when play is pressed at `current`: from
 * the beginning if the position is already at (or past) the end of the
 * sequence, otherwise from where it is. Without this, pressing play at
 * the end started playback and stopped it again on the very next frame,
 * so nothing happened.
 */
export function playbackStartBeat(current: number, totalBeats: number): number {
  return totalBeats > 0 && current >= totalBeats ? 0 : current;
}

interface UsePlaybackResult {
  beat: number;
  playing: boolean;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  seek: (beat: number) => void;
  stepBy: (delta: number) => void;
}

/**
 * Owns a scrub/playback position (in beats) over a sequence of the
 * given total length, advancing at `bpm` beats a minute while playing
 * (see useTempo). Doesn't know anything about dance data itself --
 * the 2D renderer and ActiveStep turn `beat` into an actual Pose via
 * sequencePoseAtBeat (see fold.mts).
 * An optional media clock supplies the beat instead of accumulating frame
 * deltas. Null samples freeze the position while that clock is unavailable.
 */
export function usePlayback(
  totalBeats: number,
  bpm: number,
  readBeat?: () => number | null,
): UsePlaybackResult {
  const [beat, setBeat] = useState(0);
  const [playing, setPlaying] = useState(false);
  const frameRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number | null>(null);
  const externalClock = Boolean(readBeat);
  const readExternalBeat = useEffectEvent(() => readBeat?.() ?? null);

  const clamp = useCallback(
    (value: number) => Math.min(Math.max(value, 0), Math.max(totalBeats, 0)),
    [totalBeats],
  );

  useEffect(() => {
    if (!playing) {
      lastTimeRef.current = null;
      return;
    }

    const tick = (time: number) => {
      if (lastTimeRef.current !== null) {
        const deltaSeconds = (time - lastTimeRef.current) / 1000;
        const external = externalClock ? readExternalBeat() : null;
        setBeat((current) => {
          if (
            externalClock &&
            (external === null || !Number.isFinite(external))
          )
            return current;
          const next = external ?? current + (deltaSeconds * bpm) / 60;
          if (next >= totalBeats) {
            setPlaying(false);
            return clamp(totalBeats);
          }
          return next;
        });
      }
      lastTimeRef.current = time;
      frameRef.current = requestAnimationFrame(tick);
    };

    frameRef.current = requestAnimationFrame(tick);
    return () => {
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current);
      }
    };
    // A tempo change restarts the loop so the new tempo applies from the
    // next frame. lastTimeRef keeps the previous frame's time across the
    // restart, so no playing time is lost or counted twice.
  }, [playing, totalBeats, clamp, bpm, externalClock]);

  const play = useCallback(() => {
    if (totalBeats <= 0) return;
    // Clamp first: the stored beat can sit past the end if the sequence
    // has since become shorter (see the clamp-on-read note below).
    setBeat((current) => playbackStartBeat(clamp(current), totalBeats));
    setPlaying(true);
  }, [totalBeats, clamp]);

  const pause = useCallback(() => setPlaying(false), []);

  const toggle = useCallback(() => {
    if (playing) {
      pause();
    } else {
      play();
    }
  }, [playing, play, pause]);

  const seek = useCallback((value: number) => setBeat(clamp(value)), [clamp]);

  const stepBy = useCallback(
    (delta: number) => setBeat((current) => clamp(clamp(current) + delta)),
    [clamp],
  );

  // Clamp on read rather than in an effect, so the position stays valid
  // if the sequence's length changes (e.g. it becomes shorter than where
  // we currently are) without an extra render.
  return { beat: clamp(beat), playing, play, pause, toggle, seek, stepBy };
}
