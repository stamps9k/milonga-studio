/** Status sits over the dance rather than the YouTube player, leaving both
 * native video interaction and the application's transport accessible. */
const MusicPlaybackFeedback = ({
  message,
  onCancel,
}: {
  message: string;
  onCancel: () => void;
}) => {
  return (
    <div className="music-playback-feedback">
      <div className="music-playback-status" role="status" aria-atomic="true">
        <span className="spinner-border spinner-border-sm" aria-hidden="true" />
        <span>{message}</span>
      </div>
      <button
        type="button"
        className="btn btn-sm btn-outline-secondary text-body"
        onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
};

export default MusicPlaybackFeedback;
