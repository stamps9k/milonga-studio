/** Map continuous routine time onto the repeated portion of a song. The
 * completed seconds keep the dance clock continuous when video time wraps. */
export function songPositionAtElapsed(
  elapsedSeconds: number,
  startSeconds: number,
  durationSeconds: number | null,
): { completedSeconds: number; videoSeconds: number } {
  const elapsed = Math.max(0, elapsedSeconds);
  const length = durationSeconds === null ? 0 : durationSeconds - startSeconds;
  const completedSeconds =
    Number.isFinite(length) && length > 0
      ? Math.floor(elapsed / length) * length
      : 0;
  return {
    completedSeconds,
    videoSeconds: startSeconds + elapsed - completedSeconds,
  };
}

export function songElapsedAtPosition(
  videoSeconds: number,
  startSeconds: number,
  completedSeconds: number,
): number {
  return completedSeconds + Math.max(0, videoSeconds - startSeconds);
}
