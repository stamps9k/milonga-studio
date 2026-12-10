import type { Ref } from "react";
import { youtubeEmbedURL, type YouTubeSong } from "../libs/browser/youtube.mts";
import YouTubePlayer, { type YouTubePlayerHandle } from "./YouTubePlayer";

interface Props {
  song: YouTubeSong | null;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  playerRef: Ref<YouTubePlayerHandle>;
  onReady: () => void;
  onStateChange: (state: number) => void;
  onError: (message: string) => void;
  message: string | null;
}

/** Unmount the iframe whenever the disclosure closes so a hidden player cannot
 * keep playing. Reopening loads the song at its supplied starting timestamp. */
const MusicPanel = ({
  song,
  expanded,
  onExpandedChange,
  playerRef,
  onReady,
  onStateChange,
  onError,
  message,
}: Props) => (
  <details
    className="music-panel card"
    open={expanded}
    onToggle={(event) => onExpandedChange(event.currentTarget.open)}>
    <summary className="music-panel-toggle">
      <span className="eyebrow">Music</span>
      <span className="music-panel-chevron" aria-hidden="true">
        ▾
      </span>
    </summary>
    <div className="music-panel-content">
      {song && expanded ? (
        <YouTubePlayer
          key={youtubeEmbedURL(song)}
          song={song}
          ref={playerRef}
          onReady={onReady}
          onStateChange={onStateChange}
          onError={onError}
        />
      ) : (
        <div
          className="music-player-placeholder"
          role="img"
          aria-label="YouTube player placeholder, 200 by 200 pixels">
          <span>YouTube player</span>
          <span className="small text-body-secondary">No song selected</span>
        </div>
      )}
    </div>
    {message && (
      <p role="status" className="small text-body-secondary px-3 pb-3 mb-0">
        {message}
      </p>
    )}
  </details>
);

export default MusicPanel;
