export interface YouTubeSong {
  videoId: string;
  startSeconds: number;
}

/** Only extract a video and optional timestamp; never embed a supplied URL.
 * Playlist parameters are discarded so one song cannot queue unrelated videos. */
export function parseYouTubeSong(input: string): YouTubeSong {
  const invalid = () => new Error("Paste a valid YouTube video link.");
  const text = input.trim();
  if (!text || text.length > 4096) throw invalid();
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch {
    throw invalid();
  }
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port
  )
    throw invalid();
  const host = url.hostname;
  const path = url.pathname.split("/").filter(Boolean);
  let videoId: string | null = null;
  if (host === "youtu.be" && path.length === 1) videoId = path[0];
  if (
    [
      "youtube.com",
      "www.youtube.com",
      "m.youtube.com",
      "music.youtube.com",
    ].includes(host)
  ) {
    if (url.pathname === "/watch") videoId = url.searchParams.get("v");
    else if (["embed", "shorts", "live"].includes(path[0]) && path.length === 2)
      videoId = path[1];
  }
  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) throw invalid();

  const timestamp =
    url.searchParams.get("t") ??
    url.searchParams.get("start") ??
    new URLSearchParams(url.hash.slice(1)).get("t");
  let startSeconds = 0;
  if (timestamp !== null) {
    const units = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i.exec(timestamp);
    startSeconds = /^\d+$/.test(timestamp)
      ? Number(timestamp)
      : units && timestamp
        ? Number(units[1] ?? 0) * 3600 +
          Number(units[2] ?? 0) * 60 +
          Number(units[3] ?? 0)
        : NaN;
    if (
      !Number.isSafeInteger(startSeconds) ||
      startSeconds < 0 ||
      startSeconds > 2_147_483_647
    )
      throw new Error(
        "Use a YouTube timestamp in seconds or a format like 1m30s.",
      );
  }
  return { videoId, startSeconds };
}

export function youtubeEmbedURL(song: YouTubeSong, origin?: string): string {
  const params = new URLSearchParams({
    controls: "0",
    autoplay: "0",
    playsinline: "1",
    start: String(song.startSeconds),
    enablejsapi: "1",
    disablekb: "1",
  });
  if (origin) params.set("origin", origin);
  return `https://www.youtube.com/embed/${song.videoId}?${params}`;
}
