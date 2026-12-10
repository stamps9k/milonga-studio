import { useId, useState } from "react";
import AppDialog from "./AppDialog";
import {
  parseYouTubeSong,
  type YouTubeSong,
} from "../libs/browser/youtube.mts";

interface Props {
  song: YouTubeSong | null;
  onOpen: (song: YouTubeSong) => void;
  onClose: () => void;
}

const MusicControls = ({ song, onOpen, onClose }: Props) => {
  const [dialogOpen, setDialogOpen] = useState(false);
  return (
    <>
      <div className="dropdown">
        <button
          type="button"
          className="btn btn-sm btn-link text-body text-decoration-none dropdown-toggle"
          data-bs-toggle="dropdown"
          aria-expanded="false">
          Music
        </button>
        <ul className="dropdown-menu shadow">
          <li>
            <button
              type="button"
              className="dropdown-item"
              onClick={() => setDialogOpen(true)}>
              Open Song…
            </button>
          </li>
          <li>
            <button
              type="button"
              className="dropdown-item"
              disabled={!song}
              onClick={onClose}>
              Close Song
            </button>
          </li>
        </ul>
      </div>
      {dialogOpen && (
        <OpenSongDialog
          onClose={() => setDialogOpen(false)}
          onOpen={(next) => {
            onOpen(next);
            setDialogOpen(false);
          }}
        />
      )}
    </>
  );
};

const OpenSongDialog = ({ onOpen, onClose }: Omit<Props, "song">) => {
  const id = useId();
  const [url, setURL] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <AppDialog title="Open Song" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          try {
            onOpen(parseYouTubeSong(url));
          } catch (error) {
            setError(
              error instanceof Error
                ? error.message
                : "Couldn’t open this song.",
            );
          }
        }}>
        <div className="modal-body">
          <label htmlFor={id} className="form-label">
            YouTube link
          </label>
          <input
            id={id}
            className="form-control"
            type="text"
            inputMode="url"
            autoCapitalize="none"
            spellCheck={false}
            data-dialog-focus
            required
            maxLength={4096}
            placeholder="https://www.youtube.com/watch?v=…"
            value={url}
            aria-invalid={Boolean(error)}
            aria-describedby={`${id}-help${error ? ` ${id}-error` : ""}`}
            onChange={(event) => {
              setURL(event.target.value);
              setError(null);
            }}
          />
          <p id={`${id}-help`} className="small text-body-secondary mt-3 mb-0">
            Paste a video or YouTube Music link. Links with a starting timestamp
            are supported.
          </p>
          {error && (
            <div
              id={`${id}-error`}
              role="alert"
              className="alert alert-danger mt-3 mb-0">
              {error}
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-outline-secondary"
            onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn btn-accent"
            disabled={!url.trim()}>
            Open Song
          </button>
        </div>
      </form>
    </AppDialog>
  );
};

export default MusicControls;
