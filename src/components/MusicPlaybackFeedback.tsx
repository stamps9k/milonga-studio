/** Status sits over the dance rather than the YouTube player, leaving both
 * native video interaction and the application's transport accessible. */
const MusicPlaybackFeedback = ({ message }: { message: string }) => {
  return (
    <div className="music-playback-feedback" role="status" aria-atomic="true">
      <span className="spinner-border spinner-border-sm" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
};

export default MusicPlaybackFeedback;
