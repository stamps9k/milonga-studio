/** Layout for the music source. Native disclosure keeps it keyboard accessible
 * and starts it collapsed on each editor mount, without saved preferences. */
const MusicPanel = () => (
  <details className="music-panel card">
    <summary className="music-panel-toggle">
      <span className="eyebrow">Music</span>
      <span className="music-panel-chevron" aria-hidden="true">
        ▾
      </span>
    </summary>
    <div className="music-panel-content">
      <div
        className="music-player-placeholder"
        role="img"
        aria-label="YouTube player placeholder, 200 by 200 pixels">
        <span>YouTube player</span>
        <span className="small text-body-secondary">No song selected</span>
      </div>
    </div>
  </details>
);

export default MusicPanel;
