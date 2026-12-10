export interface YouTubePlayer {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  cueVideoById: (video: { videoId: string; startSeconds: number }) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  destroy: () => void;
}

interface PlayerOptions {
  events: {
    onReady: () => void;
    onStateChange: (event: { data: number }) => void;
    onError: (event: { data: number }) => void;
    onAutoplayBlocked: () => void;
  };
}

interface YouTubeAPI {
  Player: new (
    iframe: HTMLIFrameElement,
    options: PlayerOptions,
  ) => YouTubePlayer;
}

declare global {
  interface Window {
    YT?: YouTubeAPI;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let pending: Promise<YouTubeAPI> | null = null;

/** Share the official API script across song replacements/editor remounts.
 * Failed loads are retryable; closing a player never removes the shared API. */
export function loadYouTubePlayerAPI(): Promise<YouTubeAPI> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (pending) return pending;
  pending = new Promise<YouTubeAPI>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    const previous = window.onYouTubeIframeAPIReady;
    const cleanup = () => {
      window.clearTimeout(timeout);
      script.onerror = null;
      window.onYouTubeIframeAPIReady = previous;
    };
    const fail = () => {
      cleanup();
      script.remove();
      pending = null;
      reject(
        new Error("Couldn’t load YouTube. Close and reopen the song to retry."),
      );
    };
    const timeout = window.setTimeout(fail, 15000);
    script.onerror = fail;
    window.onYouTubeIframeAPIReady = () => {
      if (!window.YT?.Player) return fail();
      cleanup();
      resolve(window.YT);
      previous?.();
    };
    document.head.append(script);
  });
  return pending;
}
