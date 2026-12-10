import { youtubeEmbedURL, type YouTubeSong } from "../libs/browser/youtube.mts";

interface Props {
  song: YouTubeSong | null;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
}

/** Unmount the iframe whenever the disclosure closes so a hidden player cannot
 * keep playing. Reopening loads the song at its supplied starting timestamp. */
const MusicPanel = ({ song, expanded, onExpandedChange }: Props) => (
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
        <iframe
          key={youtubeEmbedURL(song)}
          className="music-player"
          title="YouTube music player"
          width="200"
          height="200"
          src={youtubeEmbedURL(song)}
          referrerPolicy="strict-origin-when-cross-origin"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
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
  </details>
);

export default MusicPanel;
