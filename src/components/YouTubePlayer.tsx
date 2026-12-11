import {
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useRef,
  type Ref,
} from "react";
import { youtubeEmbedURL, type YouTubeSong } from "../libs/browser/youtube.mts";
import {
  loadYouTubePlayerAPI,
  type YouTubePlayer as Player,
} from "../libs/browser/youtubePlayer.mts";

export interface YouTubePlayerHandle {
  isReady: () => boolean;
  playAt: (seconds: number) => void;
  cueAt: (seconds: number) => void;
  pause: () => void;
  unload: () => void;
  currentTime: () => number | null;
  duration: () => number | null;
}

interface Props {
  song: YouTubeSong;
  ref: Ref<YouTubePlayerHandle>;
  onReady: () => void;
  onStateChange: (state: number) => void;
  onError: (message: string) => void;
}

const YouTubePlayer = ({
  song,
  ref,
  onReady,
  onStateChange,
  onError,
}: Props) => {
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<Player | null>(null);
  const ready = useRef(false);
  const dispose = useRef<(() => void) | null>(null);
  const reportReady = useEffectEvent(onReady);
  const reportState = useEffectEvent(onStateChange);
  const reportError = useEffectEvent(onError);
  useImperativeHandle(
    ref,
    () => ({
      isReady: () => ready.current,
      playAt: (seconds) => {
        if (!ready.current) return;
        player.current?.seekTo(seconds, true);
        player.current?.playVideo();
      },
      // seekTo from YouTube's cued state can start playback. Cue instead when
      // scrubbing so even the first seek after loading remains silent.
      cueAt: (seconds) => {
        if (!ready.current) return;
        player.current?.cueVideoById({
          videoId: song.videoId,
          startSeconds: seconds,
        });
      },
      pause: () => {
        if (ready.current) player.current?.pauseVideo();
      },
      unload: () => dispose.current?.(),
      currentTime: () =>
        ready.current ? (player.current?.getCurrentTime() ?? null) : null,
      duration: () =>
        ready.current ? (player.current?.getDuration() ?? null) : null,
    }),
    [song.videoId],
  );

  useEffect(() => {
    let cancelled = false;
    let instance: Player | null = null;
    let readyTimeout: number | undefined;
    // YouTube's destroy() removes its iframe. React owns only the surrounding
    // host so API teardown and StrictMode remounts cannot remove React nodes.
    const container = host.current;
    if (!container) return;
    const element = document.createElement("iframe");
    element.className = "music-player";
    element.title = "YouTube music player";
    element.width = "200";
    element.height = "200";
    element.src = youtubeEmbedURL(song, window.location.origin);
    element.referrerPolicy = "strict-origin-when-cross-origin";
    element.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    element.allowFullscreen = true;
    container.append(element);
    void loadYouTubePlayerAPI()
      .then((api) => {
        if (cancelled) return;
        readyTimeout = window.setTimeout(() => {
          if (!cancelled)
            reportError(
              "YouTube isn’t responding. Close and reopen the song to retry.",
            );
        }, 15000);
        instance = new api.Player(element, {
          events: {
            onReady: () => {
              if (cancelled) return;
              window.clearTimeout(readyTimeout);
              ready.current = true;
              reportReady();
            },
            onStateChange: ({ data }) => {
              if (!cancelled) reportState(data);
            },
            onError: () => {
              window.clearTimeout(readyTimeout);
              if (!cancelled)
                reportError(
                  "YouTube couldn’t play this song. Try another link or close and reopen it.",
                );
            },
            onAutoplayBlocked: () => {
              if (!cancelled)
                reportError(
                  "Your browser blocked playback. Press the dance’s Play button again, or start the video directly.",
                );
            },
          },
        });
        player.current = instance;
      })
      .catch((error: unknown) => {
        if (!cancelled)
          reportError(
            error instanceof Error ? error.message : "Couldn’t load YouTube.",
          );
      });
    const teardown = () => {
      if (cancelled) return;
      cancelled = true;
      window.clearTimeout(readyTimeout);
      ready.current = false;
      player.current = null;
      instance?.destroy();
      element.remove();
    };
    dispose.current = teardown;
    return () => {
      teardown();
      if (dispose.current === teardown) dispose.current = null;
    };
  }, [song]);

  return <div ref={host} className="music-player-host" />;
};

export default YouTubePlayer;
